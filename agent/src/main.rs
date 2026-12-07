use serde_json::{json,Value};
use std::{env,time::Duration};
use tokio::{process::Command,time::{sleep,timeout}};
fn name(s:&str)->bool{!s.is_empty()&&s.len()<=63&&s.as_bytes()[0].is_ascii_alphanumeric()&&s.bytes().all(|b|b.is_ascii_alphanumeric()||b"_.-".contains(&b))}
async fn docker(args:&[String])->Result<String,String>{
 let out=timeout(Duration::from_secs(300),Command::new("docker").args(args).output()).await.map_err(|_|"docker timeout".to_string())?.map_err(|e|e.to_string())?;
 let s=String::from_utf8_lossy(if out.status.success(){&out.stdout}else{&out.stderr});
 let result:String=s.chars().take(12000).collect();if out.status.success(){Ok(result)}else{Err(result)}
}
async fn run(action:&str,p:&Value)->Result<String,String>{
 if action=="inventory"{return docker(&["ps".into(),"-a".into(),"--format".into(),"{{json .}}".into()]).await;}
 let n=p["name"].as_str().unwrap_or("");if !name(n){return Err("invalid name".into());}
 match action{
 "deploy"=>{let image=p["image"].as_str().unwrap_or("");if image.is_empty()||!image.as_bytes()[0].is_ascii_alphanumeric()||!image.bytes().all(|b|b.is_ascii_alphanumeric()||b"_./:@-".contains(&b)){return Err("invalid image".into());}
 docker(&["pull".into(),image.into()]).await?;
 let mut args:Vec<String>=vec!["run".into(),"-d".into(),"--name".into(),n.into(),"--restart".into(),"unless-stopped".into(),"--cap-drop=ALL".into(),"--security-opt=no-new-privileges".into(),"--memory=256m".into(),"--pids-limit=128".into(),"--cpus=0.5".into(),"--label=organic.managed=true".into()];
 if let Some(port)=p["port"].as_u64(){if !(1024..=65535).contains(&port){return Err("invalid port".into());}args.extend(["-p".into(),format!("127.0.0.1:{port}:{port}")]);}
 args.push(image.into());docker(&args).await?;sleep(Duration::from_secs(3)).await;let running=docker(&["inspect".into(),"--format".into(),"{{.State.Running}}".into(),n.into()]).await?;if running.trim()!="true"{return Err("container not running".into());}Ok(running)}
 "start"|"stop"|"restart"|"remove"=>{let label=docker(&["inspect".into(),"--format".into(),"{{index .Config.Labels \"organic.managed\"}}".into(),n.into()]).await?;if label.trim()!="true"{return Err("not an Organic-managed container".into());}let cmd=if action=="remove"{"rm"}else{action};docker(&[cmd.into(),n.into()]).await}
 _=>Err("unsupported action".into())
 }
}
use futures_util::{SinkExt,StreamExt};
use tokio_tungstenite::{connect_async,tungstenite::{client::IntoClientRequest,Message}};
async fn metrics()->Value{
 let mem=std::fs::read_to_string("/proc/meminfo").unwrap_or_default();
 let load=std::fs::read_to_string("/proc/loadavg").unwrap_or_default();
 let cpu=std::fs::read_to_string("/proc/stat").unwrap_or_default();
 let net=std::fs::read_to_string("/proc/net/dev").unwrap_or_default();
 let disk=timeout(Duration::from_secs(3),Command::new("df").args(["-h","/"]).output()).await.ok().and_then(Result::ok).map(|x|String::from_utf8_lossy(&x.stdout).into_owned()).unwrap_or_default();
 let inventory=run("inventory",&json!({})).await.unwrap_or_else(|e|e);
 json!({"architecture":env::consts::ARCH,"memory":mem.lines().take(3).collect::<Vec<_>>(),"load":load.trim(),"cpu_counters":cpu.lines().next(),"network_counters":net,"disk":disk,"containers":inventory})
}
#[tokio::main] async fn main()->Result<(),Box<dyn std::error::Error>>{
 let url=env::var("ORGANIC_URL")?;if !url.starts_with("https://"){return Err("HTTPS required".into())}
 let node=env::var("ORGANIC_NODE_ID")?;let token=env::var("ORGANIC_NODE_TOKEN")?;
 let endpoint=format!("wss://{}/api/v1/agent/{}/live",url.trim_start_matches("https://").trim_end_matches('/'),node);
 let (tx,mut rx)=tokio::sync::mpsc::channel::<Value>(16);
 let mut pending:Option<Value>=None;let mut busy=false;let mut sampling=false;
 loop{
 let mut req=endpoint.as_str().into_client_request()?;req.headers_mut().insert("authorization",format!("Bearer {token}").parse()?);
 let Ok((mut ws,_))=connect_async(req).await else{sleep(Duration::from_secs(5)).await;continue};
 if let Some(p)=pending.as_ref(){if ws.send(Message::Text(p.to_string().into())).await.is_err(){continue}}
 let mut ping=tokio::time::interval(Duration::from_secs(45));ping.tick().await;
 loop{tokio::select!{
 _=ping.tick()=>{if ws.send(Message::Text("ping".into())).await.is_err(){break}},
 Some(out)=rx.recv()=>{if out["type"]=="result"{busy=false;pending=Some(out.clone())}else{sampling=false}if ws.send(Message::Text(out.to_string().into())).await.is_err(){break}},
 incoming=ws.next()=>{let Some(Ok(msg))=incoming else{break};match msg{
 Message::Text(t)=>{if t.as_str()=="pong"{continue}let Ok(m)=serde_json::from_str::<Value>(t.as_str())else{continue};match m["type"].as_str().unwrap_or(""){
 "sample" if !sampling=>{sampling=true;let tx=tx.clone();let viewer=m["viewer"].clone();tokio::spawn(async move{let _=tx.send(json!({"type":"metrics","viewer":viewer,"metrics":metrics().await})).await;});}
 "job" if !busy&&pending.is_none()=>{busy=true;let tx=tx.clone();tokio::spawn(async move{let result=run(m["action"].as_str().unwrap_or(""),&m["payload"]).await;let out=match result{Ok(s)=>json!({"type":"result","id":m["id"],"status":"succeeded","result":s}),Err(e)=>json!({"type":"result","id":m["id"],"status":"failed","result":e})};let _=tx.send(out).await;});}
 "ack"=>{if pending.as_ref().map(|p|&p["id"])==Some(&m["id"]){pending=None}}
 _=>{}
 }}
 Message::Close(_)=>break,Message::Ping(v)=>{if ws.send(Message::Pong(v)).await.is_err(){break}},_=>{}
 }}}
 }sleep(Duration::from_secs(5)).await;
 }
}
