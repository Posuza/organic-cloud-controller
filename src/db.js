export async function sql(env,statement,args=[]){if(!env.DB)throw new Error('database_not_configured');const x=await env.DB.prepare(statement).bind(...args).all();return {affected:x.meta.changes||0,rows:x.results||[]};}
export async function hash(value){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),x=>x.toString(16).padStart(2,'0')).join('')}
export async function audit(env,event,detail){await sql(env,'INSERT INTO audit VALUES (?,?,?,?)',[crypto.randomUUID(),event,JSON.stringify(detail),Date.now()]);}
