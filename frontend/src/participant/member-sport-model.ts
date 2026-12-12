import {blockingDisqualification,type ActiveDisqualification} from './disqualification-policy.ts';

/** Adapt the authenticated registration payload to the same sports model used by the public passport.
 * The private cabinet keeps hidden/archived car identities, but only published active entries
 * count towards official sports achievements. Registration classes are included separately by /registrations/me.
 */
export function memberSportEntries(registrations:any[],disqualifications:ActiveDisqualification[] = []){
 return (Array.isArray(registrations)?registrations:[]).filter(r=>r?.status==='ACTIVE'&&r.stage?.id&&r.stage.isDeleted!==true&&['PUBLISHED','COMPLETED'].includes(r.stage.status)&&Boolean(r.stage.resultsPublishedAt)&&
  !blockingDisqualification(disqualifications,{id:r.stage.id,seasonId:r.stage.seasonId??r.stage.season?.id})).map(r=>{
  const classes=new Map((Array.isArray(r.classes)?r.classes:[]).map((c:any)=>[c.id,c.class] as const));
  return {...r,results:(Array.isArray(r.results)?r.results:[]).filter((row:any)=>row.verificationStatus==='VERIFIED'||(!row.isHistorical&&(!row.verificationStatus||row.verificationStatus==='NOT_REQUIRED'))).map((row:any)=>({...row,registrationClass:{...row.registrationClass,class:classes.get(row.registrationClassId)??row.registrationClass?.class}}))};
 });
}
