import { dashboard } from './dashboard.js';
const headers = {'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'};
export default {
 async fetch(request) {
  const path = new URL(request.url).pathname;
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed',{status:405,headers:{...headers,allow:'GET, HEAD'}});
  if (path === '/health' || path === '/api/v1/health') return Response.json({status:'ok',service:'organic-cloud-controller',version:'0.1.0'},{headers});
  if (path === '/api/v1/servers') return Response.json({servers:[],configured:false},{headers});
  if (path === '/') return new Response(request.method === 'HEAD' ? null : dashboard,{headers:{...headers,'content-type':'text/html; charset=utf-8','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"}});
  return Response.json({error:'not_found'},{status:404,headers});
 }
};
