import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { configureMemberAccess } from '../deployments/36c/configure-member-access.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const profile = JSON.parse(fs.readFileSync(path.join(root, 'deployments/36c/profile.json')));
const databaseId = process.argv[2];
if (!/^[a-f0-9-]{36}$/i.test(databaseId || '')) throw new Error('Supply the NEW 36C D1 UUID.');
const local = process.argv.includes('--local-dev');
const out = path.join(root, local ? '.build-36c-local' : '.build-36c');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
// Build a separate branded artifact. The original WDZ source remains untouched.
// Legacy modules contain alliance constants and SQL literals as well as UI copy.
for (const dir of ['src', 'public']) {
  fs.cpSync(path.join(root, dir), path.join(out, dir), { recursive: true });
  for (const file of fs.readdirSync(path.join(out, dir))) {
    if (!/\.(js|html|css|txt|svg)$/.test(file)) continue;
    const target = path.join(out, dir, file);
    let text = fs.readFileSync(target, 'utf8');
    // The template signatures use LF, including in Windows local checkouts.
    text = text.replaceAll('\r\n', '\n');
    text = text
      .replaceAll('wdz.state305.cc', profile.hostname)
      .replaceAll('State305', 'State261')
      .replaceAll('WDZ', profile.allianceAbbr)
      .replace(/\b305\b/g, String(profile.stateId));
    // Hide retired photo variants only in the 36C artifact, including direct image requests.
    if (file === 'scoring-entry-v159.js' || file === 'app.js') {
      const declaration = /const CANYON_LANGUAGES = (\[[\s\S]*?\]);/;
      if (!declaration.test(text)) throw new Error('Canyon language declaration changed: ' + file);
      text = text.replace(declaration, (_, list) =>
        'const CANYON_LANGUAGES = ' + list + '.filter(({ code }) => !' +
        JSON.stringify(profile.hiddenCanyonPhotoLanguages) + '.includes(code));');
    }
    if (file === 'app.js') {
      const entry = "async function renderCanyon() {";
      if (!text.includes(entry)) throw new Error('Canyon page entry changed');
      text = "import { renderCanyonGuide } from './canyon-guide.js';\n" +
        text.replace(entry, "function renderCanyon() { renderCanyonGuide(document.getElementById('main')); }\nasync function renderLegacyCanyon() {");
    }
    if (file === 'index.js') {
      text = text.replace('FROM duel_weekly WHERE cycle_id=?', "FROM duel_weekly WHERE cycle_id=? AND alliance_abbr='36C' AND score>0");
      const signature = 'first_seen_at, last_seen_at)\n      VALUES(?,?,?,?,?,?,?,?,?,?)';
      if (!text.includes(signature)) throw new Error('Sync player insert changed');
      text = text.replace(signature, 'first_seen_at, last_seen_at, login_enabled)\n      VALUES(?,?,?,?,?,?,?,?,?,?,0)');
    }
    if (file === 'app.js') {
      const route = "    await api('/api/auth/login', {";
      const readUid = "  const uid = String(uidInput?.value || '').replace(/[^0-9]/g, '');\n  if (uidInput) uidInput.value = uid;";
      if (!text.includes(route) || !text.includes(readUid)) throw new Error('Player sign-in changed');
      text = text
        .replace('inputmode="numeric" autocomplete="off"', 'type="password" autocomplete="off"')
        .replace(readUid, "  const value = String(uidInput?.value || '');\n  const uid = value.trim().replace(/\\s/g, '');\n  const ownerSignIn = !/^\\d+$/.test(uid);")
        .replace(route, "    await api(ownerSignIn ? '/api/auth/owner-login' : '/api/auth/login', {")
        .replace('body: JSON.stringify({ uid })', 'body: JSON.stringify(ownerSignIn ? { password: value } : { uid })')
        .replace('error.textContent = err.message;', "error.textContent = ownerSignIn ? 'Sign-in failed. Check your entry and try again.' : err.message;")
        .replace("    button.disabled = false;\n    button.textContent = 'Open Alliance Tracker';", "    if (ownerSignIn && uidInput) uidInput.value = '';\n    button.disabled = false;\n    button.textContent = 'Open Alliance Tracker';");
    }
    if (file === 'app-v075.js') {
      text=text.replace('if (!cycle || !week) return;', 'if (!cycle || !week) return; if (cycle.dataset.opening || cycle.dataset.catalog) { duelEntryPending=false; markDuelResolving(false); return; }');
    }
    if (file === 'app-v062.js') {
      const legacyColoring = '      if (!cell) return;';
      if (!text.includes(legacyColoring)) throw new Error('Legacy Duel score colors changed');
      text = text.replace(legacyColoring, "      if (!cell || cell.hasAttribute('data-duel-target')) return;");
    }
    const loginMount = { 'app-v081.js': 'mountGuestLogin', 'app-v084.js': 'mountPreviewEntry' }[file];
    if (dir === 'public' && loginMount) {
      const call = loginMount + '();';
      if (!text.includes(call)) throw new Error('Login shortcut hook changed: ' + file);
      text = text.replace(call, '/* Front page shortcut omitted on 36C. */');
      if (file === 'app-v081.js') text = text.replace('await mountGuestAdmin();', '');
    }
    if (file === 'app.js') {
      text = text.replace('captured in selected duel', '36C members scored in selected duel');
    }
    // Never bootstrap credentials or privileges from a legacy player name.
    if (file === 'entry.js') {
      text = text.replace(/async function bootstrapAdmin\(env\) \{[\s\S]*?\n\}/,
        'async function bootstrapAdmin(env) { /* Explicit admin provisioning required. */ }');
    }
    if (file === 'scoring-entry-v160.js') {
      text = text.replace('if (!credential && allowBootstrap && Number(player.is_admin || 0) === 1)',
        'if (false /* Legacy default password bootstrap disabled for 36C */)');
    }
    if (file === 'scoring-entry-v152.js') {
      text=text.replace('outcome_source=excluded.outcome_source\n  `)', "outcome_source=excluded.outcome_source\n    WHERE duel_results.outcome_source <> 'validated_terminal_official'\n      AND (duel_results.outcome_source <> 'validated_terminal_own_total'\n        OR (excluded.outcome_source = 'completed_days_rankings' AND excluded.captured_at > duel_results.captured_at))\n  `)");
    }
    fs.writeFileSync(target, text);
  }
}
fs.copyFileSync(path.join(root, 'deployments/36c/canyon-guide.js'), path.join(out, 'public/canyon-guide.js'));
fs.copyFileSync(path.join(root, 'deployments/36c/duel-league.js'), path.join(out, 'public/duel-league.js'));
// Feature visibility is scoped to this deployment; source pages and scoring remain intact.
const appPath = path.join(out,'public/app.js');
let appText = fs.readFileSync(appPath,'utf8');
appText = appText.replace('const icons = {', `const icons = {
  crossedSwords: '<svg viewBox="0 0 24 24" aria-hidden="true"><g style="fill:var(--blue-soft);stroke:currentColor;stroke-width:1.3;stroke-linejoin:round"><path d="M12 1.25 13.8 4.2V16.1H15.45Q16.2 16.1 16.2 16.9V17.8H13.05V21L13.65 21.65V22.7L12 23.15 10.35 22.7V21.65L10.95 21V17.8H7.8V16.9Q7.8 16.1 8.55 16.1H10.2V4.2Z" transform="rotate(45 12 11.5)"/><path d="M12 1.25 13.8 4.2V16.1H15.45Q16.2 16.1 16.2 16.9V17.8H13.05V21L13.65 21.65V22.7L12 23.15 10.35 22.7V21.65L10.95 21V17.8H7.8V16.9Q7.8 16.1 8.55 16.1H10.2V4.2Z" transform="rotate(-45 12 11.5)" style="stroke:var(--blue-soft);stroke-width:3.2"/><path d="M12 1.25 13.8 4.2V16.1H15.45Q16.2 16.1 16.2 16.9V17.8H13.05V21L13.65 21.65V22.7L12 23.15 10.35 22.7V21.65L10.95 21V17.8H7.8V16.9Q7.8 16.1 8.55 16.1H10.2V4.2Z" transform="rotate(-45 12 11.5)"/></g></svg>',
  growthLine: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4v16h16M7 15l5-5 3 2 5-6m-4 0h4v4"/></svg>',
  leagueBracket: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h4v6H3m0 4h4v6H3m4-13h5v10H7m5-5h8"/><circle cx="20" cy="12" r="1.5"/></svg>',
  canyonMap: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Zm6-3v15m6-12v15"/></svg>',`);
appText = appText.replace("featureCard('duel', 'duel'", "featureCard('duel', 'crossedSwords'");

appText = "import { renderDuelLeague } from './duel-league.js';\n" + appText;
appText = appText.replace("${navButton('duel', 'Alliance Duel')}","${navButton('duel', 'Alliance Duel')}\n            ${navButton('duel-league', 'Duel League')}");
appText = appText.replace("function navigate(route, push = true) {", "function navigate(route, push = true) {\n  if (['state-ruler','glory-war','guide'].includes(route)) { route='home'; history.replaceState(null,'','/'); }");
appText = appText.replace(/^.*featureCard\('(state-ruler|glory-war)',.*\n/gm, '');
appText = appText.replace("const allowed = ['home',", "const allowed = ['duel-league', 'home',");
appText = appText.replace("if (route === 'duel') return renderDuelPage();", "if (route === 'duel-league') return renderDuelLeague(document.getElementById('main'));\n  if (route === 'duel') return renderDuelPage();");
appText = appText.replace('Alliance Duel today, with State Ruler, Glory War and the combined seasonal participation leaderboard built into the same identity system.', 'Alliance Duel scores, the Duel League opponent path, and the Canyon Clash battle plan in one place.');
appText = appText.replace("Track Alliance Duel performance now, add State Ruler and Glory War as their game responses are confirmed, and keep a stable player identity through every name change.", "Track Alliance Duel scores, explore the Duel League opponent path, and prepare for Canyon Clash.");
appText = appText.replace(/(\$\{featureCard\('duel',.*\)\})/, "$1\n        ${featureCard('power', 'growthLine', 'Power Rankings', 'Player growth', 'Compare your stats across scans.', 'Power', 'amber')}\n        ${featureCard('duel-league', 'leagueBracket', 'Duel League', 'Bracket & history', 'Explore matchups and past league results.', 'League', 'amber')}\n        ${featureCard('canyon', 'canyonMap', 'Canyon Clash', 'Battle plan', 'Team positions and rotations for every phase.', 'Plan', 'amber')}");
appText = "import { renderLifetimeLeaderboard, compactScoreUpdate } from './lifetime-leaderboard.js?v=3';\n" + appText;
appText = appText.replace("if (route === 'leaderboards') return renderParticipation();", "if (route === 'leaderboards') return renderLifetimeLeaderboard(document.getElementById('main'));");
appText = appText.replace("state.participation = await api('/api/participation')", "state.participation = await api('/api/duel/lifetime-contribution')");
appText = appText.replace("'Combined participation'", "'Lifetime Duel points'");
appText = "import { renderPower } from './power-page.js?v=7';\nimport { mountPowerAdmin } from './power-admin.js';\n" + appText;
appText = appText.replace("${navButton('duel-league', 'Duel League')}", "${navButton('power', 'Power')} ${navButton('duel-league', 'Duel League')}");
appText = appText.replace("const allowed = ['duel-league',", "const allowed = ['power', 'duel-league',");
appText = appText.replace("if (route === 'duel-league')", "if (route === 'power') return renderPower(document.getElementById('main'));\n  if (route === 'duel-league')");
fs.copyFileSync(path.join(root,'deployments/36c/power.js'),path.join(out,'power.js'));
fs.copyFileSync(path.join(root,'deployments/36c/power-admin.js'),path.join(out,'public/power-admin.js'));
fs.copyFileSync(path.join(root,'deployments/36c/power-page.js'),path.join(out,'public/power-page.js'));
appText = appText.replace("document.getElementById('weights-form').addEventListener('submit', saveWeights);", "document.getElementById('weights-form').addEventListener('submit', saveWeights);\n    void mountPowerAdmin(document.getElementById('main'));");
appText = appText
  .replace('Participation weights</h3>', 'Contribution weights</h3>')
  .replace('Weights only apply when that event has captured data. Until then it is excluded from the combined metric.', 'Enter event weights as percentages. Duel is the only active event in Overall Contribution.')
  .replace('(summary.weights || []).map(weight', "(summary.weights || []).sort((a, b) => ['alliance_duel', 'state_ruler', 'glory_war'].indexOf(a.eventType) - ['alliance_duel', 'state_ruler', 'glory_war'].indexOf(b.eventType)).map(weight")
  .replace('min="0" max="10" step="0.1" name="${esc(weight.eventType)}" value="${weight.weight}"', 'min="0" max="100" step="0.01" required aria-label="${esc(weight.label)} percent" name="${esc(weight.eventType)}" value="${Math.round(weight.weight * 10000) / 100}"')
  .replace('[key, Number(value)]', '[key, Number(value) / 100]');
appText = appText.replace("'Live', 'green')}", "compactScoreUpdate(participation.latestCapture), 'green')}")
  .replace("'Live', 'blue')}", "compactScoreUpdate(), 'blue')}");
const homeEnhancerPath = path.join(out, 'public/app-v067.js');
const homeEnhancer = fs.readFileSync(homeEnhancerPath, 'utf8');
const duelFetchAnchor = '          leader = [...(duel.players || [])]';
if (!homeEnhancer.includes(duelFetchAnchor)) throw new Error('36C home Duel refresh changed.');
fs.writeFileSync(homeEnhancerPath, "import { compactScoreUpdate } from './lifetime-leaderboard.js?v=3';\n" +
  homeEnhancer.replace(duelFetchAnchor, "          setText(duelCard.querySelector('.card-footer .badge'), compactScoreUpdate(duel.summary?.latestCapture));\n" + duelFetchAnchor));
const olderDuelEnhancerPath = path.join(out, 'public/app-v064.js');
const olderDuelEnhancer = fs.readFileSync(olderDuelEnhancerPath, 'utf8');
// The current enhancer owns both member-facing context lookups in 36C.
fs.writeFileSync(olderDuelEnhancerPath, olderDuelEnhancer.replace(/^\s+enhance(?:HomeOpponent|DuelContext)\(\),$/gm, ''));
// A Sunday draw can exist before the dashboard has any player scores for it.
const duelHeader=`async function renderDuelPage() {
  try {
    const dashboard = await ensureDashboard();`;
const duelLoad='async function loadDuel() {';
if (!appText.includes(duelHeader)||!appText.includes(duelLoad)) throw Error('Duel page changed');
appText=appText.replace("metric('Current duel',", "metric('Latest scored league',").replace(duelHeader,`async function renderDuelPage() {
  try {
    const [league,dashboard,{leagueTitle}]=await Promise.all([api('/api/duel/league').catch(()=>null),ensureDashboard(),import('./duel-league.js')]);
    if(location.hash!=='#duel')return;`)
 .replace("document.getElementById('cycle-select').addEventListener",`const cycles=document.getElementById('cycle-select');
    if (!cycles?.isConnected) return;
    cycles.setAttribute('aria-label','Duel League');
    for(const option of cycles.options) option.textContent=leagueTitle(league,option.value);
    document.getElementById('week-select').setAttribute('aria-label','Week');
    const opening=league?.matches?.find(m=>m.cycle_week===1);
    if (league?.openingAvailable && opening && league.cycleId>(dashboard.cycles?.[0]?.id||'')) {
      cycles.dataset.opening=league.cycleId;
      cycles.dataset.opponent=opening.opponent_abbr+' · State '+opening.opponent_state;
      cycles.prepend(new Option(leagueTitle(league,league.cycleId),league.cycleId));
      cycles.value=league.cycleId;
      state.selectedCycle=league.cycleId;
      state.selectedWeek=1;
      document.getElementById('week-select').value='1';
    }
    const weeks=document.getElementById('week-select');
    function populateWeeks(){
      const entries=(league?.weekCatalog||[]).filter(w=>w.cycle===cycles.value);
      const available=entries.length ? entries : [1,2,3,4].map(week=>({week}));
      weeks.replaceChildren(...available.slice().sort((a,b)=>a.week-b.week).map(w=>
        new Option('Week '+w.week+(w.opponent?' · 36C vs '+w.opponent:''),w.week)));
      state.selectedWeek=entries.length ? Math.max(...entries.map(w=>w.week)) : 1;
      weeks.value=String(state.selectedWeek);
      document.querySelector('#main .page-head h1').textContent='Alliance Duel';
      document.getElementById('duel-content').innerHTML='<div class="empty">Loading Alliance Duel scores…</div>';
    }
    if(league?.weekCatalog?.length){
      cycles.dataset.catalog='1';
      cycles.value=state.selectedCycle=cycles.options[0].value;
      populateWeeks();
    }
    document.getElementById('cycle-select').addEventListener`)
 .replace('state.selectedCycle = event.target.value; loadDuel();','state.selectedCycle = event.target.value; populateWeeks(); loadDuel();')
 .replace(duelLoad,duelLoad+`
  const picker=document.getElementById('cycle-select');
  if (picker?.dataset.opening) {
    const pending=state.selectedCycle===picker.dataset.opening;
    const weekPicker=document.getElementById('week-select');
    weekPicker.disabled=pending;

    document.querySelector('#main .page-head h1').textContent='Alliance Duel';
    if (pending) {
      state.selectedWeek=1;
      weekPicker.value='1';
      const plan=await api('/api/duel?cycle='+encodeURIComponent(picker.dataset.opening)+'&week=1').catch(()=>null);
      if (!picker.isConnected || state.selectedCycle!==picker.dataset.opening) return;
      const labels=!plan ? "Day targets unavailable." : (plan.dayTargets||[]).filter(r=>r.label && r.mode!=='free').map(r=>'<span class="duel-result-badge save">D'+r.day+' '+esc(r.label)+'</span>').join(' ');
      document.getElementById('duel-content').innerHTML='<section class="card"><div class="eyebrow">UPCOMING MATCHUP</div><h2>36C vs '+esc(picker.dataset.opponent)+'</h2>'+labels+'<p>Waiting for the first scores. Select the previous league to see its final results.</p></section>';
      return;
    }
  }`);
fs.writeFileSync(appPath,appText);
fs.copyFileSync(path.join(root,'deployments/36c/lifetime-contribution.js'),path.join(out,'lifetime-contribution.js'));
fs.copyFileSync(path.join(root,'deployments/36c/lifetime-leaderboard.js'),path.join(out,'public/lifetime-leaderboard.js'));

const orderPath=path.join(out,'public/app-v080.js');
const navSource=fs.readFileSync(orderPath,'utf8');
if (!navSource.includes("'Guide','Polls'")) throw new Error('36C navigation order changed');
fs.writeFileSync(orderPath,navSource.replace("'Guide','Polls'", "'Guide','Duel Accountability','Warehouses','Polls'").replace("'Alliance Duel','State Ruler'","'Alliance Duel','Points Calculator · Beta','Power','Duel League','State Ruler'"));
const guidePath=path.join(out,'public/app-v072.js');
let guide=fs.readFileSync(guidePath,'utf8');
// Prevent the retained guide extension from mounting navigation or a direct route.
guide=guide.replace('function ensureGuideNav() {','function ensureGuideNav() { return;');
guide=guide.replace("location.hash !== '#guide'", "true /* Guide paused on 36C */");
fs.writeFileSync(guidePath,guide);

// Keep the supplied alliance identity and theme isolated to the 36C artifact.
fs.cpSync(path.join(root, 'deployments/36c/brand'), path.join(out, 'public/brand'), { recursive: true });
const portalPath = path.join(out, 'public/app.js');
let portal = fs.readFileSync(portalPath, 'utf8');
const headerMark = '<span class="brand-mark">261</span>';
const loginMark = '<div class="login-crest"><small>STATE</small><strong>261</strong></div>';
if (!portal.includes(headerMark) || !portal.includes(loginMark)) throw new Error('36C logo mounts changed');
portal = portal.replace(headerMark, '<span class="brand-mark"><img src="/brand/alliance-36c-icon.svg" alt="36C" width="48" height="52"></span>')
  .replace(loginMark, '<div class="login-crest"><img src="/brand/alliance-36c-crest.svg" alt="36C Alliance" width="156" height="156"></div>');
fs.writeFileSync(portalPath, portal);
const htmlPath = path.join(out, 'public/index.html');
let html = fs.readFileSync(htmlPath, 'utf8')
  .replace('<html lang="en">', '<html lang="en" data-theme="dark">')
  .replace('<link rel="icon" href="/favicon.svg" type="image/svg+xml">', [
    '<link rel="icon" href="/brand/alliance-36c-favicon-48.png" type="image/png" sizes="48x48">',
    '<link rel="icon" href="/brand/alliance-36c-favicon-180.png" type="image/png" sizes="180x180">',
    '<link rel="icon" href="/brand/alliance-36c-favicon.svg" type="image/svg+xml" sizes="any">',
    '<link rel="apple-touch-icon" href="/brand/alliance-36c-favicon-180.png" sizes="180x180">'
  ].join('\n  '))
  .replace('</head>', '<link rel="stylesheet" href="/brand/theme.css?v=15">\n</head>');
fs.writeFileSync(htmlPath, html);

fs.cpSync(path.join(root, 'deployments/36c/migrations'), path.join(out, 'migrations'), { recursive: true });
fs.copyFileSync(path.join(root, 'deployments/36c/entry.js'), path.join(out, 'entry.js'));
fs.copyFileSync(path.join(root, 'deployments/36c/member-pins.mjs'), path.join(out, 'member-pins.mjs'));
fs.copyFileSync(path.join(root, 'deployments/36c/roster-access.mjs'), path.join(out, 'roster-access.mjs'));
configureMemberAccess(root, out, { invitations: !local || process.argv.includes('--snapshot'), allowDemo: local });
for (const dir of [out,path.join(out,'public')]) fs.copyFileSync(path.join(root,'deployments/36c/duel-rules.mjs'),path.join(dir,'duel-rules.mjs'));
fs.copyFileSync(path.join(root, 'deployments/36c/duel-targets.mjs'), path.join(out, 'duel-targets.mjs'));
fs.copyFileSync(path.join(root, 'deployments/36c/duel-target-ui.js'), path.join(out, 'public/duel-target-ui.js'));
let duelTargetApp = fs.readFileSync(appPath, 'utf8');
duelTargetApp = duelTargetApp
  .replace("applyTheme(localStorage.getItem('alliance-theme') || 'dark');", "root.dataset.theme = 'dark';")
  .replace(/^.*id="theme-button".*\n/m, '')
  .replace(/^.*getElementById\('theme-button'\)\.addEventListener.*\n/m, '')
  .replace(/^ *refreshThemeIcon\(\);\n/gm, '')
  .replace(/function applyTheme\(theme\) \{[\s\S]*?(?=function showToast)/, '');

duelTargetApp = duelTargetApp
  .replace('Sum of currently captured daily player rows', 'Total of available daily player scores')
  .replace('Last captured', 'Last updated')
  .replace('No capture', 'No update yet')
  .replace('Captured player total', 'Player score total')
  .replace('Not captured yet', 'Scores pending');

for (const [before, after] of [
  ["mountAdminSections(document.getElementById('main'));", "mountAdminSections(document.getElementById('main'));\n    void mountDuelTargets(document.getElementById('main'), api);"],
  ["const allowed = [", "const allowed = [...Object.keys(pageLabels), "],
  ["(route === 'admin' && !state.user?.isAdmin)", "(route === 'admin' && !state.user?.isAdmin) || (Object.hasOwn(pageLabels,route) && !hasPage(state.user,route))"],
  ["${state.user.isAdmin ? navButton('admin', 'Admin')", "${Object.entries(pageLabels).filter(([key])=>hasPage(state.user,key)).map(([key,label])=>navButton(key,label)).join(' ')} ${state.user.isAdmin ? navButton('admin', 'Admin')"],
  ["if (route === 'admin') return renderAdmin();", "if (route === 'polls') return openFeature(async()=> (await import('./app-v073.js')).renderPollArchive);\n  if (route === 'warehouses') return openFeature(async()=> { const [feature]=await Promise.all([import('./warehouse-submissions.mjs'),loadCalculatorStyles()]); return ()=>{main.innerHTML='<div class=eyebrow>36C · Leadership</div><h1>Warehouses</h1>';feature.mountWarehouseAdmin(main);}; });\n  if (route === 'duel-accountability') return renderAccountability(main,api,esc);\n  if (route === 'admin') return renderAdmin();"],
  ['.map(value => `<td class="numeric">${fmt(value)}</td>`)', '.map((value, index) => targetScoreCell(data, value, index, fmt(value), row.playerDayScoresAvailable?.[index]))']
]) {
  if (!duelTargetApp.includes(before)) throw new Error('36C Duel target mount changed: ' + before);
  duelTargetApp = duelTargetApp.replace(before, after);
}
fs.copyFileSync(path.join(root,'deployments/36c/duel-accountability.js'),path.join(out,'public/duel-accountability.js'));
fs.writeFileSync(appPath, "import {hasPage,pageLabels,isOwner} from './duel-rules.mjs';\nimport {mountPageAccess} from './page-access.js';\nimport {renderAccountability} from './duel-accountability.js';\nimport { mountDuelTargets, targetScoreCell } from './duel-target-ui.js';\n" + duelTargetApp);

{
  fs.copyFileSync(path.join(root,'deployments/36c/warehouse-api.mjs'),path.join(out,'warehouse-api.mjs'));
  fs.copyFileSync(path.join(root,'deployments/36c/warehouse-photos.mjs'),path.join(out,'warehouse-photos.mjs'));
  const calculatorFiles = ['warehouse-gallery.mjs',
    'duel-calculator.mjs', 'duel-calculator-rules.mjs',
    'warehouse-catalog.mjs', 'warehouse-icons.mjs', 'warehouse-submissions.mjs',
    'warehouse-import.mjs', 'warehouse-grid.mjs', 'warehouse-reference.json', 'warehouse-reference.webp',
    'duel-calculator-ocr.mjs', 'duel-calculator.css'
  ];
  for (const file of calculatorFiles) {
    fs.copyFileSync(path.join(root, 'deployments/36c', file), path.join(out, 'public', file));
  }
  fs.cpSync(path.join(root,'deployments/36c/warehouse-icons'),path.join(out,'public/warehouse-icons'),{ recursive:true });
  const ocrDir = path.join(out,'public/duel-ocr');
  fs.mkdirSync(ocrDir);
  for (const file of [
    'tesseract.js/dist/tesseract.esm.min.js', 'tesseract.js/dist/worker.min.js',
    'tesseract.js/dist/worker.min.js.LICENSE.txt', 'tesseract.js-core/tesseract-core-lstm.wasm.js',
    'tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
    'tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js', '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'
  ]) {
    fs.copyFileSync(path.join(root,'node_modules',file),path.join(ocrDir,path.basename(file)));
  }
  const app = fs.readFileSync(appPath, 'utf8');
  const routes = "const allowed = [";
  const duel = "if (route === 'duel') return renderDuelPage();";
  const calculatorNav = "${navButton('duel', 'Alliance Duel')}";
  const homeDuelCard = "${featureCard('duel', 'crossedSwords',";
  if (![routes, duel, calculatorNav, homeDuelCard].every(anchor => app.includes(anchor))) throw new Error('Duel calculator mount changed.');
  const adminMount = "mountAdminSections(document.getElementById('main'));";
  if (!app.includes(adminMount)) throw new Error('Duel calculator admin mount changed.');
  fs.writeFileSync(appPath, "import { renderDuelCalculator } from './duel-calculator.mjs';\n" + app
    .replace(adminMount, "if (isOwner(state.user)) mountPageAccess(document.getElementById('main'),api,esc);\n    " + adminMount)
    .replace(routes, routes + "'duel-calculator', ")
    .replace(duel, "if (route === 'duel-calculator') return renderDuelCalculator(main, state.user.publicId);\n  " + duel)
    .replace(homeDuelCard, `<a class="card feature-card clickable calculator-home-card" href="#duel-calculator">
          <div class="feature-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="2" width="14" height="20" rx="2"/><path d="M8 6h8M8 11h1m6 0h1M8 15h1m6 0h1M8 19h1m6 0h1"/></svg></div>
          <div class="eyebrow" style="color:var(--muted)">Duel planning</div>
          <h2>Points Calculator</h2><p>Estimate points from your warehouse and planned actions.</p>
          <div class="card-footer"><span class="badge badge-blue">Beta</span><span class="arrow" aria-hidden="true">→</span></div>
        </a>
        ` + homeDuelCard)
    .replace(calculatorNav, calculatorNav + "\n            ${navButton('duel-calculator', 'Points Calculator · Beta')}"));
  fs.writeFileSync(htmlPath, fs.readFileSync(htmlPath, 'utf8')
    .replace('</head>', '<link rel="stylesheet" href="/duel-calculator.css">\n</head>'));
}

// Load independent feature code when a signed-in route needs it.
{
  let app = fs.readFileSync(appPath, 'utf8');
  function replace(before, after) {
    if (!app.includes(before)) throw new Error('36C route integration changed: ' + before);
    app = app.replace(before, after);
  }

  for (const [symbol, file] of [
    ['renderDuelCalculator', 'duel-calculator.mjs'],
    ['renderDuelLeague', 'duel-league.js'],
    ['renderPower', 'power-page.js?v=7'],
    ['mountPowerAdmin', 'power-admin.js'],
    ['renderCanyonGuide', 'canyon-guide.js']
  ]) replace("import { " + symbol + " } from './" + file + "';\n", '');

  replace("return renderDuelCalculator(main, state.user.publicId);",
    "return openFeature(async () => { const [feature] = await Promise.all([import('./duel-calculator.mjs'), loadCalculatorStyles()]); return () => feature.renderDuelCalculator(main, state.user.publicId); });");
  replace("return renderPower(document.getElementById('main'));",
    "return openFeature(async () => { const feature = await import('./power-page.js?v=7'); return () => feature.renderPower(main); });");
  replace("return renderDuelLeague(document.getElementById('main'));",
    "return openFeature(async () => { const feature = await import('./duel-league.js'); return () => feature.renderDuelLeague(main); });");
  replace("return renderCanyon();",
    "return openFeature(async () => { const feature = await import('./canyon-guide.js'); return () => feature.renderCanyonGuide(main); });");
  replace("function renderCanyon() { renderCanyonGuide(document.getElementById('main')); }", "");
  replace("    void mountPowerAdmin(document.getElementById('main'));",
    `    const [power] = await Promise.allSettled([import('./power-admin.js')]);
    if (state.navigation !== navigation) return;
    const main = document.getElementById('main');
    if (power.status === 'fulfilled') void power.value.mountPowerAdmin(main);
    for (const [name, result] of [['Power tools', power]]) {
      if (result.status !== 'rejected') continue;
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'btn';
      retry.textContent = name + ' unavailable. Retry';
      retry.onclick = () => location.reload();
      main.append(retry);
    }`);
  replace("  if (!state.user?.isAdmin) return navigate('home');\n  try {",
    "  if (!state.user?.isAdmin) return navigate('home');\n  const navigation = state.navigation;\n  try {");
  replace("    state.admin = summary;", "    if (state.navigation !== navigation) return;\n    state.admin = summary;");

  replace('      <footer class="main footer">', `      <nav class="mobile-quick-nav" aria-label="Quick navigation">
        <button type="button" data-quick-route="home">Home</button>
        <button type="button" data-quick-route="duel">Duel</button>
        <button type="button" data-quick-route="duel-calculator">Calculator</button>
        <button type="button" data-quick-more aria-controls="primary-nav" aria-expanded="false">More</button>
      </nav>
      <footer class="main footer">`);
  replace("  const closeMobileNav = () => {", `  const more = document.querySelector('[data-quick-more]');
  more.addEventListener('click', () => mobileNavButton.click());
  document.querySelectorAll('[data-quick-route]').forEach(button => button.addEventListener('click', () => {
    closeMobileNav();
    navigate(button.dataset.quickRoute);
    window.scrollTo(0, 0);
  }));
  const closeMobileNav = () => {
    more.setAttribute('aria-expanded', 'false');`);
  replace("    mobileNavButton.setAttribute('aria-expanded', String(open));",
    "    mobileNavButton.setAttribute('aria-expanded', String(open));\n    more.setAttribute('aria-expanded', String(open));");
  replace("  state.route = route;", `  state.route = route;
  document.querySelectorAll('[data-quick-route]').forEach(button => {
    if (button.dataset.quickRoute === route) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });`);
  replace("  const data = state.duel;\n  const metricOptions",
    `  const data = state.duel;
  const latestDay = (data.days || []).filter(day =>
    day.officialAllianceScore != null || (day.captured && day.playerScoresAvailable !== false && day.calculatedTotal != null)
  ).sort((a, b) => b.dayIndex - a.dayIndex)[0];
  const metricOptions`);
  replace('    <section class="day-grid">', `    <div class="duel-actions">\${latestDay ? '<button type="button" class="btn duel-latest-day">Jump to latest scored day</button>' : ''}</div>
    <section class="day-grid">`);
  replace("  renderDuelTable();\n}\n\nfunction dayCard", `  document.querySelector('.duel-latest-day')?.addEventListener('click', () => {
    const metric = document.getElementById('duel-metric');
    metric.value = 'day' + latestDay.dayIndex;
    metric.dispatchEvent(new Event('change'));
    metric.focus({preventScroll:true});
    metric.scrollIntoView({block:'center'});
  });
  renderDuelTable();
}

function dayCard`);

  fs.writeFileSync(appPath, app + `
let calculatorStyles;
function loadCalculatorStyles() {
  calculatorStyles ??= new Promise((resolve,reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/duel-calculator.css';
    link.onload = resolve;
    link.onerror = () => {
      link.remove();
      calculatorStyles = undefined;
      reject(new Error('Calculator styles could not load.'));
    };
    document.head.append(link);
  });
  return calculatorStyles;
}

async function openFeature(load) {
  const navigation = state.navigation;
  try {
    const render = await load();
    if (state.navigation === navigation) await render();
  } catch {
    if (state.navigation !== navigation) return;
    const message = document.createElement('p');
    message.setAttribute('role', 'alert');
    message.textContent = 'This page could not load.';
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'btn';
    retry.textContent = 'Retry';
    retry.onclick = () => location.reload();
    document.getElementById('main').replaceChildren(message, retry);
  }
}
`);
  fs.writeFileSync(htmlPath, fs.readFileSync(htmlPath, 'utf8')
    .replace('<link rel="stylesheet" href="/duel-calculator.css">\n', ''));
}

// The main element survives navigation. Bind each restore request to its own Admin tab.
const historyFile=path.join(out,'public/data-history-v112.js');
const historyScript=fs.readFileSync(historyFile,'utf8')
  .replace("const main = document.getElementById('main');", "const main = document.getElementById('local-admin-panel-history');")
  .replace("main?.querySelector('.page-head h1')", "main?.closest('#main')?.querySelector('.page-head h1')")
  .replace("if (main !== document.getElementById('main')) return;", "if (!main.isConnected) return;")
  .replace('busy = false;\n  }', 'busy = false;\n    if (!main.isConnected) schedule();\n  }');
if (!historyScript.includes('local-admin-panel-history') || !historyScript.includes('if (!main.isConnected) return;')) throw Error('Restore mount changed');
fs.writeFileSync(historyFile,historyScript);
fs.writeFileSync(htmlPath,fs.readFileSync(htmlPath,'utf8').replace('data-history-v112.js?v=112','data-history-v112.js?v=113'));

// Route Polls through the same page registry as other leadership tools.
fs.copyFileSync(path.join(root,'deployments/36c/page-access.mjs'),path.join(out,'page-access.mjs'));
fs.copyFileSync(path.join(root,'deployments/36c/page-access.js'),path.join(out,'public/page-access.js'));
fs.appendFileSync(path.join(out,'src/scoring-entry-v139.js'),'\nexport {listPolls,pollDetail};\n');
const archivePath=path.join(out,'public/app-v073.js');
const archive=fs.readFileSync(archivePath,'utf8')
  .replace(/let scheduled =[\s\S]*?(?=async function api)/,'')
  .replace('async function renderPollArchive() {', "export async function renderPollArchive() { selectedPollId='';")
  .replace('let pollsBusy = false;', 'let archiveVersion = 0;')
  .replace('if (!main || pollsBusy) return;', 'if (!main) return;')
  .replace('pollsBusy = true;', 'const version = ++archiveVersion;')
  .replaceAll("if (location.hash !== '#polls')", "if (version !== archiveVersion || location.hash !== '#polls' || !main.isConnected)")
  .replace(/\} finally \{\s*pollsBusy = false;\s*\}/, '}')
  .replace("'.polls-nav'", "'[data-route=polls]'")
  .replace('ADMIN ARCHIVE','Leadership')
  .replace(/.*pollsRendered.*\n/g,'');
if (!archive.includes('export async function renderPollArchive') || archive.includes('ensurePollsNav')) throw Error('Poll archive changed');
fs.writeFileSync(archivePath,archive);
const activityPath=path.join(out,'public/app-v078.js');
fs.writeFileSync(activityPath,fs.readFileSync(activityPath,'utf8')
  .replace("if (location.hash === '#activity' &&", "if (location.hash === '#activity' && document.querySelector('[data-route=admin]') &&"));
const backfillPath=path.join(out,'public/app-v074.js');
fs.writeFileSync(backfillPath,fs.readFileSync(backfillPath,'utf8').replace("if (location.hash === '#polls')", "if (location.hash === '#polls' && document.querySelector('[data-route=admin]'))"));

fs.copyFileSync(path.join(root, 'deployments/36c/catalog-power.js'), path.join(out, 'catalog-power.js'));
fs.copyFileSync(path.join(root,'deployments/36c/terminal-duel.js'),path.join(out,'terminal-duel.js'));
const ranksPath=path.join(out,'public/app-v062.js');
let ranks=fs.readFileSync(ranksPath,'utf8');
const rankPattern=/const allianceRank = metric === 'weekly'[\s\S]*?Number\(row.dayAlliancePositions\?\.\[dayIndex\] \|\| fallbackAllianceRank\);/;
if(!rankPattern.test(ranks))throw new Error('Duel rank renderer changed');
ranks=ranks.replace(rankPattern,'const allianceRank = fallbackAllianceRank;');
const syncInsert="if (!existing) host.insertAdjacentElement('afterbegin', panel);";
if (!ranks.includes(syncInsert)) throw Error('Duel sync label mount changed');
ranks=ranks.replace(syncInsert,"if (!existing) host.querySelector('.duel-actions')?.append(panel);")
  .replace("panel.className = 'method-box duel-live-context';","panel.className = 'duel-live-context';");
ranks=ranks.replace('{ allianceRank, overallRank }','{ allianceRank, overallRank, captured:Number(metric==="weekly"?row.weeklyAlliancePosition:row.dayAlliancePositions?.[dayIndex]) }')
  .replace('const allianceRank = String(rank.allianceRank);',`const allianceRank = String(rank.allianceRank);
    cell.dataset.captured = rank.captured>0 ? String(rank.captured) : '—';`)
  .replace('paintStableRanks(table, rankMap);',`paintStableRanks(table, rankMap);
    const heading=document.getElementById('duel-metric')?.closest('.toolbar');
    if(heading&&!heading.querySelector('[data-compare-ranks]')){
      const toggle=document.createElement('button');
      toggle.type='button';toggle.className='btn';toggle.dataset.compareRanks='';
      const shown=document.getElementById('duel-content').classList.contains('compare-ranks');
      toggle.textContent=shown?'Hide captured ranks':'Show captured ranks';
      toggle.setAttribute('aria-pressed',String(shown));
      toggle.onclick=()=>{
        const on=document.getElementById('duel-content').classList.toggle('compare-ranks');
        toggle.textContent=on?'Hide captured ranks':'Show captured ranks';
        toggle.setAttribute('aria-pressed',String(on));
      };
      heading.append(toggle);
    }`);
fs.writeFileSync(ranksPath,ranks);

const outcomesPath=path.join(out,'public/app-v075.js');
const outcomes=fs.readFileSync(outcomesPath,'utf8');
if(!outcomes.includes('if (day.opponentScore != null)'))throw Error('36C day totals changed');
fs.writeFileSync(outcomesPath,outcomes.replace('if (day.opponentScore != null) {',`
      card.querySelector('.day-spread')?.remove();
      const ours=day.officialAllianceScore,theirs=day.opponentScore;
      if(Number.isFinite(ours)&&Number.isFinite(theirs)){
        const gap=ours-theirs;
        const spread=document.createElement('small');
        spread.className='day-spread';
        spread.textContent=gap===0?'Tied':(gap>0?'Ahead by ':'Behind by ')+format(Math.abs(gap));
        card.append(spread);
      }
      if(day.playerScoresPartial || !day.outcomeKnown){
        const tag=document.createElement('span');
        tag.className='duel-result-badge save';
        tag.textContent=day.playerScoresPartial?'Partial':day.captured||ours!=null?'In progress':'Awaiting scores';
        badges.append(tag);
        if(!badges.isConnected)card.querySelector('.day-number')?.after(badges);
      }
      if (day.outcomeKnown && day.opponentScore != null) {`));
const buildId=process.env.GITHUB_SHA?.slice(0,12)||'local';
fs.copyFileSync(path.join(root,'deployments/36c/release.js'),path.join(out,'public/release.js'));
fs.writeFileSync(path.join(out,'public/tracker-release.json'),JSON.stringify({build:buildId}));
fs.writeFileSync(htmlPath,fs.readFileSync(htmlPath,'utf8').replace('<head>','<head>\n<meta name="tracker-build" content="'+buildId+'">'));
const appSource=fs.readFileSync(appPath,'utf8');
if(!appSource.includes('  state.route = route;'))throw Error('36C route guard missing');
fs.writeFileSync(appPath,"import {leavePage} from './release.js';\n"+appSource
  .replace("state.user && navigate(location.hash.slice(1) || initialRoute(), false)", "state.user && state.route !== initialRoute() && navigate(initialRoute(), false)")
  .replace('  state.route = route;', '  if(!leavePage(state.route,route,state.user))return;\n  state.route = route;')
  .replace('function pageError(err) {', `function pageError(err) {
    queueMicrotask(()=>{
      const error=document.querySelector('#main .card.empty');
      if (!error)return;
      const retry=document.createElement('button');
      retry.type='button';retry.className='btn';retry.textContent='Retry';
      retry.onclick=()=>navigate(state.route,false);
      error.append(retry);
    });`)
  .replace('Choose a day to rank the table by that day, or use Weekly total.', 'Ranks use recorded points. Compare captured alliance positions where available. Contribution is scored separately.')
  .replace('async function api(url, options = {}) {',`const inflight=new Map();
function api(url,options={}) {
  // Coalesce concurrent identical reads only within one signed-in navigation.
  if(Object.keys(options).length||!state.user||!/^\\/api\\/(duel|dashboard|power)(?:\\?|$)/.test(url))return apiFetch(url,options);
  const key=JSON.stringify([state.user.publicId,state.navigation,url]);
  if(!inflight.has(key))inflight.set(key,apiFetch(url,options).finally(()=>inflight.delete(key)));
  return inflight.get(key).then(data=>structuredClone(data));
}
async function apiFetch(url, options = {}) {`));

fs.writeFileSync(path.join(out, 'wrangler.jsonc'), JSON.stringify({
  name: local ? 'alliance-tracker-36c-local' : profile.workerName, main: './entry.js',
  compatibility_date: '2026-08-07', compatibility_flags: ['nodejs_compat'],
  keep_vars: true, workers_dev: !local,
  assets: { directory: './public', binding: 'ASSETS', not_found_handling: 'single-page-application', run_worker_first: true },
  d1_databases: [{ binding: 'DB', database_name: local ? 'alliance-tracker-36c-local' : profile.databaseName, database_id: databaseId, migrations_dir: './migrations' }],
  r2_buckets: [{binding:'PHOTOS',bucket_name:local?'tracker-36c-warehouse-local':'tracker-36c-warehouse-private'}],
  triggers: { crons: local?[]:['17 * * * *'] },
  vars: { APP_NAME: '36C Alliance Tracker', PRIMARY_ALLIANCE_ABBR: '36C', PROFILE_ID: profile.profileId, PRIMARY_STATE: '261', ...(local ? { LOCAL_36C_DEV: '1' } : {}) },
  observability: { enabled: !local }
}, null, 2));
console.log('Prepared isolated 36C artifact. Uploads and administrator bootstrap are disabled.');
