export const origin='https://usd-staging.invalid';
export const inspectionStage='3a3fdd51-9cb8-4dcb-ae07-71afd3bdc646';
export const inspectionClass='fd906bcf-83de-4355-928e-ba9d8382a435';

export const replacementClass='fd906bcf-83de-4355-928e-ba9d8382a436';

// This relay is local to one Playwright context, not a gateway route.
export function inspectionBrowserRoute(method,url,id,body,scoreClassId){
 if(url.origin!==origin||!url.pathname.startsWith('/__staging_api/')||!/^[a-zA-Z0-9_-]+$/.test(id))return null;
 const path=url.pathname.slice('/__staging_api'.length);
 if(method==='GET'&&!url.search&&['/stages','/stages/'+inspectionStage+'/classes','/auth/me','/inspections/registration/'+id].includes(path))return path;
 const scope='?stageId='+inspectionStage+'&status=ACTIVE';
 if(method==='GET'&&path==='/registrations'&&url.search===scope)return path+scope;
 if(method==='POST'&&path==='/inspections'&&!url.search&&body&&Object.keys(body).length===2
    &&body.registrationId===id&&body.status==='PASSED')return path;
 if(method==='PATCH'&&path==='/inspections/registration/'+id+'/classes'&&!url.search&&body&&Object.keys(body).length===1
    &&Array.isArray(body.classIds)&&body.classIds.length===1&&body.classIds[0]===replacementClass)return path;
 if(scoreClassId&&/^[a-zA-Z0-9_-]+$/.test(scoreClassId)&&!url.search){
  if(method==='GET'&&path==='/results/admin/stage/'+inspectionStage)return path;
  if(method==='POST'&&path==='/results'&&body&&Object.keys(body).length===4&&
     body.registrationId===id&&body.registrationClassId===scoreClassId&&body.value===153.125&&body.confirmed===true)return path;
 }
 return null;
}
