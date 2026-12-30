import type {User} from '../api';
import {studioBrowsePath,studioCabinetPath,studioWorkPath,studioWorkRoute} from '../studios/studio-model.ts';

import {studioFeedFilters,studioFeedPath} from '../studios/studio-social-model.ts';
import {studioCataloguePage} from '../studios/studio-catalog-model.ts';

// The catalog publishes persisted work UUIDs and the eight existing legacy links.
const publicStudioWorkId=/^(?:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}|project-[1-8])$/;

/** UI permissions intentionally remain narrower than the backend permission envelope. */
export function hasAdminView(user:User|null|undefined,module:string):boolean{
 if(user?.role==='ADMIN')return true;
 const actions=user?.customRoleId?user.customRole?.permissions?.[module]:undefined;
 return Array.isArray(actions)&&(actions.includes('view')||actions.includes('*'));
}

// GET /cars is currently implemented by ParticipantsController (participants:view),
// although the existing admin UI has a separate cars:view permission.
export function canAccessAdminCars(user:User|null|undefined):boolean{
 return hasAdminView(user,'cars')&&hasAdminView(user,'participants');
}
export function canAccessAdminConfigurations(user:User|null|undefined):boolean{
 return canAccessAdminCars(user)&&hasAdminView(user,'configurations');
}

// Only sections for which a real staff entry route is implemented. In particular,
// teams administration is ADMIN-only and configurations require a car to open.
const adminDestinations:Array<[string,string]>=[['stages','/admin/stages'],['registrations','/admin/registrations'],['inspections','/admin/inspections'],['results','/admin/results'],['participants','/admin/participants'],['statistics','/admin/statistics'],['records','/admin/records'],['disqualifications','/admin/disqualifications'],['imports','/admin/import'],['historicalResults','/admin/historical-results'],['siteSettings','/admin/site-settings'],['classes','/admin/classes'],['seasons','/admin/seasons'],['media','/admin/media'],['notifications','/admin/notifications']];
export function adminLandingPath(user:User|null|undefined):string|null{
 if(user?.role==='ADMIN')return '/admin';
 return adminDestinations.find(([module])=>hasAdminView(user,module))?.[1]??null;
}

/** Operational access is independent from the participant account. */
export function hasAdminPanelAccess(user:User|null|undefined):boolean{
 return Boolean(adminLandingPath(user));
}

/** Explicit denials for known ADMIN-only and multi-module car workflows. */
export function adminVehicleTeamRouteDenial(user:User|null|undefined,path:string):string|null{
 if(user?.role==='ADMIN')return null;
 const pathname=path.split(/[?#]/,1)[0].replace(/\/$/,'');
 const matches=(root:string)=>pathname===root||pathname.startsWith(root+'/');
 if(matches('/admin/teams'))return 'Управление командами доступно только ADMIN.';
 if(matches('/admin/cars/new')||matches('/admin/cars/edit'))return 'Создание и редактирование автомобилей доступно только ADMIN.';
 if(matches('/admin/cars/configurations')&&!canAccessAdminConfigurations(user))return 'Для просмотра конфигураций нужны права просмотра участников, автомобилей и конфигураций.';
 if(matches('/admin/cars')&&!canAccessAdminCars(user))return 'Для просмотра автомобилей нужны права просмотра участников и автомобилей.';
 if(matches('/admin/cars')&&new URLSearchParams(path.split('?')[1]??'').get('visibility')==='hidden')return 'Скрытые автомобили доступны только ADMIN.';
 return null;
}


// Only return to canonical routes emitted by the studio catalog/feed itself.
// Comparing the entire encoded route rejects extra/duplicate keys, fragments,
// alternate path encodings, malformed percent escapes and route smuggling.
function studioSignInDestination(path:string):boolean{
 if(!path.startsWith('/usd-pro?')||path.length>4096||path.includes('#'))return false;
 const params=new URLSearchParams(path.slice('/usd-pro?'.length));
 const city=params.get('city')??'',q=params.get('q')??'',service=params.get('service')??'';
 const safeText=(value:string,max:number)=>value.length<=max&&!/[\u0000-\u001f\u007f\\]/.test(value);
 if(!safeText(city,80)||!safeText(q,100)||!safeText(service,64))return false;
 if(params.get('apply')==='1'){
  return path===studioBrowsePath(city,q,studioCataloguePage(params.get('page')))+'&apply=1';
 }
 if(params.get('feed')==='works'){
  return path===studioFeedPath(studioFeedFilters(params));
 }
 const id=params.get('studio');
 // The follow button on a canonical studio card also sends the current URL.
 if(id&&/^[\p{L}\p{N}\p{M}_-]{1,160}$/u.test(id)){
  return path===studioBrowsePath(city,q,studioCataloguePage(params.get('page')))+'&studio='+encodeURIComponent(id);
 }
 return false;
}

export function accountLanding(user:User,requested:string|null,enteredAdmin=false):string{
 const safe=requested?.startsWith('/')&&!requested.startsWith('//')&&!requested.includes('\\')?requested:null;
 // Only explicitly supported public destinations, never arbitrary redirect paths.
 if(safe===studioCabinetPath)return safe;
 if(safe&&studioSignInDestination(safe))return safe;
 // Wiki login return is limited to generated local author/forum URLs.
 const wikiReturn=safe&&safe===safe.trim()?safe.replace(/^\/news\?feed=wiki&/,'/wiki?'):null;
 if(wikiReturn&&(/^\/wiki\?view=write(?:&(?:new=1|article=[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}))?$/.test(wikiReturn)||
  /^\/wiki\?view=forum(?:&(?:thread=[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}|new=1(?:&category=[a-z0-9][a-z0-9-]{0,63})?))?$/.test(wikiReturn)))return wikiReturn;
 const work=safe?studioWorkRoute(safe):null;
 if(work&&!work.legacyQuery&&publicStudioWorkId.test(work.workId)&&safe===studioWorkPath(work.studioId,work.workId))return safe;
 if(safe&&(/^\/cars\/[A-Za-z0-9_-]{1,128}(?:\?journal=[A-Za-z0-9_-]{1,128})?$/.test(safe)||
  safe==='/market/cart'||safe==='/market/orders'||/^\/market\/orders\/[A-Za-z0-9_-]{1,128}$/.test(safe)||safe==='/market/desk'||/^\/market\/product\/[A-Za-z0-9_-]{1,128}$/.test(safe)||safe==='/news?feed=garage&view=following'||/^\/tools\?tool=(?:impedance|box-volume|port|energy)(?:&car=[A-Za-z0-9_-]{1,128}(?:&calculation=[A-Za-z0-9_-]{1,128})?)?$/.test(safe)))return safe;
 if(safe&&/^\/participant(?:\/|\?|$)/.test(safe))return safe;
 if(safe&&/^\/admin(?:\/|\?|$)/.test(safe)&&hasAdminPanelAccess(user))return adminVehicleTeamRouteDenial(user,safe)?adminLandingPath(user)??'/participant':safe;
 return (enteredAdmin||user.role==='ADMIN')&&hasAdminPanelAccess(user)?'/admin':'/participant';
}
