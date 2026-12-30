type Row=Record<string,unknown>;
const obj=(x:unknown):x is Row=>!!x&&typeof x==='object'&&!Array.isArray(x);
const id=(x:unknown):x is string=>typeof x==='string'&&x.length>0&&x.length<=256&&x.trim()===x;
const country=(x:unknown):x is string=>typeof x==='string'&&/^[A-Z]{2}$/.test(x);
export type HostCountryRead={stageId:string;seasonId:string;seriesCode:string;hostCountryCode:string|null;eligibleCountry:{code:string;name:string;isEnabled:boolean}|null;canChange:boolean;reasonCode:string|null};
export type HostCountryWrite={expectedSeasonId:string;expectedSeriesCode:string;expectedHostCountryCode:string|null;hostCountryCode:string};
export function parseHostCountry(value:unknown,expectedStageId:string):HostCountryRead|null{
 if(!obj(value)||!id(expectedStageId)||value.stageId!==expectedStageId||!id(value.seasonId)||!id(value.seriesCode)||(value.hostCountryCode!==null&&!country(value.hostCountryCode))||typeof value.canChange!=='boolean'||(value.reasonCode!==null&&!id(value.reasonCode)))return null;
 const c=value.eligibleCountry;
 if(c!==null&&(!obj(c)||!country(c.code)||!id(c.name)||typeof c.isEnabled!=='boolean'))return null;
 if(value.canChange&&(!c||!obj(c)||c.code===value.hostCountryCode||value.reasonCode!==null))return null;
 return {stageId:expectedStageId,seasonId:value.seasonId,seriesCode:value.seriesCode,hostCountryCode:value.hostCountryCode as string|null,eligibleCountry:c as HostCountryRead['eligibleCountry'],canChange:value.canChange,reasonCode:value.reasonCode as string|null};
}
export function hostCountryWriteBody(read:HostCountryRead|null,chosen:string,confirmed:boolean):HostCountryWrite|null{
 if(!read||!read.canChange||read.reasonCode!==null||!read.eligibleCountry||!confirmed||!country(chosen)||chosen!==read.eligibleCountry.code||chosen===read.hostCountryCode)return null;
 return {expectedSeasonId:read.seasonId,expectedSeriesCode:read.seriesCode,expectedHostCountryCode:read.hostCountryCode,hostCountryCode:chosen};
}
export function hostCountryReceiptMatches(raw:unknown,stageId:string,body:HostCountryWrite):boolean{
 return obj(raw)&&raw.stageId===stageId&&raw.seasonId===body.expectedSeasonId&&raw.seriesCode===body.expectedSeriesCode&&raw.hostCountryCode===body.hostCountryCode;
}
export function hostCountryReason(reason:unknown):string{
 switch(reason){case 'STAGE_HOST_ALREADY_CONFIGURED':return 'Страна проведения уже указана и подтверждена.';case 'STAGE_HOST_HISTORY_PROTECTED':return 'История этапа защищена. Изменение страны проведения недоступно.';case 'STAGE_HOST_COUNTRY_UNAPPROVED':return 'Страна проведения не подтверждена сервером для этой серии.';case 'STAGE_HOST_CONTEXT_CHANGED':return 'Контекст этапа изменился. Обновите карточку и подтвердите заново.';case 'STAGE_HOST_CHANGE_UNAVAILABLE':return 'На текущем этапе изменение страны проведения недоступно.';default:return 'Сервер не разрешил изменение страны проведения.';}
}
