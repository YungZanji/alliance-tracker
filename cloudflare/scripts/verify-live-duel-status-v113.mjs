import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isLiveOutcomeSource } from '../src/scoring-entry-v153.js';
import { duelWeekStatus } from '../public/duel-week-status.mjs';

assert.equal(isLiveOutcomeSource('current_day_rankings'), true);
assert.equal(isLiveOutcomeSource('current_day_live'), true);
assert.equal(isLiveOutcomeSource('completed_days_rankings'), false);
assert.equal(isLiveOutcomeSource('weekly_final_delta_rankings'), false);

const migration = fs.readFileSync(new URL('../migrations/0023_live_duel_day_status.sql', import.meta.url), 'utf8');
assert.match(migration, /SET is_win=NULL/);
assert.match(migration, /outcome_source='current_day_live'/);
assert.match(migration, /WHERE outcome_source='current_day_rankings'/);

const outcomeUi = fs.readFileSync(new URL('../public/app-v075.js', import.meta.url), 'utf8');
assert.match(outcomeUi, /if \(day\.outcomeKnown\)/);
for (const [pointsWon, pointsLost, scoringEnded, score, label, tone] of [
  [11, 2, false, '11:2', 'Win', 'win'],
  [4, 9, false, '4:9', 'Loss', 'loss'],
  [3, 2, false, '3:2', 'Leading', 'win'],
  [1, 2, false, '1:2', 'Losing', 'loss'],
  [2, 2, false, '2:2', 'Tied', ''],
  [7, 2, false, '7:2', 'Leading', 'win'],
  [7, 2, true, '7:2', 'Win', 'win'],
  [3, 2, true, '3:2', 'Results pending', ''],
  [0, 0, false, '0:0', 'Awaiting results', '']
]) {
  assert.deepEqual(duelWeekStatus({ pointsWon, pointsLost, scoringEnded }), { score, label, tone });
}

console.log('Verified live Duel scores stay unresolved until the day is completed.');
