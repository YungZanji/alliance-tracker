import fs from 'node:fs';
import path from 'node:path';

export function configureMemberAccess(root, out, { invitations, allowDemo }) {
  const appPath=path.join(out,'public/app.js');
  let app=fs.readFileSync(appPath,'utf8');
  const fields=/<div class="field" style="margin-top:22px">\s*<label for="uid">Player UID<\/label>[\s\S]*?<\/div>/;
  const inputRead=/  const uidInput =[^\n]*\n  const value =[^\n]*\n  const uid =[^\n]*\n  const ownerSignIn =[^\n]*/;
  const loginCall="    await api(ownerSignIn ? '/api/auth/owner-login' : '/api/auth/login', {";
  const body='body: JSON.stringify(ownerSignIn ? { password: value } : { uid })';
  if(!fields.test(app)||!inputRead.test(app)||!app.includes(loginCall)||!app.includes(body))throw new Error('The 36C sign-in form changed.');
  app="import { pinSignInFields, mountPinSignIn, signInFields, collectPersonalPin } from './member-pin-sign-in.js';\n"+app
   .replace('id="login-form"','id="login-form" data-local-member-sign-in')
   .replace('<h2>Sign in with your UID</h2>','<h2>Sign in to 36C</h2>')
   .replace('Open your profile in Last Z, copy your player UID, and paste it below. Your UID stays tied to your account even when your in-game name changes.','Enter your Last Z Player UID and PIN.')
   .replace(fields,()=> '${pinSignInFields}')
   .replace("  document.getElementById('login-form').addEventListener('submit', login);","  const form = document.getElementById('login-form');\n  mountPinSignIn(form, " + JSON.stringify(allowDemo) + ");\n  form.addEventListener('submit', login);")
   .replace(inputRead,'  const { uid, pin } = signInFields(event.currentTarget);')
   .replace(loginCall,"    const auth = await api('/api/auth/login', {")
   .replace(body,'body: JSON.stringify({ uid, pin })')
   .replace('    let verified;',"    if (auth.setupRequired && !await collectPersonalPin(document.getElementById('login-form'), auth, renderLogin)) return;\n\n    let verified;")
   .replace("    if (ownerSignIn && uidInput) uidInput.value = '';\n",'')
   .replace("error.textContent = ownerSignIn ? 'Sign-in failed. Check your entry and try again.' : err.message;", 'error.textContent = err.message;');
  fs.copyFileSync(path.join(root,'deployments/36c/member-pin-sign-in.js'),path.join(out,'public/member-pin-sign-in.js'));
  for(const [file,condition] of [
   ['app-v061.js','if (form && uid) {'],
   ['login-autofill-v124.js',"if (!form || !input || input.dataset.passwordManagerV124 === '1') return;"]
  ]){
   const filePath=path.join(out,'public',file);
   const script=fs.readFileSync(filePath,'utf8');
   if(!script.includes(condition))throw new Error(`The legacy login enhancement changed in ${file}.`);
   const guard=file==='app-v061.js' ? "if (form && uid && !form.hasAttribute('data-local-member-sign-in')) {"
     : "if (!form || !input || form.hasAttribute('data-local-member-sign-in') || input.dataset.passwordManagerV124 === '1') return;";
   fs.writeFileSync(filePath,script.replace(condition,guard));
  }
  const adminMount="void mountPowerAdmin(document.getElementById('main'));";
  if(!app.includes(adminMount))throw new Error('The 36C Admin panel changed.');
  let adminMounts=adminMount;
  if(invitations){
   app="import { mountMemberPinAdmin } from './member-pin-admin.js';\n"+app;
   adminMounts+="\n    void mountMemberPinAdmin(document.getElementById('main'));";
   fs.copyFileSync(path.join(root,'deployments/36c/member-pin-admin.js'),path.join(out,'public/member-pin-admin.js'));
  }
  app="import { mountOwnerTools, mountMemberViewBanner, clearMemberView } from './owner-tools.js';\nimport { mountAdminSections } from './admin-sections.js';\n"+app
   .replace(adminMount,`${adminMounts}\n    void mountOwnerTools(document.getElementById('main'), state.user);\n    mountAdminSections(document.getElementById('main'));`)
   .replace('  refreshThemeIcon();', '  refreshThemeIcon();\n  mountMemberViewBanner(state.user);')
   .replace('async function logout() {', 'async function logout() {\n  clearMemberView();')
   .replace("${metric('Players', fmt(s.players), 'UID-enabled roster accounts')}",
     "${metric('Current 36C members', fmt(s.currentMembers), s.rosterCapturedAt ? 'Roster scanned ' + when(s.rosterCapturedAt) : 'Approved roster · awaiting a live roster sync')}\n        ${metric('Active member accounts', fmt(s.activeMemberAccounts), 'Current members with sign-in access')}")
   .replaceAll('<strong>${esc(row.name)}</strong><small>${esc(row.allianceAbbr)} · S${fmt(row.serverId)}</small>',
     '<strong>${esc(row.name)}</strong>${row.away ? \' <span class="badge badge-amber">Away</span>\' : \'\'}<small>${esc(row.allianceAbbr)} · S${fmt(row.serverId)}</small>')
   .replace('System health, login history and participation configuration. Player UIDs are never displayed in this panel.',
     'Manage 36C access, roster, scoring, and history.');
  fs.writeFileSync(appPath,app);

  for(const file of ['admin-sections.js','admin-sections.css','owner-tools.js']){
   fs.copyFileSync(path.join(root,'deployments/36c',file),path.join(out,'public',file));
  }
  const securityPath=path.join(out,'public/admin-security-v123.js');
  const security=fs.readFileSync(securityPath,'utf8');
  const unlockCall='    mountAdminUnlockEntry(user);\n';
  const passwordCall='      mountPasswordPanel();\n';
  if(!security.includes(unlockCall)||!security.includes(passwordCall))throw new Error('The 36C security controls changed.');
  fs.writeFileSync(securityPath,security.replace(unlockCall,'').replace(passwordCall,''));
  const activityPath=path.join(out,'public/app-v078.js');
  const activity=fs.readFileSync(activityPath,'utf8');
  const activityAnchor="const head = main.querySelector('.page-head');\n  if (head && !head.querySelector('.admin-activity-open'))";
  if(!activity.includes(activityAnchor))throw new Error('The 36C Admin activity control changed.');
  fs.writeFileSync(activityPath,activity.replace(activityAnchor,
   "const head = main.querySelector('#local-admin-panel-security') || main.querySelector('.page-head');\n  if (head && !main.querySelector('.admin-activity-open'))"));

  const legacyScoringCalls = {
    'app-v065.js': ['enhanceDuelBye(), ', 'enhanceScoringAdmin(), '],
    'app-v067.js': ['enhanceAdminOverview(),'],
    'app-v069.js': ['enhanceAdminSummaryColumn(),', 'enhanceByeWeightDefaults(),', 'enhanceWeekPolicyControls(),'],
    'app-v071.js': ['await enhanceScoringAdmin();'],
    'app-v072.js': ['enhanceDuelAdmin(),'],
    'app-v075.js': ['enhanceSecuredAdmin();'],
    'app-v076.js': ['enhanceContributionAdmin(),'],
    'app-v086.js': ['enhanceGloryContributionAdmin(),']
  };
  for (const [file, calls] of Object.entries(legacyScoringCalls)) {
    const scriptPath = path.join(out, 'public', file);
    let script = fs.readFileSync(scriptPath, 'utf8');
    for (const call of calls) {
      if (!script.includes(call)) throw new Error('36C legacy scoring mount changed: ' + call);
      script = script.replace(call, '');
    }
    if (file === 'app-v075.js') {
      const outcomeBadge = '      if (badges.children.length)';
      if (!script.includes(outcomeBadge)) throw new Error('Duel outcome badge mount changed.');
      script = script.replace(outcomeBadge, `      const rule = data.dayTargets?.find(target => target.day === day.dayIndex);
      if (rule?.label && rule.mode !== 'free') {
        const badge = document.createElement('span');
        badge.className = 'duel-result-badge save';
        badge.textContent = rule.label;
        if (['save','range'].includes(rule.mode)) badge.title = '×3 '+(rule.mode==='range'||!rule.tolerance?'above ':'at ')+format(rule.maximum+rule.tolerance);
        badges.append(badge);
      }
${outcomeBadge}`);

      script = script.replace(/^.*if \(day\.afterWeekSecured\).*\n/m, '')
        .replace('. Later days count at ${Math.round(Number(outcome.securedWeekWeight || 0.35) * 100)}% for Contribution scoring.', '.');
    }
    fs.writeFileSync(scriptPath, script);
  }

  const indexPath=path.join(out,'public/index.html');
  let index=fs.readFileSync(indexPath,'utf8').replace('</head>','  <link rel="stylesheet" href="/admin-sections.css">\n</head>');
  fs.writeFileSync(indexPath,index);
}
