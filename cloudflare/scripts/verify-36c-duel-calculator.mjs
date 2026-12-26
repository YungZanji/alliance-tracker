import assert from 'node:assert/strict';
import { duelDays, estimateDuel } from '../deployments/36c/duel-calculator-rules.mjs';
import { parseWarehouseCount, warehouseSuggestions } from '../deployments/36c/duel-calculator-ocr.mjs';
import { alloyMultiplier, warehousePoints } from '../deployments/36c/warehouse-catalog.mjs';
import { warehouseIcons } from '../deployments/36c/warehouse-icons.mjs';

assert.deepEqual(duelDays.map(day => day.rows.length), [31,9,5,12,7,9]);
for (const day of duelDays) {
  assert.equal(estimateDuel(day, {}, {}).total, 0);
  assert(day.rows.every(row => !row.bonus || day.bonuses.includes(row.bonus)));
}
assert.equal(estimateDuel(duelDays[0], { 0: 10, 23: 2 }, { all: 100, golden: 25 }).total, 75500);
assert.equal(estimateDuel(duelDays[0], { 18: 2, 22: 10 }, { resource: 50, blueprint: 100 }).total, 345);
assert.equal(estimateDuel(duelDays[1], { 1: 3 }, { structure: 50 }).total, 3);
assert.equal(estimateDuel(duelDays[2], { 0: 10, 1: 4 }, { all: 100, tech: 100 }).total, 608);
assert.equal(estimateDuel(duelDays[3], { 5: 1 }, { power: 100 }).total, 470);
assert.equal(estimateDuel(duelDays[3], { 9: 1, 10: 1 }, { all: 335 }).total, 87000);
// Inventory is normalized once at import. Scoring uses the stored base count.
assert.equal(alloyMultiplier('purple'),100);
assert.equal(alloyMultiplier('green'),1);
assert.equal(alloyMultiplier('unknown'),null);
const mixedAlloys=9000*alloyMultiplier('purple')+15900000*alloyMultiplier('green');
assert.equal(mixedAlloys,16800000);
assert.equal(warehousePoints({'enhancement-alloys':mixedAlloys},3),4704000);
assert.equal(warehousePoints({ 'prime-recruits':740, fuel:16160 },3),222000);
assert.equal(warehousePoints({ 'season-5-recruits':10 },3,{ all:335,hero:100 }),26100);
assert.equal(estimateDuel(duelDays[0], {4:2,10:999,12:1}, {}).total,2660);
assert.deepEqual(warehouseIcons['prime-recruits'], ['item230006.png']);
for (let season=1;season<=5;season++) {
  const key='season-'+season+'-recruits';
  assert.deepEqual(warehouseIcons[key],['Recruit_icon_S'+season+'.png']);
  assert.equal(warehousePoints({ 'prime-recruits':2,[key]:3 },3),1500);
  assert.equal(warehousePoints({ [key]:3 },0),0);
}
assert.equal(estimateDuel(duelDays[4], { 13: 10 }, { training: 100 }).total, 3060);
assert.deepEqual(duelDays[4].rows.filter(row=>row.label.startsWith('Train')).map(row=>row.id),[12,13]);
assert.deepEqual(duelDays[5].rows.filter(row=>row.label.includes(' Units')).map(row=>row.id),[11,12,21,22,31,32]);
assert.equal(estimateDuel(duelDays[5], {3:2,11:2,21:1,31:1}, {enemy:100}).total,786);
const hero=estimateDuel(duelDays[3], {1:411,5:18215}, {all:335,power:100});
assert.equal(hero.scores[1],3128738);
assert.equal(hero.scores[5],37240568);
assert.equal(hero.total,40369306);
assert.equal(estimateDuel(duelDays[1], {1:1}, {}).total,1);
assert.equal(estimateDuel(duelDays[3], {1:1}, {all:10}).total,1925);
const speedups = { 'general-minutes': 10, 'construction-minutes': 20, 'research-minutes': 30,
  'training-minutes': 40, 'healing-minutes': 50 };
assert.deepEqual([1,2,4,5].map(day => warehousePoints(speedups,day)), [800,900,6000,1500]);
assert.deepEqual(parseWarehouseCount('1.2K'), { count: 1200, approximate: true });
assert.equal(parseWarehouseCount('12,345').count, 12345);
assert.equal(parseWarehouseCount('12,34'), null);
assert.equal(parseWarehouseCount('5.5'), null);
for (const [text,expected] of [['17,7M',17700000],['1.25G',1250000000],['1,25g',1250000000],['1.25B',1250000000],['108.6k',108600]]) {
  assert.deepEqual(parseWarehouseCount(text),{count:expected,approximate:true});
}
for (const bad of ['1.2.5G','1GB','1,2,3G','-3G'])assert.equal(parseWarehouseCount(bad),null);
const read = (day, text) => warehouseSuggestions(day, text).map(({ id, units }) => [id, units]);
assert.deepEqual(read(0, 'Random Green Tactical Plugin Chest x 42\nGolden Wrenches 1.2K\nLv. 3 Mod Vehicle Module Chest x 5\nLv. 7 Mod Vehicle Module Chest\n8\nCreep 4'), [[0,42],[23,1200],[27,5],[31,8]]);
assert.deepEqual(read(1, '5-min Construction Speedup x 8\nConstruction Speedup x 250'), [[0,40]]);
assert.deepEqual(read(3, 'Enhancement Alloys x 25\nOrange Hero Fragments x 12\nHero Fragment x 88'), [[7,2],[0,12]]);
assert.deepEqual(read(0, '75\n12\n320'), []);
console.log('Verified 73 scoring rows across six days, category bonuses, quantity blocks, and warehouse text suggestions.');
