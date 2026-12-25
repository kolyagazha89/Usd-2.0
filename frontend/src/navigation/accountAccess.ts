import type {User} from '../api';
import {studioCabinetPath,studioWorkPath,studioWorkRoute} from '../studios/studio-model.ts';

// The catalog publishes persisted work UUIDs and the eight existing legacy links.
const publicStudioWorkId=/^(?:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}|project-[1-8])$/;

/** Operational access is independent from the participant account. */
export function hasAdminPanelAccess(user:User|null|undefined):boolean{
 if(!user)return false;
 if(user.role==='ADMIN')return true;
 if(!user.customRoleId)return false;
 return Object.entries(user.customRole?.permissions??{}).some(
  ([module,actions])=>module!=='assistant'&&Array.isArray(actions)&&(actions.includes('view')||actions.includes('*')),
 );
}

export function accountLanding(user:User,requested:string|null,enteredAdmin=false):string{
 const safe=requested?.startsWith('/')&&!requested.startsWith('//')&&!requested.includes('\\')?requested:null;
 // Only explicitly supported public destinations, never arbitrary redirect paths.
 if(safe===studioCabinetPath)return safe;
 const work=safe?studioWorkRoute(safe):null;
 if(work&&!work.legacyQuery&&publicStudioWorkId.test(work.workId)&&safe===studioWorkPath(work.studioId,work.workId))return safe;
 if(safe&&(/^\/cars\/[A-Za-z0-9_-]{1,128}(?:\?journal=[A-Za-z0-9_-]{1,128})?$/.test(safe)||
  safe==='/market/cart'||safe==='/market/orders'||/^\/market\/orders\/[A-Za-z0-9_-]{1,128}$/.test(safe)||safe==='/market/desk'||/^\/market\/product\/[A-Za-z0-9_-]{1,128}$/.test(safe)||safe==='/news?feed=garage&view=following'||/^\/tools\?tool=(?:impedance|box-volume|port|energy)(?:&car=[A-Za-z0-9_-]{1,128}(?:&calculation=[A-Za-z0-9_-]{1,128})?)?$/.test(safe)))return safe;
 if(safe&&/^\/participant(?:\/|\?|$)/.test(safe))return safe;
 if(safe&&/^\/admin(?:\/|\?|$)/.test(safe)&&hasAdminPanelAccess(user))return safe;
 return (enteredAdmin||user.role==='ADMIN')&&hasAdminPanelAccess(user)?'/admin':'/participant';
}
