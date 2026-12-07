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
async fn post(client:&reqwest::Client,base:&str,token:&str,route:&str,data:Value)->Result<Value,reqwest::Error>{client.post(format!("{base}/{route}")).bearer_auth(token).json(&data).send().await?.error_for_status()?.json().await}
#[tokio::main] async fn main()->Result<(),Box<dyn std::error::Error>>{
 let url=env::var("ORGANIC_URL")?;if !url.starts_with("https://"){return Err("HTTPS required".into());}
 let node=env::var("ORGANIC_NODE_ID")?;let token=env::var("ORGANIC_NODE_TOKEN")?;
 let base=format!("{}/api/v1/agent/{}",url.trim_end_matches('/'),node);
 let client=reqwest::Client::builder().timeout(Duration::from_secs(20)).build()?;
 let mut pending:Option<Value>=None;
 loop{
 if let Some(result)=pending.as_ref(){match post(&client,&base,&token,"result",result.clone()).await{Ok(_)=>pending=None,Err(e)=>eprintln!("result retry: {e}")}}
 if pending.is_none(){
 let inventory=run("inventory",&json!({})).await.unwrap_or_else(|e|e);
 let mem=std::fs::read_to_string("/proc/meminfo").unwrap_or_default();let load=std::fs::read_to_string("/proc/loadavg").unwrap_or_default();
 let _=post(&client,&base,&token,"heartbeat",json!({"architecture":env::consts::ARCH,"memory":mem.lines().take(3).collect::<Vec<_>>(),"load":load.trim(),"containers":inventory})).await;
 match post(&client,&base,&token,"claim",json!({})).await{Ok(v)=>{let j=&v["job"];if let Some(id)=j["id"].as_str(){let result=run(j["action"].as_str().unwrap_or(""),&j["payload"]).await;pending=Some(match result{Ok(s)=>json!({"id":id,"status":"succeeded","result":s}),Err(e)=>json!({"id":id,"status":"failed","result":e})});}},Err(e)=>eprintln!("claim: {e}")}
 }sleep(Duration::from_secs(30)).await;
 }
}
