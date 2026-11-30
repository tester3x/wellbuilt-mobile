import { evidenceAge, levelEvidence, rateEvidence } from '../levelEvidence';
import { estimatedSnapshotLevel } from '../downSnapshot';
const now = Date.parse('2026-11-30T02:00:00Z');
const snapshot = {levelFeet:4,timestamp:now-2*3600000,responseTimestamp:'',lastPullBbls:140,flowRateMinutes:60};
test('calculated bottom and projection are labelled honestly with original age',()=>{
  expect(levelEvidence(snapshot,now)).toBe('Estimated now · Calculated after pull');
  expect(estimatedSnapshotLevel(snapshot,0,now,20)).toBe(6);
  expect(evidenceAge(snapshot.timestamp,now+86400000)).toBe('1d ago');
  expect(snapshot.levelFeet).toBe(4);
});
test('legacy cache is never relabelled as a measured gauge or given a made-up rate age',()=>{
  expect(levelEvidence({...snapshot,lastPullBbls:undefined},now)).toContain('Saved level');
  expect(rateEvidence(snapshot,0,now)).toContain('age unknown');
  expect(rateEvidence({...snapshot,flowRateMeasuredAtUTC:new Date(now-3600000).toISOString()},0,now)).toContain('1h ago');
  expect(rateEvidence({...snapshot,flowRateMeasuredAtUTC:new Date(snapshot.timestamp).toISOString()},0,now)).toBe('Rate: saved production estimate');
});
test('provisional, down, missing and pipeline evidence remain distinct',()=>{
  expect(levelEvidence({...snapshot,provisionalBarrels:true},now)).toContain('Provisional pull');
  expect(levelEvidence({...snapshot,isDown:true},now)).toContain('Held while down');
  expect(levelEvidence({...snapshot,unavailable:true},now)).toBe('Level unavailable');
  expect(levelEvidence({...snapshot,pipelineHoldingLevelFeet:10,pipelineLevelAssumed:true},now)).toBe('Assumed pipeline holding level');
  expect(evidenceAge(now+1,now)).toBe('age unknown');
});
