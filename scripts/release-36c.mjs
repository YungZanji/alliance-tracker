// Preview by default. --deploy pushes only the reviewed commit, never the working tree.
// Existing GitHub Actions owns the build, 36C migrations, secrets and Worker upload.
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const repository = 'YungZanji/alliance-tracker';
const site = 'https://36c.state261.app';
const branch = 'refs/heads/main';
const git = (...args) => execFileSync('git', args, { cwd:root, encoding:'utf8',
  env:{...process.env, GIT_TERMINAL_PROMPT:'0'} }).trim();

async function get(path) {
  const response = await fetch(path, {cache:'no-store', signal:AbortSignal.timeout(12000),
    headers:{'User-Agent':'36C-release-check'}});
  if (!response.ok) throw Error('HTTP '+response.status+' for '+path);
  return response.json();
}

async function production() {
  const health = await get(site+'/api/health');
  if (!health.ok || health.profileId!=='36c-261' || typeof health.uploadsEnabled!=='boolean')
    throw Error('Production identity check failed. Expected 36C in state 261.');
  return (await get(site+'/tracker-release.json')).build;
}

async function verify(sha) {
  const url='https://api.github.com/repos/'+repository+'/actions/runs?head_sha='+sha;
  let status='';
  for (let attempt=0;attempt<60;attempt++) {
    let data,build;
    try {
      [data,build]=await Promise.all([get(url),production()]);
    } catch(error) {
      if (attempt>=5) throw error;
      await delay(10000);
      continue;
    }
    const runs=['ci.yml','deploy-36c.yml'].map(name=>data.workflow_runs.find(run=>
      run.head_sha===sha && run.head_branch==='main' && run.event==='push' &&
      run.path==='.github/workflows/'+name));
    const failed=runs.find(run=>run?.status==='completed' && run.conclusion!=='success');
    if (failed) throw Error(failed.name+' '+failed.conclusion+' - '+failed.html_url);
    const state=runs.map(run=>run?.conclusion || run?.status || 'pending').join(' / ')+' / served '+build;
    if (state!==status) console.log('CI / 36C: '+(status=state));
    if (runs.every(run=>run?.conclusion==='success') && build===sha.slice(0,12)) {
      console.log('Verified '+site+' at '+build);
      return;
    }
    await delay(10000);
  }
  throw Error('Timed out. Repeat --verify to check the same revision without pushing.');
}

async function release() {
  const mode=process.argv[2] || '--preview';
  if (process.argv.length>3 || !['--preview','--verify','--deploy'].includes(mode))
    throw Error('Usage: node scripts/release-36c.mjs [--preview|--verify|--deploy]');
  const sha=git('rev-parse','HEAD');
  // CI deploys the exact commit, even when other local edits exist.
  // Show excluded work so a preview cannot be confused with local source.
  const pending=git('status','--porcelain','--','cloudflare/deployments/36c','cloudflare/scripts/build-36c.mjs');
  if (pending) console.log('Excluding '+pending.split('\n').length+' uncommitted 36C path(s).');
  if (mode==='--verify') return verify(sha);
  const origin=git('remote','get-url','--push','--all','origin');
  if (!['https://github.com/'+repository+'.git','https://github.com/'+repository,
        'git@github.com:'+repository+'.git'].includes(origin)) throw Error('Unexpected 36C Git remote.');
  const remote=git('ls-remote','--exit-code','origin',branch).split(/\s/)[0];
  const live=await production();
  if (remote===sha) {
    if (mode==='--deploy') return verify(sha);
    console.log('Preview: HEAD is already on main. Served build '+live+'. No push needed.');
    return;
  }
  if (git('rev-parse','HEAD^')!==remote || git('rev-list','--parents','-1',sha).split(' ').length!==2)
    throw Error('Prepare one reviewed commit directly on top of origin/main.');
  if (live!==remote.slice(0,12)) throw Error('The previous main release is not live yet.');
  const files=git('diff','--name-only',remote,sha).split('\n');
  const trigger=path=>path.startsWith('cloudflare/deployments/36c/') || path==='cloudflare/scripts/build-36c.mjs';
  if (!files.some(trigger) || !files.every(file=>trigger(file) ||
       ['cloudflare/scripts/verify-36c-duel-calculator.mjs','scripts/release-36c.mjs'].includes(file)))
    throw Error('Expected only 36C source, its calculator checks and the release helper.');
  git('diff','--check',remote,sha);
  console.log('36C '+sha.slice(0,12)+' to main: '+files.join(', '));
  if (mode==='--preview') return console.log('Preview only. Re-run with --deploy after approval.');
  // Normal fast-forward push. A concurrent change on main fails safely.
  git('push','origin',sha+':'+branch);
  console.log('Pushed '+sha.slice(0,12)+'. To resume monitoring use --verify.');
  await verify(sha);
}

release().catch(error=>{
  console.error(error.message);
  process.exitCode=1;
});
