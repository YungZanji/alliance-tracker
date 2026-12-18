// Icon variants from the supplied calculator_item_map.csv. Forge Stones uses the confirmed red equipment icon.
export const warehouseIcons = {
  "awakening-badges": ["hero_fragment_break_00.png"],
  "badges": ["item200034.png"],
  "blue-fragments": ["hero_fragment_blue.png"],
  "blue-plugin": ["car_microchip_box_2.png", "car_microchip_zixuan_blue.png"],
  "blueprints": ["item230111.png"],
  "breakthrough-minerals": ["hero_fragment_weapon_break_00.png"],
  "construction-minutes": ["item207.png"],
  "enhancement-alloys": ["item_material02.png"],
  "exclusive-fragments": ["UIarms_fragment_universal_1.png"],
  "forging-stones": ["c_equip_red_icon_02.png"],
  "fuel": ["Common_icon_stamina.png"],
  "general-minutes": ["item200.png"],
  "healing-minutes": ["item203.png"],
  "green-plugin": ["car_microchip_box_1.png", "car_microchip_zixuan_green.png"],
  "orange-fragments": ["hero_fragment_orange.png"],
  "orange-plugin": ["car_microchip_box_4.png", "car_microchip_zixuan_orange.png"],
  "orange-skill-books": ["Skill_Badge_orange.png"],
  "power-cores": ["item_material05.png"],
  "prime-recruits": ["item230006.png"],
  ...Object.fromEntries([1,2,3,4,5].map(season => ["season-"+season+"-recruits",["Recruit_icon_S"+season+".png"]])),
  "pulse-modules": ["c_equip_red_icon_01.png"],
  "purple-fragments": ["hero_fragment_purple.png"],
  "purple-plugin": ["car_microchip_box_3.png", "car_microchip_zixuan_purple.png"],
  "research-minutes": ["item204.png"],
  "training-minutes": ["item205.png"],
  "vehicle-module-1": ["car_compon_giftbox_white.png", "car_compon_giftbox_white1.png"],
  "vehicle-module-2": ["car_compon_giftbox_green.png", "car_compon_giftbox_green1.png"],
  "vehicle-module-3": ["car_compon_giftbox_blue.png", "car_compon_giftbox_blue1.png"],
  "vehicle-module-4": ["car_compon_giftbox_purple.png", "car_compon_giftbox_purple1.png"],
  "vehicle-module-5": ["car_compon_giftbox_orange.png", "car_compon_giftbox_orange1.png"],
  "vehicle-module-6": ["car_compon_giftbox_orange1.png"],
  "vehicle-module-7": ["car_compon_giftbox_orange1.png"],
  "wrenches": ["item230112.png"],
};

export function warehouseIconStrip(keys) {
  const images = (Array.isArray(keys) ? keys : [keys]).flatMap(key =>
    Object.hasOwn(warehouseIcons,key) ? warehouseIcons[key] : []);
  if (!images.length) return '';
  return '<span class="warehouse-icon-strip" aria-hidden="true">' + images.map(filename =>
    '<img src="/warehouse-icons/' + filename + '" alt="" width="48" height="48" loading="lazy" decoding="async">'
  ).join('') + '</span>';
}
