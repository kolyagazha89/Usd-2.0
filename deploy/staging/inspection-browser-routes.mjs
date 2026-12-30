export const origin='https://usd-staging.invalid';
export const inspectionStage='3a3fdd51-9cb8-4dcb-ae07-71afd3bdc646';
export const inspectionClass='fd906bcf-83de-4355-928e-ba9d8382a435';

export const replacementClass='fd906bcf-83de-4355-928e-ba9d8382a436';

// This relay is local to one Playwright context, not a gateway route.
export function inspectionBrowserRoute(method,url,id,body,scoreClassId,fixture){
 if(url.origin!==origin||!url.pathname.startsWith('/__staging_api/'))return null;
 const path=url.pathname.slice('/__staging_api'.length);
 if(method==='GET'&&!url.search&&['/stages','/stages/'+inspectionStage+'/classes','/auth/me'].includes(path))return path;
 const scope='?stageId='+inspectionStage+'&status=ACTIVE';
 if(method==='GET'&&path==='/registrations'&&url.search===scope)return path+scope;
 const fixtureIds=fixture&&[fixture.participantId,fixture.carId].every(value=>typeof value==='string'&&/^[a-zA-Z0-9_-]+$/.test(value));
 if(fixtureIds&&!url.search){
  if(method==='GET'&&['/participants/lookup','/participants/'+fixture.participantId+'/cars'].includes(path))return path;
  // Quote is read-only, but still POST: exact synthetic participant/car/class only.
  if(method==='POST'&&path==='/registrations/on-site/fee-quote'&&body&&!Array.isArray(body)&&Object.keys(body).length===4
     &&body.stageId===inspectionStage&&body.participantId===fixture.participantId&&body.carId===fixture.carId
     &&Array.isArray(body.classIds)&&body.classIds.length===1&&body.classIds[0]===inspectionClass)return path;
  const consent=['rulesAccepted','privacyConsent','termsAccepted','protocolConsent'];
  if(method==='POST'&&path==='/registrations'&&body&&Object.keys(body).length===9
     &&body.stageId===inspectionStage&&body.participantId===fixture.participantId&&body.carId===fixture.carId&&body.source==='ON_SITE'
     &&Array.isArray(body.classIds)&&body.classIds.length===1&&body.classIds[0]===inspectionClass
     &&consent.every(key=>body[key]===true))return path;
 }
 if(!/^[a-zA-Z0-9_-]+$/.test(id))return null;
 if(method==='GET'&&!url.search&&path==='/inspections/registration/'+id)return path;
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
