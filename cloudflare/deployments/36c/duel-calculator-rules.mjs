// Base rates and scoring units from the 36C reference calculator's six published configurations.
// Bonuses use explicit categories. Enemy Kill applies to enemy defeats on Day 6.
export const bonusLabels = {
  "all": "All Points Bonus",
  "blueprint": "Blueprint Bonus",
  "golden": "Golden Wrench Bonus",
  "creep": "Creep Kill Bonus",
  "resource": "Resource Gathering Bonus",
  "structure": "Structure Power Bonus",
  "tech": "Tech Power Bonus",
  "hero": "Hero Recruiting Bonus",
  "power": "Power Core Bonus",
  "training": "Training Points Bonus",
  "enemy": "Enemy Kill Bonus"
};

export const duelDays = [
  { name: "Mod Vehicle", bonuses: ["all","blueprint","golden","creep","resource"], rows: [
    ["Green Tactical Plugin Chest",3000,"",1,"inventory"],
    ["Blue Tactical Plugin Chest",12500,"",1,"inventory"],
    ["Purple Tactical Plugin Chest",50000,"",1,"inventory"],
    ["Orange Tactical Plugin Chest",235849,"",1,"inventory"],
    ["Solo Zombie Creep Lv. 1–10",600,"creep",1,""],
    ["Solo Zombie Creep Lv. 11–20",730,"creep",1,""],
    ["Solo Zombie Creep Lv. 21–30",850,"creep",1,""],
    ["Solo Zombie Creep Lv. 31–40",960,"creep",1,""],
    ["Solo Zombie Creep Lv. 41–50",1200,"creep",1,""],
    ["Solo Zombie Creep Lv. 51–60",1460,"creep",1,""],
    ["Rally Snow Leopard Lv. 1–10",1200,"creep",1,""],
    ["Rally Zombie Boomer Lv. 1–10",1200,"creep",1,""],
    ["Rally Zombie Boomer Lv. 11–20",1460,"creep",1,""],
    ["Rally Zombie Boomer Lv. 21–30",1720,"creep",1,""],
    ["Rally Zombie Boomer Lv. 31–40",1950,"creep",1,""],
    ["Rally Zombie Boomer Lv. 41–50",2450,"creep",1,""],
    ["Rally Zombie Boomer Lv. 51–60",2950,"creep",1,""],
    ["Diamonds in purchased packs",7,"",1,""],
    ["Zents mined (per 1,000)",35,"resource",1000,""],
    ["Wood gathered (per 1,000)",1,"resource",1000,""],
    ["Electricity gathered (per 1,000)",1,"resource",1000,""],
    ["Food gathered (per 1,000)",1,"resource",1000,""],
    ["Modification Blueprints",12,"blueprint",1,"inventory"],
    ["Golden Wrenches",3100,"golden",1,"inventory"],
    ["Radar Events",5000,"",1,""],
    ["Mod Vehicle Exterior Module Chest Lv. 1",500,"",1,"inventory"],
    ["Mod Vehicle Exterior Module Chest Lv. 2",1500,"",1,"inventory"],
    ["Mod Vehicle Exterior Module Chest Lv. 3",4500,"",1,"inventory"],
    ["Mod Vehicle Exterior Module Chest Lv. 4",13500,"",1,"inventory"],
    ["Mod Vehicle Exterior Module Chest Lv. 5",40500,"",1,"inventory"],
    ["Mod Vehicle Exterior Module Chest Lv. 6",121100,"",1,"inventory"],
    ["Mod Vehicle Exterior Module Chest Lv. 7",360000,"",1,"inventory"],
  ] },
  { name: "Shelter Upgrade", bonuses: ["all","structure"], rows: [
    ["Construction Speedups (minutes)",40,"",1,"minutes"],
    ["Structure Power (per 10)",0.5,"structure",10,""],
    ["Orange Bounty Missions",60000,"",1,""],
    ["Forging Stones",4000,"",1,"inventory"],
    ["Pulse Fragments",100000,"",1,"inventory"],
    ["Orange Refugees",40000,"",1,""],
    ["Purple Refugees",10000,"",1,""],
    ["Blue Refugees",2000,"",1,""],
    ["Diamonds in purchased packs",7,"",1,""],
  ] },
  { name: "Age of Science", bonuses: ["all","tech"], rows: [
    ["Research Speedups (minutes)",30,"",1,"minutes"],
    ["Tech Power (per 10)",0.5,"tech",10,""],
    ["Badges",40,"",1,"inventory"],
    ["Orange Intercity Trades",75000,"",1,""],
    ["Diamonds in purchased packs",7,"",1,""],
  ] },
  { name: "Hero Progression", bonuses: ["all","hero","power"], rows: [
    ["Orange Hero Fragments",5000,"",1,"inventory"],
    ["Purple Hero Fragments",1750,"",1,"inventory"],
    ["Blue Hero Fragments",500,"",1,"inventory"],
    ["Exclusive Equipment Fragments",5000,"",1,"inventory"],
    ["Prime Recruits (including S1–S5)",300,"hero",1,"inventory"],
    ["Power Cores",235,"power",1,"inventory"],
    ["Orange Equipment used for promotion",283000,"",1,""],
    ["Enhancement Alloys (per 10)",2.8,"",10,"inventory"],
    ["Orange Skill Books",10,"",1,"inventory"],
    // The displayed 43.5K equals 10,000 base points at the screenshot's 4.35× rate.
    ["Awakening Badges",10000,"",1,"inventory"],
    ["Breakthrough Minerals",10000,"",1,"inventory"],
    ["Diamonds in purchased packs",7,"",1,""],
  ] },
  { name: "Holistic Growth", bonuses: ["all","structure","tech","training"], rows: [
    ["Speedups (minutes)",40,"",1,"minutes"],
    ["Structure Power (per 10)",0.5,"structure",10,""],
    ["Tech Power (per 10)",0.5,"tech",10,""],
    ["Radar Events",5000,"",1,""],
    ["Train Lv. 1 Units",28,"training",1,""],
    ["Train Lv. 2 Units",43,"training",1,""],
    ["Train Lv. 3 Units",56,"training",1,""],
    ["Train Lv. 4 Units",71,"training",1,""],
    ["Train Lv. 5 Units",86,"training",1,""],
    ["Train Lv. 6 Units",98,"training",1,""],
    ["Train Lv. 7 Units",113,"training",1,""],
    ["Train Lv. 8 Units",130,"training",1,""],
    ["Train Lv. 9 Units",141,"training",1,""],
    ["Train Lv. 10 Units",153,"training",1,""],
    ["Diamonds in purchased packs",7,"",1,""],
  ] },
  { name: "Enemy Buster", bonuses: ["all","enemy"], rows: [
    ["Speedups (minutes)",10,"",1,"minutes"],
    ["Orange Bounty Missions",12000,"",1,""],
    ["Orange Intercity Trades",15000,"",1,""],
    ["Defeat Duel Alliance Lv. 1 Units",29.5,"enemy",1,""],
    ["Defeat Duel Alliance Lv. 2 Units",44.3,"enemy",1,""],
    ["Defeat Duel Alliance Lv. 3 Units",59.2,"enemy",1,""],
    ["Defeat Duel Alliance Lv. 4 Units",74,"enemy",1,""],
    ["Defeat Duel Alliance Lv. 5 Units",89,"enemy",1,""],
    ["Defeat Duel Alliance Lv. 6 Units",106,"enemy",1,""],
    ["Defeat Duel Alliance Lv. 7 Units",121,"enemy",1,""],
    ["Defeat Duel Alliance Lv. 8 Units",136,"enemy",1,""],
    ["Defeat Duel Alliance Lv. 9 Units",151,"enemy",1,""],
    ["Defeat Duel Alliance Lv. 10 Units",168,"enemy",1,""],
    ["Defeat Lv. 1 Units",14.6,"enemy",1,""],
    ["Defeat Lv. 2 Units",22,"enemy",1,""],
    ["Defeat Lv. 3 Units",29.5,"enemy",1,""],
    ["Defeat Lv. 4 Units",37,"enemy",1,""],
    ["Defeat Lv. 5 Units",44.3,"enemy",1,""],
    ["Defeat Lv. 6 Units",53,"enemy",1,""],
    ["Defeat Lv. 7 Units",60.6,"enemy",1,""],
    ["Defeat Lv. 8 Units",68,"enemy",1,""],
    ["Defeat Lv. 9 Units",75.5,"enemy",1,""],
    ["Defeat Lv. 10 Units",84,"enemy",1,""],
    ["Own Lv. 1 Units Killed",5.9,"",1,""],
    ["Own Lv. 2 Units Killed",9,"",1,""],
    ["Own Lv. 3 Units Killed",11.8,"",1,""],
    ["Own Lv. 4 Units Killed",14.8,"",1,""],
    ["Own Lv. 5 Units Killed",18,"",1,""],
    ["Own Lv. 6 Units Killed",22,"",1,""],
    ["Own Lv. 7 Units Killed",25,"",1,""],
    ["Own Lv. 8 Units Killed",27.8,"",1,""],
    ["Own Lv. 9 Units Killed",31,"",1,""],
    ["Own Lv. 10 Units Killed",34,"",1,""],
  ] },
].map(({ name, bonuses, rows }) => ({
  name,
  bonuses,
  rows: rows.map(([label, rate, bonus, block, warehouse], id) => ({ id, label, rate, bonus, block, warehouse }))
    .filter(row=>!row.label.startsWith("Rally Snow Leopard") &&
      !/^(?:Train|Defeat(?: Duel Alliance)?|Own) Lv\. [1-8] Units/.test(row.label))
}));

export function estimateDuel(day, quantities, bonuses) {
  const all = 1 + (bonuses.all || 0) / 100;
  const scores = [];
  let total = 0;
  for (const { id, rate, bonus } of day.rows) {
    const raw=(quantities[id] || 0)*rate*all*(1+(bonuses[bonus] || 0)/100);
    // Ignore tiny floating-point errors around whole scores before rounding up.
    scores[id]=Math.ceil(raw-Math.min(1e-7,raw*Number.EPSILON*4));
    total+=scores[id];
  }
  return { scores,total };
}
