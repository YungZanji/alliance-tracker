// 36C owner account. A display name or a second admin role alone is insufficient.
export const isOwner = user => user?.isAdmin === true && user.publicId === '740d86c0694d451ebf9c5520ef4d70a9';

// Begin enforcement on the VaLK Monday, preserving older score history.
export const trackedWeek = (cycle,week) => Date.parse(cycle) + 7*(week-1)*86400000 >= Date.parse('2026-12-13');
export const leaguePrefix = group => group ? 'League '+String(group).split('_')[0]+' · ' : '';
export const isSave = rule => ['save','range'].includes(rule?.mode);
const points = n => Number.isSafeInteger(n) && n > 0 && n <= 1e12;
export function validRule(r) {
  if (['normal','free','inherit'].includes(r?.mode)) return true;
  if (r?.mode === 'minimum') return points(r.minimum);
  return isSave(r) && points(r.maximum) && (r.tolerance === 0 || points(r.tolerance)) &&
    (r.mode === 'save' || (points(r.minimum) && r.minimum <= r.maximum));
}
export function scoreTarget(rule, value) {
  if (rule?.mode === 'minimum') return value >= rule.minimum ? ['green','Met minimum'] : ['red','Below minimum'];
  if (!isSave(rule)) return [];
  const {maximum = 6000000, tolerance = 1500000} = rule;
  const low = rule.mode === 'range' ? rule.minimum : maximum;
  if (value < low) return ['yellow', value < low - tolerance ? 'Below lower buffer' : 'Below target'];
  if (value <= maximum) return ['green','On target'];
  const over = value - maximum;
  return (rule.mode === 'range' ? over > tolerance : over >= tolerance)
    ? ['red','Over save limit'] : ['yellow','Above target'];
}

export function effectiveRules(targets, byes, cycle, week) {
  const fallback = byes.some(b => b.cycle === cycle && b.week === week) ? 'save' : 'normal';
  return Array.from({length:6}, (_,i) => {
    const day = i+1;
    const rule = targets.find(t => t.cycle === cycle && t.week === week && t.day === day);
    const mode = rule?.mode || fallback;
    const maximum = rule?.maximum ?? 6000000;
    const minimum = rule?.minimum ?? 0;
    const tolerance = rule?.tolerance ?? 1500000;
    const m = n => n/1e6 + 'M';
    const label = {save:'SAVE ' + m(maximum), range:'SAVE ' + m(minimum)+'–'+m(maximum),
      minimum:'MIN '+m(minimum), free:'FREE', normal:rule ? 'PUSH' : ''}[mode];
    return {day, mode, minimum, maximum, tolerance, label};
  });
}

// Walk backwards separately for each weekday. A regular push consumes only its own day.
export function historyFor(targets, byes, cycle, week) {
  if (!Number.isInteger(week) || week < 1 || week > 4 || !Number.isFinite(Date.parse(cycle))) return [];
  const open = new Set([1,2,3,4,5,6]);
  const history = [];
  while (open.size) {
    if (--week === 0) {
      cycle = new Date(Date.parse(cycle) - 28*86400000).toISOString().slice(0,10);
      week = 4;
    }
    if (!trackedWeek(cycle,week)) break;
    for (const rule of effectiveRules(targets,byes,cycle,week)) {
      if (!open.has(rule.day) || rule.mode === 'free') continue;
      if (isSave(rule)) history.push({...rule,cycle,week});
      else open.delete(rule.day);
    }
  }
  return history;
}

export function evaluate(rule, score, prior, complete) {
  const known = Number.isFinite(score);
  const [color,label] = known ? scoreTarget(rule,score) : [];
  const result = {color,label};
  if (known && isSave(rule) && score > rule.maximum) result.over = score - rule.maximum;
  if (isSave(rule) && color === 'red') {
    const higher = prior && prior.score >= score ? prior : undefined;
    return {...result,status:'issued',target:(higher?.score ?? score)*3,prior:higher};
  }
  if (!prior) return result;
  const target = prior.score*3;
  const status = isSave(rule) || rule.mode === 'free' ? 'held'
    : !known ? 'pending' : score >= target ? 'met' : complete ? 'missed' : 'pending';
  return {...result,status,target,prior,color:status === 'missed' ? 'red' : color || (status === 'met' ? 'green' : undefined)};
}

export const pageLabels = Object.freeze({'duel-accountability':'Duel Accountability', warehouses:'Warehouses', polls:'Polls'});
export const hasPage = (user,key) => Object.hasOwn(pageLabels,key) && (isOwner(user) ||
  Boolean(user?.publicId && !user.isAdmin && !user.isGuest && Array.isArray(user.pages) && user.pages.includes(key)));
export const canReviewDuel = user => hasPage(user,'duel-accountability');
