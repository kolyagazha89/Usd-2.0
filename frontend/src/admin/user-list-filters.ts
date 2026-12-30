export function userHasProfile(user:any):boolean{return Boolean(user.participantId||user.participant?.id)}
export type RegionalListDraft={role:'PARTNER'|'JUDGE';countryCode:string;countryName:string;seriesCode:string;stageId:string|null;stageContextVerified:boolean};
export function readRegionalListDraft(value:unknown):RegionalListDraft|null{
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const row=value as Record<string,unknown>,scope=row.series as Record<string,unknown>|null,registry=scope?.country as Record<string,unknown>|null;
 if((row.role!=='PARTNER'&&row.role!=='JUDGE')||typeof row.countryCode!=='string'||!(/^[A-Z]{2}$/).test(row.countryCode)||typeof row.seriesCode!=='string'||!(/^[A-Z][A-Z0-9_-]{1,31}$/).test(row.seriesCode)||row.seriesCode==='INT'||(row.countryCode==='RU')!==(row.seriesCode==='RU')||
    !scope||scope.code!==row.seriesCode||scope.kind!=='NATIONAL'||scope.countryCode!==row.countryCode||!registry||registry.code!==row.countryCode||typeof registry.name!=='string'||!registry.name.trim()||
    (row.stageId!==null&&(row.role!=='JUDGE'||typeof row.stageId!=='string'||!(/^[A-Za-z0-9_-]{1,128}$/).test(row.stageId))))return null;
 const stage=row.stage as Record<string,unknown>|null,season=stage?.season as Record<string,unknown>|null;
 const stageContextVerified=row.stageId===null?row.stage===null:!!stage&&stage.id===row.stageId&&stage.isDeleted===false&&['DRAFT','PUBLISHED','COMPLETED'].includes(String(stage.status))&&!!season&&(season.seriesCode===row.seriesCode||(row.seriesCode==='RU'&&season.seriesCode===null));
 return {role:row.role,countryCode:row.countryCode,countryName:registry.name,seriesCode:row.seriesCode,stageId:row.stageId,stageContextVerified};
}
export function regionalStaffFilterCountries(users:readonly any[]){
 const choices=new Map<string,string>();
 for(const user of users){const draft=readRegionalListDraft(user.regionalStaffDraft);if(draft)choices.set(draft.countryCode,draft.countryName);}
 return [...choices.entries()].map(([code,name])=>({code,name})).sort((a,b)=>a.name.localeCompare(b.name,'ru'));
}
export function filterAdminUsers(users:any[],search:string,role:string,emailStatus:string,profileStatus:string,regionalRole='',regionalCountry=''){
 const normalize=(value:string)=>value.toLocaleLowerCase('ru').replace(/ё/g,'е');
 const terms=normalize(search).trim().split(/\s+/).filter(Boolean);
 return users.filter(user=>{
 const draft=regionalRole||regionalCountry?readRegionalListDraft(user.regionalStaffDraft):null;
 if(regionalRole==='NONE'&&user.regionalStaffDraft!==null)return false;
 if(regionalRole&&regionalRole!=='NONE'&&(!draft||(regionalRole!=='ASSIGNED'&&draft.role!==regionalRole)))return false;
 if(regionalCountry&&draft?.countryCode!==regionalCountry)return false;
 return terms.every(term=>normalize([user.email,user.participant?.lastName,user.participant?.firstName,user.participant?.middleName].filter(Boolean).join(' ')).includes(term))&&
  (!role||user.role===role)&&
  (emailStatus==='ALL'||Boolean(user.emailVerifiedAt)===(emailStatus==='VERIFIED'))&&
  (profileStatus==='ALL'||userHasProfile(user)===(profileStatus==='LINKED'));
 });
}
