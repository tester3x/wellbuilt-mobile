import type { LevelSnapshot } from './wellHistory';

/** Presentation only: never writes observations or changes the projection clock. */
export function evidenceAge(timestamp: number | undefined, now = Date.now()): string {
  if (!timestamp || !Number.isFinite(timestamp) || timestamp > now) return 'age unknown';
  const minutes = Math.floor((now - timestamp) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  return `${Math.floor(minutes / 1440)}d ago`;
}

export function levelEvidence(snapshot: LevelSnapshot | null | undefined, _now = Date.now()): string {
  if (!snapshot || snapshot.unavailable) return 'Level unavailable';
  if (snapshot.pipelineHoldingLevelFeet != null) return `${snapshot.pipelineLevelAssumed ? 'Assumed' : 'Configured'} pipeline holding level`;
  const source = snapshot.provisionalBarrels ? 'Provisional pull'
    : snapshot.lastPullBbls != null && snapshot.lastPullBbls > 0 ? 'Calculated after pull' : 'Saved level';
  return `${snapshot.isDown ? 'Held while down' : 'Estimated now'} · ${source}`;
}

export function rateEvidence(snapshot: LevelSnapshot | null | undefined, fallbackRate: number, now = Date.now()): string {
  if (snapshot?.pipelineHoldingLevelFeet != null) return 'Rate: configured pipeline production';
  if (!(snapshot?.flowRateMinutes || fallbackRate)) return 'Rate: not available';
  const measured = snapshot?.flowRateMeasuredAtUTC ? Date.parse(snapshot.flowRateMeasuredAtUTC) : undefined;
  const samePull = measured != null && Number.isFinite(measured) && snapshot != null
    && Math.abs(measured - snapshot.timestamp) < 60000;
  const age = samePull ? '' : ` · ${evidenceAge(measured, now)}`;
  return `Rate: ${snapshot?.flowRateMinutes ? 'saved production estimate' : 'configured estimate'}${age}`;
}
