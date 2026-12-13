function string(value:unknown,max:number){
 return typeof value==='string'&&value.length<=max&&!/[\x00-\x1f\x7f]/.test(value)?value.trim():'';
}
function url(value:unknown){
 if(value===undefined||value===null||value==='')return null;
 const input=string(value,500);
 try{
  const result=new URL(input);
  if(result.protocol!=='https:'||!result.hostname||result.username||result.password||/\s|\\/.test(input))return undefined;
  return result.href;
 }catch{return undefined}
}
export function readStudioProfile(value:unknown,now=Date.now()){
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const row=value as Record<string,unknown>,city=string(row.city,80),verifiedOn=string(row.verifiedOn,10);
 const time=/^\d{4}-\d{2}-\d{2}$/.test(verifiedOn)?Date.parse(verifiedOn+'T00:00:00Z'):NaN;
 if(!city||!Number.isFinite(time)||time>now||new Date(time).toISOString().slice(0,10)!==verifiedOn||
  !Array.isArray(row.services)||!row.services.length||row.services.length>8)return null;
 const services=row.services.map(value=>string(value,64));
 if(!services.every(Boolean)||new Set(services.map(service=>service.toLocaleLowerCase('ru'))).size!==services.length)return null;
 const portfolioUrl=url(row.portfolioUrl),contactUrl=url(row.contactUrl);
 if(portfolioUrl===undefined||contactUrl===undefined||!contactUrl)return null;
 return {city,verifiedOn,services,portfolioUrl,contactUrl};
}
