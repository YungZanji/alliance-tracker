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
assert.equal(duelWeekStatus({ pointsWon: 11, pointsLost: 2 }), '11–2 · Week won');
assert.equal(duelWeekStatus({ pointsWon: 4, pointsLost: 9 }), '4–9 · Week lost');
assert.equal(duelWeekStatus({ pointsWon: 3, pointsLost: 2 }), '3–2 · Leading');
assert.equal(duelWeekStatus({ pointsWon: 1, pointsLost: 2 }), '1–2 · Losing');
assert.equal(duelWeekStatus({ pointsWon: 2, pointsLost: 2 }), '2–2 · Tied');
assert.equal(duelWeekStatus({ pointsWon: 7, pointsLost: 2 }), '7–2 · Leading');
assert.equal(duelWeekStatus({ pointsWon: 7, pointsLost: 2, scoringEnded: true }), '7–2 · Week won');
assert.equal(duelWeekStatus({ pointsWon: 3, pointsLost: 2, scoringEnded: true }), '3–2 · Results pending');
assert.equal(duelWeekStatus({ pointsWon: 0, pointsLost: 0 }), '0–0 · Awaiting results');

console.log('Verified live Duel scores stay unresolved until the day is completed.');
