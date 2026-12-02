import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, createHmac } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { prepareSnapshot } from './local-snapshot.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const flags=new Set(process.argv.slice(2));
if ([...flags].some(f=>!['--setup-only','--live-read','--snapshot'].includes(f))) throw new Error('Supported flags: --setup-only, --live-read, --snapshot');
const local=path.join(root,'.36c-local');
const out=path.join(root,'.build-36c-local');
const config=path.join(out,'wrangler.jsonc');
const state=path.join(local,'state');
const wrangler=path.join(root,'node_modules','wrangler','bin','wrangler.js');
if(!fs.existsSync(wrangler))throw new Error('Run npm install in cloudflare first.');
const liveRead=flags.has('--live-read');
const snapshotMode=flags.has('--snapshot');
if(liveRead&&snapshotMode)throw new Error('Choose either --live-read or --snapshot.');
const snapshot=snapshotMode?prepareSnapshot(local):null;
const tokenPath=path.join(local,'live-read-token.txt');
let liveToken;
if(liveRead){
 if(!fs.existsSync(tokenPath))throw new Error('Save a Cloudflare Account → D1 → Read API token in cloudflare/.36c-local/live-read-token.txt.');
 liveToken=fs.readFileSync(tokenPath,'utf8').trim();
 if(!/^[a-zA-Z0-9_-]+$/.test(liveToken))throw new Error('The live-read token file must contain only the Cloudflare API token.');
}
const env={...process.env,WRANGLER_SEND_METRICS:'false'};
function node(...args){
 const result=spawnSync(process.execPath,args,{cwd:root,env,stdio:'inherit'});
 if(result.error)throw result.error;
 if(result.status!==0)process.exit(result.status??1);
}
node('scripts/build-36c.mjs','00000000-0000-4000-8000-000000000036','--local-dev', ...(snapshotMode ? ['--snapshot'] : []));
fs.mkdirSync(local,{recursive:true});
const secretPath=path.join(local,'credentials.json');
if(!fs.existsSync(secretPath)){
 const random=()=>randomBytes(24).toString('hex');
 fs.writeFileSync(secretPath,JSON.stringify({pepper:random(),password:'local-'+random(),uploadToken:random(),salt:randomBytes(24).toString('base64')},null,2),{mode:0o600,flag:'wx'});
}
const {pepper,password,uploadToken,salt}=JSON.parse(fs.readFileSync(secretPath,'utf8'));
if(![pepper,password,uploadToken,salt].every(v=>typeof v==='string'&&/^[a-zA-Z0-9+/=-]+$/.test(v)))throw new Error('Invalid local credentials file.');
let vars=`ADMIN_PASSWORD_PEPPER=${pepper}\nUPLOAD_TOKEN_36C=${uploadToken}\n`;
for(const file of ['local-live-preview.mjs']){
 fs.copyFileSync(path.join(root,'scripts',file),path.join(out,file));
}
const generated=JSON.parse(fs.readFileSync(config,'utf8'));
generated.main='./local-live-preview.mjs';
if(snapshot)generated.d1_databases.push({binding:'SNAPSHOT_DB',database_name:'alliance-tracker-36c-snapshot',database_id:snapshot.databaseId,migrations_dir:'./migrations'});
fs.writeFileSync(config,JSON.stringify(generated,null,2));

const indexPath=path.join(out,'public/index.html');
let index=fs.readFileSync(indexPath,'utf8');
if(liveRead||snapshot){
 const source=snapshot?`36C snapshot pulled <time datetime="${snapshot.capturedAt}">${snapshot.capturedAt.slice(0,16).replace('T',' ')} UTC</time>`:'Live read-only preview';
 const banner=`<p role="status" style="margin:0;padding:8px 16px;text-align:center;background:#372a12;color:#fff3cc">${source} · Power, roster and Duel data come from 36C. Test saves appear in demo mode.</p>`;
 index=index.replace('<body>',`<body>\n${banner}`);
 if(liveRead)vars+=`LIVE_D1_READ_TOKEN=${liveToken}\n`;
}
fs.writeFileSync(indexPath,index);
fs.writeFileSync(path.join(out,'.dev.vars'),vars,{mode:0o600});
const db=['--local','--persist-to',state,'--config',config];
if(snapshot){
 node(wrangler,'d1','migrations','apply','alliance-tracker-36c-snapshot',...db);
 node(wrangler,'d1','execute','alliance-tracker-36c-snapshot',...db,'--file',snapshot.seed);
}
node(wrangler,'d1','migrations','apply','alliance-tracker-36c-local',...db);
const hash='hmac256:'+createHmac('sha256',pepper).update(salt+'|'+password).digest('base64');
const seed=path.join(local,'demo.sql');
const expiredPinAttempts=Date.now()-15*60*1000;
const eligible=snapshot?.eligibleUids.map(uid=>`'${uid}'`).join(',')||"''";
const revokeMissing=snapshot?`
DELETE FROM auth_sessions WHERE uid IN (SELECT uid FROM local_member_pins WHERE uid NOT IN (${eligible}));
UPDATE players SET login_enabled=0 WHERE uid IN (SELECT uid FROM local_member_pins WHERE uid NOT IN (${eligible}));
UPDATE local_member_pins SET pin_key=NULL,salt=NULL,digest=NULL,version='removed-from-roster'
  WHERE digest IS NOT NULL AND uid NOT IN (${eligible});
UPDATE local_member_invites SET pin_key=NULL,expires_at=0,claim_hash=NULL,claim_expires_at=NULL
  WHERE pin_key IS NOT NULL AND uid NOT IN (${eligible});
`:'';
fs.writeFileSync(seed,`
INSERT OR IGNORE INTO players(uid,public_id,current_name,alliance_id,alliance_abbr,alliance_name,server_id,first_seen_at,last_seen_at,login_enabled,is_admin)
VALUES('3600000000000001','local-demo-player','Local Demo Player','0beb659cf5274a96952d91401ae41698','36C','36C',261,'2026-11-22T00:00:00Z','2026-11-29T00:00:00Z',1,1);
INSERT OR IGNORE INTO admin_credentials(uid,password_salt,password_hash,iterations,created_at,updated_at)
VALUES('3600000000000001','${salt}','${hash}',1,'2026-11-29T00:00:00Z','2026-11-29T00:00:00Z');
INSERT OR IGNORE INTO power_roster(uid,name,status) VALUES('3600000000000001','Local Demo Player','member');
INSERT OR IGNORE INTO power_scans(captured_at,rows_json) VALUES
('2026-11-22T20:00:00.000Z','[{"uid":"3600000000000001","power":145000000,"metrics":{"migratePower":145000000,"armyKill":9800000}}]'),
('2026-11-29T20:00:00.000Z','[{"uid":"3600000000000001","power":150000000,"metrics":{"migratePower":150000000,"armyKill":10000000}}]');
DELETE FROM local_member_pin_attempts WHERE window_start<=${expiredPinAttempts};
${revokeMissing}
`,{mode:0o600});
node(wrangler,'d1','execute','alliance-tracker-36c-local',...db,'--file',seed);
console.log('\nLocal 36C: http://localhost:8787\nDemo UID: 3600000000000001\nLocal admin password and upload token: cloudflare/.36c-local/credentials.json\n');
if(liveRead)console.log('Live preview is enabled for Power Rankings, Power roster, and Duel history. Writes use local D1.');
if(snapshot)console.log(`36C snapshot pulled ${snapshot.capturedAt}. Writes use the demo database.`);
if(!flags.has('--setup-only'))node(wrangler,'dev','--local','--ip','127.0.0.1','--port','8787','--persist-to',state,'--config',config);
