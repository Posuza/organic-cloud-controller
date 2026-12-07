import {sql,hash,audit} from './db.js';
import {dashboard} from './dashboard.js';
const headers={'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'};
const json=(value,status=200)=>Response.json(value,{status,headers});
const fail=(message,status=400)=>json({error:message},status);
const token=req=>req.headers.get('authorization')?.replace(/^Bearer /,'')||'';
const id=()=>crypto.randomUUID();
const now=()=>Date.now();
const validName=x=>typeof x==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/.test(x);
const actions=new Set(['inventory','deploy','start','stop','restart','remove']);
function validPayload(action,p){
 if(!p||typeof p!=='object'||Array.isArray(p))return false;
 if(action==='inventory')return true;
 if(!validName(p.name))return false;
 if(action==='deploy')return typeof p.image==='string'&&p.image.length<256&&/^[a-zA-Z0-9][a-zA-Z0-9_./:@-]+$/.test(p.image)&&(!p.port||Number.isInteger(p.port)&&p.port>1023&&p.port<=65535);
 return true;
}
async function enqueue(env,node,action,payload){
 const exists=await sql(env,'SELECT id FROM nodes WHERE id=?',[node]);if(!exists.rows.length)throw new Error('node_not_found');
 const job=id();await sql(env,'INSERT INTO jobs VALUES (?,?,?,?,?,?,?,?)',[job,node,action,JSON.stringify(payload),'queued',null,now(),now()]);return job;
}
async function admin(req,env){return !!env.ADMIN_TOKEN&&token(req).length>0&&await hash(token(req))===await hash(env.ADMIN_TOKEN);}
async function agent(req,env,node){if(!token(req))return false;const x=await sql(env,'SELECT token_hash FROM nodes WHERE id=?',[node]);return x.rows.length===1&&x.rows[0].token_hash===await hash(token(req));}
async function body(req){const s=await req.text();if(s.length>65536)throw new Error('payload_too_large');return JSON.parse(s||'{}');}
export default {async fetch(req,env){
 const p=new URL(req.url).pathname,m=req.method;
 if(m==='GET'&&p==='/')return new Response(dashboard,{headers:{...headers,'content-type':'text/html; charset=utf-8','content-security-policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"}});
 if(m==='GET'&&(p==='/health'||p==='/api/v1/health'))return json({status:'ok',service:'organic-cloud-controller',version:'0.2.0',configured:!!(env.ADMIN_TOKEN&&env.TURSO_DATABASE_URL&&env.TURSO_AUTH_TOKEN)});
 try{
 const a=p.match(/^\/api\/v1\/agent\/([^/]+)\/(heartbeat|claim|result)$/);
 if(a){
  if(m!=='POST')return fail('method_not_allowed',405);
  if(!await agent(req,env,a[1]))return fail('unauthorized',401);
  const b=await body(req), node=a[1];
  if(a[2]==='heartbeat'){await sql(env,'UPDATE nodes SET metrics=?,seen=? WHERE id=?',[JSON.stringify(b),now(),node]);return json({ok:true});}
  if(a[2]==='claim'){
   const j=await sql(env,"UPDATE jobs SET status='running',updated=? WHERE id=(SELECT id FROM jobs WHERE node_id=? AND status='queued' ORDER BY created LIMIT 1) AND status='queued' RETURNING id,action,payload",[now(),node]);
   return json({job:j.rows.length?{...j.rows[0],payload:JSON.parse(j.rows[0].payload)}:null});
  }
  if(typeof b.id!=='string'||!['succeeded','failed'].includes(b.status))return fail('invalid_result');
  const result=await sql(env,"UPDATE jobs SET status=?,result=?,updated=? WHERE id=? AND node_id=? AND status='running'",[b.status,JSON.stringify(b.result??null),now(),b.id,node]);return json({ok:result.affected===1});
 }
 if(!p.startsWith('/api/v1/'))return fail('not_found',404);
 if(!await admin(req,env))return fail('unauthorized',401);
 if(p==='/api/v1/servers'&&m==='GET'){
 const x=await sql(env,'SELECT id,name,metrics,seen FROM nodes ORDER BY name');return json({servers:x.rows.map(n=>({...n,metrics:JSON.parse(n.metrics),online:now()-n.seen<180000}))});}
 if(p==='/api/v1/servers'&&m==='POST'){
 const b=await body(req);if(!validName(b.name))return fail('invalid_name');
 const node=id(),secret=id()+id();await sql(env,'INSERT INTO nodes(id,name,token_hash) VALUES(?,?,?)',[node,b.name,await hash(secret)]);await audit(env,'node.enrolled',{node});return json({id:node,token:secret},201);}
 if(p==='/api/v1/jobs'&&m==='GET'){const x=await sql(env,'SELECT * FROM jobs ORDER BY created DESC LIMIT 100');return json({jobs:x.rows});}
 if(p==='/api/v1/jobs'&&m==='POST'){
 const b=await body(req);if(!actions.has(b.action)||!validPayload(b.action,b.payload))return fail('invalid_job');
 const job=await enqueue(env,b.node,b.action,b.payload);await audit(env,'job.queued',{job,node:b.node,action:b.action});return json({id:job},201);}
 if(p==='/api/v1/providers'&&m==='GET'){return json({providers:(await sql(env,'SELECT * FROM providers ORDER BY name')).rows});}
 if(p==='/api/v1/providers'&&m==='POST'){
 const b=await body(req);if(!validName(b.name)||!validName(b.kind)||typeof b.account_ref!=='string'||!Number.isFinite(b.monthly_limit)||b.monthly_limit<0)return fail('invalid_provider');
 const provider=id();await sql(env,'INSERT INTO providers VALUES(?,?,?,?,?,?)',[provider,b.name,b.kind,b.account_ref.slice(0,200),b.monthly_limit,0]);return json({id:provider},201);}
 if(p==='/api/v1/migrations'&&m==='GET')return json({migrations:(await sql(env,'SELECT * FROM migrations ORDER BY created DESC LIMIT 100')).rows});
 if(p==='/api/v1/migrations'&&m==='POST'){
 const b=await body(req);if(b.source===b.destination||!validName(b.source_container)||!validPayload('deploy',b.payload))return fail('invalid_migration');
 const source=await sql(env,'SELECT id FROM nodes WHERE id=?',[b.source]);if(!source.rows.length)return fail('source_not_found',404);
 const migration=id(),job=await enqueue(env,b.destination,'deploy',b.payload);await sql(env,'INSERT INTO migrations VALUES(?,?,?,?,?,?,?,?)',[migration,b.source,b.destination,b.source_container,job,null,'deploying',now()]);return json({id:migration,deploy_job:job},201);}
 const finish=p.match(/^\/api\/v1\/migrations\/([^/]+)\/finish$/);
 if(finish&&m==='POST'){
 const b=await body(req);if(b.traffic_verified!==true)return fail('confirm_traffic_switch_first');
 const x=await sql(env,"SELECT m.*,j.status AS deploy_status FROM migrations m JOIN jobs j ON j.id=m.deploy_job WHERE m.id=?",[finish[1]]);
 const mig=x.rows[0];if(!mig||mig.status!=='deploying'||mig.deploy_status!=='succeeded')return fail('destination_not_ready',409);
 const lock=await sql(env,"UPDATE migrations SET status='finalizing' WHERE id=? AND status='deploying'",[mig.id]);if(lock.affected!==1)return fail('already_finalizing',409);
 const job=await enqueue(env,mig.source,'stop',{name:mig.source_container});await sql(env,"UPDATE migrations SET status='stop_queued',stop_job=? WHERE id=?",[job,mig.id]);return json({stop_job:job});}
 if(p==='/api/v1/audit'&&m==='GET')return json({events:(await sql(env,'SELECT * FROM audit ORDER BY created DESC LIMIT 100')).rows});
 return fail('not_found',404);
 }catch(e){const known=['database_not_configured','node_not_found','payload_too_large'];return fail(known.includes(e.message)?e.message:'request_failed',known.includes(e.message)?400:503);}
}};
