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
  return snapshot?.provisionalBarrels ? 'Provisional pull' : '';
}

