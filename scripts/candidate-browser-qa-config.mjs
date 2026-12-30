// Candidate UI tests must intercept the self-hosted API.
// Every other remote request remains blocked by the browser test router.
export function isCandidateApiRequest(value){
 try{
  const url=value instanceof URL?value:new URL(value);
  return url.protocol==='https:'&&['api.usd-russia.ru'].includes(url.hostname);
 }catch{return false}
}

export function getCandidateQaOptions(env=process.env){
 const raw=env.USD_CANDIDATE_QA_WIDTHS;
 const widths=raw===undefined?[1440,1024,390,320]:raw.split(',').map(value=>Number(value.trim()));
 if(widths.length<1||widths.length>8||new Set(widths).size!==widths.length||widths.some(width=>!Number.isInteger(width)||width<320||width>3840))throw new Error('Invalid candidate viewport matrix');
 return {widths,axe:env.USD_CANDIDATE_QA_AXE==='1'};
}

// A fee quote is a read expressed as POST. This synthetic owner/stage/car/class
// fixture is intentionally not a general registration or API mutation bypass.
export function isCandidateParticipantFeeQuote({method,url,frameUrl,base,role,body}){
 if(role!=='PARTICIPANT'||method!=='POST'||!body||typeof body!=='object'||Array.isArray(body))return false;
 try{
  const target=new URL(url),frame=new URL(frameUrl),local=new URL(base);
  if(target.origin!=='https://api.usd-russia.ru'||target.username||target.password||target.pathname!=='/registrations/me/fee-quote'||target.search||target.hash
     ||frame.origin!==local.origin||frame.pathname!=='/participant/register'||frame.hash
     ||!['?stageId=stage1','?stageId=stage1&resumeCar=car1'].includes(frame.search))return false;
 }catch{return false}
 return Object.keys(body).length===3&&body.stageId==='stage1'&&body.carId==='car1'&&Array.isArray(body.classIds)&&body.classIds.length===1&&body.classIds[0]==='class1';
}
