export async function sql(env, statement, args=[]) {
 const url = env.TURSO_DATABASE_URL;
 if (!url || !env.TURSO_AUTH_TOKEN) throw new Error('database_not_configured');
 const endpoint = url.replace(/^libsql:/,'https:').replace(/\/$/,'')+'/v2/pipeline';
 const value = x => x===null?{type:'null'}:typeof x==='number'?(Number.isInteger(x)?{type:'integer',value:String(x)}:{type:'float',value:x}):{type:'text',value:String(x)};
 const response = await fetch(endpoint,{method:'POST',headers:{authorization:'Bearer '+env.TURSO_AUTH_TOKEN,'content-type':'application/json'},body:JSON.stringify({requests:[{type:'execute',stmt:{sql:statement,args:args.map(value)}},{type:'close'}]})});
 if(!response.ok) throw new Error('database_unavailable');
 const data=await response.json(); const item=data.results?.[0]; if(item?.type!=='ok') throw new Error('database_query_failed');
 const result=item.response.result;
 return {affected:result.affected_row_count,rows:(result.rows||[]).map(row=>Object.fromEntries(result.cols.map((col,i)=>[col.name,row[i].type==='null'?null:row[i].type==='integer'||row[i].type==='float'?Number(row[i].value):row[i].value])))};
}
export async function hash(value){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),x=>x.toString(16).padStart(2,'0')).join('')}
export async function audit(env,event,detail){await sql(env,'INSERT INTO audit VALUES (?,?,?,?)',[crypto.randomUUID(),event,JSON.stringify(detail),Date.now()]);}
