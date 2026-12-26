import { duelDays, estimateDuel } from './duel-calculator-rules.mjs';

// Alloy inventories can exceed a billion. Keep other item limits unchanged.
export const warehouseLimit=key=>key==='enhancement-alloys'?999_999_999_999:1_000_000_000;
// Unknown frames need a colour choice before adding inventory.
export function alloyMultiplier(tier) {
  if (tier==='purple') return 100;
  if (tier==='green') return 1;
  return null;
}

const allSpeedupDays = [[4,0],[5,0]];

// Keep these keys stable when the calculator's labels or rates are updated.
export const warehouseItems = Object.fromEntries([
  ['green-plugin',0,0], ['blue-plugin',0,1], ['purple-plugin',0,2], ['orange-plugin',0,3],
  ['blueprints',0,22], ['wrenches',0,23],
  ...Array.from({length:7}, (_,i) => ['vehicle-module-'+(i+1),0,25+i]),
  ['construction-minutes',1,0,allSpeedupDays], ['forging-stones',1,3], ['pulse-modules',1,4],
  ['research-minutes',2,0,allSpeedupDays], ['badges',2,2],
  ['orange-fragments',3,0], ['purple-fragments',3,1], ['blue-fragments',3,2],
  ['exclusive-fragments',3,3], ['prime-recruits',3,4,[],'Prime Recruits'],
  ...Array.from({length:5}, (_,i) => ['season-'+(i+1)+'-recruits',3,4,[],'S'+(i+1)+' Recruitment Tickets']), ['power-cores',3,5],
  ['enhancement-alloys',3,7], ['orange-skill-books',3,8],
  ['awakening-badges',3,9], ['breakthrough-minerals',3,10],
  ['general-minutes',4,0,[[5,0]],'General Speedups (minutes)'],
  ['training-minutes',4,0,[[5,0]],'Training Speedups (minutes)'],
  ['healing-minutes',4,0,[[5,0]],'Healing Speedups (minutes)']
].map(([key,day,row,shared=[],label=duelDays[day].rows.find(item=>item.id===row).label]) =>
  [key,{ label, uses:[[day,row],...shared] }]));
warehouseItems.fuel = { label:'Fuel (units)', uses:[] };

export const warehouseKeysByDay = duelDays.map(() => new Map());
for (const [key,{ uses }] of Object.entries(warehouseItems)) {
  for (const [day,row] of uses) {
    const keys = warehouseKeysByDay[day].get(row) ?? [];
    keys.push(key);
    warehouseKeysByDay[day].set(row,keys);
  }
}

export function warehouseQuantities(items, day) {
  const quantities = {};
  for (const [key, count] of Object.entries(items)) {
    const use = warehouseItems[key]?.uses.find(([index]) => index === day);
    if (use) {
      const row = use[1];
      quantities[row] = (quantities[row] ?? 0) + Math.floor(count / duelDays[day].rows.find(item=>item.id===row).block);
    }
  }
  return quantities;
}

export function warehousePoints(items, day, bonuses={}) {
  return estimateDuel(duelDays[day], warehouseQuantities(items,day), bonuses).total;
}
