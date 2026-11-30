// src/services/backgroundSync.ts
// Background sync for Firebase responses
//
// NOW USING FIREBASE LISTENERS instead of polling!
// Instead of downloading ALL data every 5 seconds, we subscribe once
// and Firebase pushes only CHANGES to us. ~99% bandwidth reduction.

import { subscribeToOutgoing, unsubscribeAll, isListening, watchIncomingRevisionV2 } from "./firebaseListener";
import { saveLevelSnapshot, getLevelSnapshotSync, clearPendingPull } from "./wellHistory";
import {
  isDownLevelToken,
  parseLevelToFeet,
  resolveSnapshotLevelFeet,
} from "./downSnapshot";
import { createCoalescedRunner, VERSION_COMPLETION_RETRY_MS } from "./syncCoalesce";
import {
  captureAndApplyOutgoingStatus,
  loadAppliedIncomingVersion,
  markIncomingVersionApplied,
} from "./incomingVersion";
import { loadAppliedRevisionV2, markRevisionV2Applied } from "./revisionV2";

// Lazy import to avoid expo-notifications warning in Expo Go
// Notifications only work in development builds anyway
let scheduleWellAlert: typeof import("./wellAlerts").scheduleWellAlert | null = null;

const loadWellAlerts = async () => {
  if (scheduleWellAlert === null) {
    try {
      const module = await import("./wellAlerts");
      scheduleWellAlert = module.scheduleWellAlert;
    } catch (e) {
      console.log("[BackgroundSync] Well alerts not available");
    }
  }
  return scheduleWellAlert;
};

// REMOVED: const SYNC_INTERVAL_MS = 5000; // No more polling!

let syncTimer: ReturnType<typeof setInterval> | null = null; // Keep for legacy, but unused
let isSyncing = false;
let listenerUnsubscribe: (() => void) | null = null;
// incoming_version backup listener retired 2026-09-08 — the company-scoped
// packets/outgoing realtime path (METHOD 1) plus the incoming_revision_v2
// watcher (METHOD 2) fully cover refresh; the legacy counter is saturated.
let revisionV2Unsubscribe: (() => void) | null = null; // For incoming_revision_v2 watcher (Phase 2)
let justDidSync = false; // Skip initial load if we just synced via REST
let versionRetryTimer: ReturnType<typeof setTimeout> | null = null;

// Sync status listeners - UI can subscribe to know when sync is happening
type SyncStatusListener = (syncing: boolean, changedWells: readonly string[]) => void;
const syncListeners = new Set<SyncStatusListener>();

const notifyListeners = (syncing: boolean, changedWells: readonly string[] = []) => {
  syncListeners.forEach(listener => listener(syncing, changedWells));
};

/**
 * Subscribe to sync status changes
 * Returns unsubscribe function
 */
export function onSyncStatusChange(listener: SyncStatusListener): () => void {
  syncListeners.add(listener);
  // Immediately notify of current state
  listener(isSyncing, []);
  return () => syncListeners.delete(listener);
}

/**
 * Check if currently syncing (one-time check)
 */
export function getIsSyncing(): boolean {
  return isSyncing;
}

interface ResponsePacket {
  provisionalBarrels?: boolean;
  flowRateMeasuredAtUTC?: string;
  pipelineRunning?: boolean;
  wellName: string;
  currentLevel: string;
  flowRate: string;
  timeTillPull: string;
  nextPullTime: string;
  bbls24hrs: string;
  status: string;
  timestamp: string;
  timestampUTC?: string;  // ISO 8601 UTC timestamp for calculations
  wellDown?: boolean;
  lastPullDateTime?: string;
  lastPullDateTimeUTC?: string;
  lastPullBbls?: string;
  lastPullTopLevel?: string;
  lastPullBottomLevel?: string;
  isEdit?: boolean;  // True if this response is from an edit packet
  originalPacketId?: string;  // The packet that was edited
  windowBblsDay?: string | null;    // Window-averaged bbls/day from Cloud Function
  overnightEstimatedTime?: boolean;
  overnightBblsDay?: string | null; // Overnight bbls/day from Cloud Function
  lastPullDriverId?: string; // Driver hash of who did the last pull
  lastPullDriverName?: string; // Driver name of who did the last pull
  lastPullPacketId?: string; // PacketId of the last pull (for pull history dedup)
}

// Parse feet/inches string to decimal feet (6' and 6'0" both valid; Down → 0)
const parseFeet = (raw: string): number => parseLevelToFeet(raw) ?? 0;

// Check if well is down
const isWellDown = (raw: string): boolean => isDownLevelToken(raw);

// Outgoing responses are complete snapshots. RTDB omits null-valued keys, so
// a missing estimate also withdraws the old value; it is not a partial update.
function productionEstimate(raw: unknown): number | null {
  if ((typeof raw !== 'string' && typeof raw !== 'number') || raw === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? Math.round(value) : null;
}

// Parse flow rate string (H:MM:SS) to minutes
const parseFlowRateToMinutes = (flowRate: string): number => {
  if (!flowRate || flowRate === "N/A" || flowRate === "Down" || flowRate === "Unknown") return 0;
  const parts = flowRate.split(':').map(Number);
  if (parts.length === 3) {
    return parts[0] * 60 + parts[1] + parts[2] / 60;
  }
  return 0;
};

/**
 * Process a response packet and update local cache
 * This is called by firebase.ts when a response is received
 *
 * Flow rate is now stored WITH the level snapshot (not separately in AsyncStorage)
 * This ensures level and flow rate are always in sync and prevents stale flow rate issues.
 */
export async function processResponsePacket(packet: ResponsePacket): Promise<void> {
  if (!packet || !packet.wellName) return;

  // VALIDATION: Reject packets with obviously corrupt timestamps (Excel epoch errors)
  // Timestamps before 2020 are likely Excel epoch errors (1899/1900)
  const timestampForCalc = packet.timestampUTC || packet.timestamp;
  if (timestampForCalc) {
    const parsed = new Date(timestampForCalc);
    const minValidTimestamp = new Date('2020-01-01').getTime();
    if (!isNaN(parsed.getTime()) && parsed.getTime() < minValidTimestamp) {
      console.log(`[BackgroundSync] Rejecting corrupt packet for ${packet.wellName}: timestamp ${timestampForCalc} is before 2020`);
      return; // Don't process corrupt data
    }
  }

  // Check if well is down
  const wellIsDown = packet.wellDown === true || isWellDown(packet.currentLevel);

  // Parse lastPullBbls
  const lastPullBbls = packet.lastPullBbls ? parseFloat(packet.lastPullBbls) : undefined;

  const existing = getLevelSnapshotSync(packet.wellName);
  const levelFeet = resolveSnapshotLevelFeet({
    isDown: wellIsDown,
    currentLevel: packet.currentLevel,
    lastPullBottomLevel: packet.lastPullBottomLevel,
    previousLevelFeet: existing?.levelFeet,
    previousBottomFeet: existing?.lastPullBottomLevelFeet,
  });

  // Parse flow rate - stored with snapshot so they stay in sync
  let flowRate: string | undefined;
  let flowRateMinutes: number | undefined;
  if (packet.flowRate && packet.flowRate !== "N/A" && packet.flowRate !== "Down" && packet.flowRate !== "Unknown") {
    flowRate = packet.flowRate;
    flowRateMinutes = parseFlowRateToMinutes(packet.flowRate);
  }

  // Parse bbls/day values from Cloud Function
  const windowBblsDay = productionEstimate(packet.windowBblsDay);
  const overnightBblsDay = productionEstimate(packet.overnightBblsDay);

  // For edit packets, force update to bypass timestamp comparison
  // (edits may have older timestamps but we still want to show the corrected data)
  const forceUpdate = packet.isEdit === true;

  if (wellIsDown || levelFeet > 0) {
    await saveLevelSnapshot(packet.wellName, levelFeet, timestampForCalc, wellIsDown, packet.lastPullDateTime, lastPullBbls, packet.lastPullTopLevel, packet.lastPullBottomLevel, flowRate, flowRateMinutes, packet.lastPullDateTimeUTC, forceUpdate, windowBblsDay, overnightBblsDay, packet.overnightEstimatedTime === true, { provisionalBarrels: packet.provisionalBarrels, flowRateMeasuredAtUTC: packet.flowRateMeasuredAtUTC });

    // Schedule alert based on flow rate from snapshot (active wells only)
    const snapshot = getLevelSnapshotSync(packet.wellName);
    if (!packet.pipelineRunning && !wellIsDown && snapshot && snapshot.flowRateMinutes && snapshot.flowRateMinutes > 0) {
      let snapshotTimestamp = Date.now();
      // Prefer timestampUTC (ISO 8601) for accurate parsing
      const tsParse = packet.timestampUTC || packet.timestamp;
      if (tsParse) {
        const parsed = new Date(tsParse);
        if (!isNaN(parsed.getTime())) {
          snapshotTimestamp = parsed.getTime();
        }
      }

      const alertFn = await loadWellAlerts();
      if (alertFn) {
        await alertFn(
          packet.wellName,
          levelFeet,
          snapshot.flowRateMinutes,
          snapshotTimestamp,
          false
        );
      }
    }
  }

  // Cross-app pull history: if this response's last pull was by the current driver
  // (e.g. from WB T), keep WB M Pull History in sync alongside the main-screen
  // snapshot. New pulls get added; EDIT responses (isEdit) reconcile an existing
  // entry by packetId — addPullToHistoryIfNew skips existing packetIds, so without
  // this an edit (e.g. WB T History edit) updated the main screen but left the Pull
  // History card stale (proof case 20260622_192528_Gab1_ivnuo2: main 150, history 160).
  if (packet.lastPullDriverId && packet.lastPullPacketId) {
    try {
      const { getDriverId } = await import("./driverAuth");
      const myDriverId = await getDriverId();
      if (myDriverId && packet.lastPullDriverId === myDriverId) {
        const { addPullToHistoryIfNew, updatePullHistoryEntryByPacketId } = await import("./pullHistory");
        const topFeet = parseFeet(packet.lastPullTopLevel || '');
        const packetTimestamp = packet.lastPullPacketId.match(/^(\d{8}_\d{6})/)?.[1] || '';

        if (forceUpdate) {
          // EDIT response — correct the existing entry in place (original pull
          // dateTime/sentAt preserved; only bbls/top/wellDown + edited status change).
          console.log("[pullHistory.updateFromResponseEdit.attempt]", packet.lastPullPacketId, "bbls=", lastPullBbls);
          const found = await updatePullHistoryEntryByPacketId(packet.lastPullPacketId, {
            bblsTaken: lastPullBbls,
            tankLevelFeet: topFeet,
            wellDown: wellIsDown,
          });
          if (found) {
            console.log("[pullHistory.updateFromResponseEdit.success]", packet.lastPullPacketId, "bbls=", lastPullBbls);
          } else {
            // Not in local history yet — add it carrying the current (edited) value.
            await addPullToHistoryIfNew(packet.wellName, packet.lastPullDateTime || '', topFeet, lastPullBbls || 0, wellIsDown, packetTimestamp, packet.lastPullPacketId);
          }
        } else {
          await addPullToHistoryIfNew(
            packet.wellName,
            packet.lastPullDateTime || '',
            topFeet,
            lastPullBbls || 0,
            false,
            packetTimestamp,
            packet.lastPullPacketId
          );
        }
      }
    } catch (err) {
      console.error("[BackgroundSync] Cross-app pull history error:", err);
    }
  } else if (packet.isEdit === true && !packet.lastPullPacketId) {
    console.warn("[pullHistory.updateFromResponseEdit.missingPacketId] wellName=", packet.wellName);
  }

  // Clear pending pull for this well - response has been processed
  // This ensures the main screen stops showing the drain animation and shows final data
  await clearPendingPull(packet.wellName);
}

/**
 * Main sync function - fetches all outgoing responses from Firebase
 * and updates local cache for each well
 */
const runOutgoingStatusSync = createCoalescedRunner(async (): Promise<number> => {
  isSyncing = true;
  notifyListeners(true);

  let count = 0;
  const changedWells = new Set<string>();
  try {
    const { fetchDriverOutgoingStatus, fetchIncomingVersion, fetchIncomingRevisionV2 } = await import('./firebase');
    const { markLevelUnavailable } = await import('./wellHistory');
    const applied = await captureAndApplyOutgoingStatus({
      fetchIncomingVersion,
      fetchOutgoingStatus: fetchDriverOutgoingStatus,
      saveResponses: async (responses) => {
        for (const response of responses as ResponsePacket[]) {
          await processResponsePacket(response);
          if (response?.wellName) changedWells.add(response.wellName);
        }
      },
      saveUnavailable: async (wells) => {
        for (const wellName of wells) {
          await markLevelUnavailable(wellName);
          changedWells.add(wellName);
        }
      },
      markApplied: markIncomingVersionApplied,
      fetchRevisionV2: fetchIncomingRevisionV2,
      markRevisionV2Applied,
    });
    count = applied.count;
    if (!applied.fetched) {
      console.log('[BackgroundSync] Outgoing status unavailable — keeping local cache');
    }
  } catch (error) {
    console.error("[BackgroundSync] Sync error:", error);
  }

  isSyncing = false;
  notifyListeners(false, [...changedWells]);
  justDidSync = true;
  return count;
});

export async function syncFromProcessedFolder(_retryCount: number = 0): Promise<number> {
  return runOutgoingStatusSync();
}

/** Foreground wake: one coalesced authenticated status fetch. */
export async function syncOnForeground(): Promise<number> {
  void import('./freshWaterSupply').then(m=>m.flushFreshWaterDeliveries()).catch(()=>undefined);
  await loadAppliedIncomingVersion();
  await loadAppliedRevisionV2();
  return runOutgoingStatusSync();
}

/**
 * Start background sync using Firebase listeners (call on app open/foreground)
 *
 * Uses TWO mechanisms for reliability:
 * 1. Firebase SDK listeners on outgoing/ (real-time push when working)
 * 2. incoming_revision_v2 watcher - when the refresh token changes, fetch all responses
 *
 * The revision-v2 watcher is more reliable on mobile where WebSocket connections
 * can drop. (The legacy incoming_version backup listener was retired 2026-09-08;
 * incoming_revision_v2 is its saturation-proof successor.)
 */
let syncGeneration = 0;
function scheduleVersionCompletionRetry(generation: number): void {
  if (generation !== syncGeneration) return;
  if (versionRetryTimer) return;
  const delay = VERSION_COMPLETION_RETRY_MS[0];
  versionRetryTimer = setTimeout(() => {
    versionRetryTimer = null;
    if (generation !== syncGeneration) return;
    void runOutgoingStatusSync();
  }, delay);
  if (typeof (versionRetryTimer as NodeJS.Timeout).unref === 'function') {
    (versionRetryTimer as NodeJS.Timeout).unref();
  }
}

export function startBackgroundSync(): void {
  // Already listening? Don't create duplicate listeners. Foreground fetch
  // is a separate coalesced call — attaching must not skip that fetch.
  if (listenerUnsubscribe || isListening()) {
    console.log('[BackgroundSync] Already listening, skipping re-attach');
    return;
  }

  console.log('[BackgroundSync] Starting Firebase listeners');
  const generation = ++syncGeneration;

  // METHOD 1: Subscribe to outgoing responses directly
  // Firebase will call our callback whenever data changes (if WebSocket is connected)
  listenerUnsubscribe = subscribeToOutgoing(
    // onUpdate - called for each response that changes
    async (wellName: string, response: any) => {
      console.log('[BackgroundSync] Response updated via listener:', wellName);
      notifyListeners(true);  // Signal sync starting
      await processResponsePacket(response);
      notifyListeners(false, [response?.wellName || wellName]);
    },
    // onInitial - called once with all current data
    async (allResponses: Record<string, any>) => {
      // Skip if we just did a REST sync (cold start) - data is already processed
      if (justDidSync) {
        console.log('[BackgroundSync] Skipping initial load - just synced via REST');
        justDidSync = false; // Reset for next time
        return;
      }

      console.log('[BackgroundSync] Initial load from listener, processing', Object.keys(allResponses).length, 'responses');
      isSyncing = true;
      notifyListeners(true);

      const changedWells = new Set<string>();
      for (const key of Object.keys(allResponses)) {
        if (key.startsWith('response_')) {
          await processResponsePacket(allResponses[key]);
          if (allResponses[key]?.wellName) changedWells.add(allResponses[key].wellName);
        }
      }

      isSyncing = false;
      notifyListeners(false, [...changedWells]);
    }
  );

  // METHOD 2: Watch the incoming_revision_v2 refresh token. It fires onChange
  // when the TOKEN DIFFERS from the applied one (inequality, never numeric
  // order), so it is immune to the saturation that retired incoming_version.
  // Funnels into the SAME coalesced runner as METHOD 1's fetch path.
  void loadAppliedRevisionV2();
  revisionV2Unsubscribe = watchIncomingRevisionV2((token) => {
    if (generation !== syncGeneration) return;
    console.log('[BackgroundSync] incoming_revision_v2 changed - fetching updated responses', token);
    void runOutgoingStatusSync().then(() => {
      scheduleVersionCompletionRetry(generation);
    });
  });
}

/**
 * Stop background sync (call on app background/close)
 * Unsubscribes from Firebase listeners
 */
export function stopBackgroundSync(): void {
  // Invalidate delayed callbacks before clearing their current timers. A fetch
  // that finishes after stop must not recreate a timer for the old listener.
  ++syncGeneration;
  // Clean up old polling timer if it exists (legacy)
  if (syncTimer) {
    clearInterval(syncTimer);
    syncTimer = null;
  }

  // Unsubscribe from Firebase listeners
  if (listenerUnsubscribe) {
    listenerUnsubscribe();
    listenerUnsubscribe = null;
    console.log('[BackgroundSync] Stopped outgoing listener');
  }

  // Unsubscribe from v2 revision watcher
  if (revisionV2Unsubscribe) {
    revisionV2Unsubscribe();
    revisionV2Unsubscribe = null;
    console.log('[BackgroundSync] Stopped revision v2 watcher');
  }

  if (versionRetryTimer) {
    clearTimeout(versionRetryTimer);
    versionRetryTimer = null;
  }

  // Also call unsubscribeAll to clean up any other listeners
  unsubscribeAll();
}

/**
 * Manual refresh - force sync now
 */
export async function manualRefresh(): Promise<number> {
  return await syncFromProcessedFolder();
}

/**
 * Check if sync is currently running (listener is active)
 */
export function isSyncRunning(): boolean {
  return listenerUnsubscribe !== null || isListening();
}
