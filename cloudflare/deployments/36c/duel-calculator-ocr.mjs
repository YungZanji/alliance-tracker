import { duelDays } from './duel-calculator-rules.mjs';

const countAtEnd = /(?:^|\s|[x×:])((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?\s*[kmbg]?)\s*$/i;

export function parseWarehouseCount(value) {
  const match = String(value).trim().replace(/^(\d+),(\d{1,2})\s*([kmbg])$/i,'$1.$2$3').match(/^((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*([kmbg])?$/i);
  if (!match) return null;
  const scale = { k: 1000, m: 1000000, g: 1000000000, b: 1000000000 }[match[2]?.toLowerCase()] ?? 1;
  const count = Number(match[1].replaceAll(',', '')) * scale;
  const rounded = Math.round(count);
  if (!Number.isSafeInteger(rounded) || (!match[2] && count !== rounded)) return null;
  return { count: rounded, approximate: Boolean(match[2]) };
}

function normalize(value) {
  return value.toLowerCase()
    .replace(/\b(?:random|exterior)\b/g, '')
    .replace(/\b(?:modded|modification)\s+vehicle\b/g, 'mod vehicle')
    .replace(/\b(?:lv|level)\.?\s*(\d+)/g, 'level $1')
    .replace(/[^a-z0-9]+/g, ' ').trim()
    .replace(/\b(blueprint|wrench|fragment|core|stone|module|badge|book|chest|speedup|recruit)s\b/g, '$1')
    .replace(/\balloys\b/g, 'alloy');
}

function itemKey(label) {
  return normalize(label.replace(/ \((?:per [\d,]+|minutes|including S1–S5)\)$/, ''))
    .replace(/^level (\d+) (.+)$/, '$2 level $1');
}

export function warehouseSuggestions(dayIndex, text) {
  const items = new Map(duelDays[dayIndex].rows.filter(row => row.warehouse).map(row => [itemKey(row.label),row]));
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const suggestions = [];
  for (const [i,line] of lines.entries()) {
    const end = items.has(itemKey(line)) ? null : line.match(countAtEnd);
    const label = (end ? line.slice(0, end.index) : line).replace(/(?:\s[x×:-]|\s)+$/i, '');
    const duration = label.match(/\b(\d+)\s*[- ]?\s*(m(?:in(?:ute)?s?)?|h(?:ours?)?|d(?:ays?)?)\b/i);
    const direct = items.get(itemKey(label));
    const row = direct || items.get(itemKey(duration ? label.replace(duration[0], '') : label));
    if (!row || (row.warehouse === 'minutes' && !duration)) continue;
    const count = parseWarehouseCount(end?.[1] ?? lines[i+1] ?? '');
    if (!count) continue;
    const multiplier = !duration ? 1 : /^d/i.test(duration[2]) ? 1440 : /^h/i.test(duration[2]) ? 60 : 1;
    const units = Math.floor(count.count * (row.warehouse === 'minutes' ? Number(duration[1]) * multiplier : 1) / row.block);
    if (Number.isSafeInteger(units)) suggestions.push({ id: row.id, units, approximate: count.approximate, raw: line });
  }
  return suggestions;
}

export async function startWarehouseReader(logger = () => {}) {
  const assets = new URL('./duel-ocr/', import.meta.url);
  const { default: tesseract } = await import(new URL('tesseract.esm.min.js', assets));
  const worker = await tesseract.createWorker('eng', 1, {
    workerPath: new URL('worker.min.js', assets).href,
    corePath: /Firefox\//.test(navigator.userAgent) ? new URL('tesseract-core-lstm.wasm.js',assets).href : assets.href,
    langPath: assets.href,
    workerBlobURL: false,
    cacheMethod: 'none',
    logger
  });
  let mode, whitelist;
  return {
    async read(image, nextMode, nextWhitelist) {
      if (mode!==nextMode || whitelist!==nextWhitelist) {
        await worker.setParameters({ tessedit_pageseg_mode:nextMode,tessedit_char_whitelist:nextWhitelist });
        mode=nextMode;
        whitelist=nextWhitelist;
      }
      return worker.recognize(image);
    },
    terminate: () => worker.terminate()
  };
}
