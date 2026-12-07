import {DurableObject} from 'cloudflare:workers';
import {sql} from './db.js';
export class LiveHub extends DurableObject {
 constructor(ctx,env){super(ctx,env);this.ctx=ctx;this.env=env;ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping','pong'));}
 send(ws,data){try{if(ws.readyState===1)ws.send(JSON.stringify(data));}catch{}}
 sockets(role){return this.ctx.getWebSockets(role).filter(w=>w.readyState===1);}
 agents(){return this.sockets('agent');}
 agent(node){return this.agents().find(w=>w.deserializeAttachment()?.node===node);}
 broadcast(data){for(const w of this.sockets('dashboard'))this.send(w,data);}
 presence(){return {type:'presence',nodes:this.agents().map(w=>w.deserializeAttachment().node)};}
 async dispatch(node){const w=this.agent(node);if(!w)return;const x=await sql(this.env,"UPDATE jobs SET status='running',updated=? WHERE id=(SELECT id FROM jobs WHERE node_id=? AND status='queued' AND NOT EXISTS(SELECT 1 FROM jobs WHERE node_id=? AND status='running') ORDER BY created LIMIT 1) AND status='queued' RETURNING id,action,payload",[Date.now(),node,node]);if(x.rows.length){const j=x.rows[0];this.send(w,{type:'job',...j,payload:JSON.parse(j.payload)});}}
 async fetch(req){const p=new URL(req.url).pathname;if(p.startsWith('/kick/')&&req.method==='POST'){await this.dispatch(p.slice(6));return new Response('ok');}
 if(p!=='/socket'||req.headers.get('upgrade')!=='websocket')return new Response('not found',{status:404});
 const role=req.headers.get('x-role'),node=req.headers.get('x-node');if(!['agent','dashboard'].includes(role)||role==='agent'&&!node)return new Response('invalid',{status:400});
 if(role==='agent'){for(const old of this.agents())if(old.deserializeAttachment()?.node===node)old.close(4001,'replaced');}
 const [client,server]=Object.values(new WebSocketPair());this.ctx.acceptWebSocket(server,[role]);server.serializeAttachment({role,node,session:crypto.randomUUID()});
 if(role==='dashboard')this.send(server,this.presence());else{this.broadcast(this.presence());this.ctx.waitUntil(this.dispatch(node).catch(()=>{}));}
 return new Response(null,{status:101,webSocket:client,headers:role==='dashboard'?{'sec-websocket-protocol':'organic.v1'}:{}});
 }
 async webSocketMessage(ws,raw){if(typeof raw!=='string'||raw.length>65536)return;let m;try{m=JSON.parse(raw)}catch{return}const a=ws.deserializeAttachment();if(!a)return;
 if(a.role==='dashboard'&&m.type==='sample'){for(const w of this.agents())this.send(w,{type:'sample',viewer:a.session});return;}
 if(a.role!=='agent'||this.agent(a.node)!==ws)return;
 if(m.type==='metrics'){const viewer=this.sockets('dashboard').find(w=>w.deserializeAttachment()?.session===m.viewer);if(viewer)this.send(viewer,{type:'metrics',node:a.node,metrics:m.metrics});return;}
 if(m.type==='result'&&typeof m.id==='string'&&['succeeded','failed'].includes(m.status)){
 const x=await sql(this.env,"UPDATE jobs SET status=?,result=?,updated=? WHERE id=? AND node_id=? AND status='running'",[m.status,JSON.stringify(m.result??null),Date.now(),m.id,a.node]);
 if(!x.affected){const old=await sql(this.env,"SELECT id FROM jobs WHERE id=? AND node_id=? AND status IN ('succeeded','failed')",[m.id,a.node]);if(!old.rows.length)return;}
 this.send(ws,{type:'ack',id:m.id});this.broadcast({type:'job_result',id:m.id,node:a.node,status:m.status});await this.dispatch(a.node);
 }}
 webSocketClose(){this.broadcast(this.presence());}webSocketError(){this.broadcast(this.presence());}
}
