/** Public menu defaults are UI fallbacks, never a substitute for saved CMS choices. */
const featureSections=[
 {id:'equipment',path:'/equipment',label:'Оборудование',enabled:false,sortOrder:14},
 {id:'tools',path:'/tools',label:'Калькуляторы',enabled:false,sortOrder:15},
 {id:'market',path:'/market',label:'USD Market',enabled:false,sortOrder:16},
] as const;
export type NavigationAccess={
 features?:{publicEquipment?:boolean;audioTools?:boolean;marketPilot?:boolean;usdPro?:boolean;wiki?:boolean};
 market?:{storefrontPaused?:boolean;commercialStorefrontOpen?:boolean};
};
export function menuRouteAvailable(path:string,access?:NavigationAccess){
 if(path==='/market')return access?.features?.marketPilot===true&&(access.market?.commercialStorefrontOpen===true||access.market?.storefrontPaused!==true);
 if(path==='/tools')return access?.features?.audioTools===true;
 if(path==='/equipment')return access?.features?.publicEquipment===true;
 return true;
}
export function hasFooterFallback(path:string){return featureSections.some(item=>item.path===path)}
export const DEFAULT_PUBLIC_NAVIGATION = [
 {id:'home',path:'/',label:'Главная',enabled:true,sortOrder:0},
 {id:'stages',path:'/stages',label:'Этапы',enabled:true,sortOrder:1},
 {id:'results',path:'/results',label:'Результаты',enabled:true,sortOrder:2},
 {id:'records',path:'/records',label:'Рекорды',enabled:true,sortOrder:3},
 {id:'hall-of-fame',path:'/hall-of-fame',label:'Зал славы',enabled:true,sortOrder:4},
 {id:'participants',path:'/participants',label:'Участники',enabled:true,sortOrder:5},
 {id:'teams',path:'/teams',label:'Команды',enabled:true,sortOrder:6},
 {id:'news',path:'/news',label:'Новости',enabled:true,sortOrder:7},
 {id:'rules',path:'/rules',label:'Регламент',enabled:true,sortOrder:8},
 {id:'documents',path:'/documents',label:'Документы',enabled:true,sortOrder:9},
 {id:'partners',path:'/partners',label:'Партнёры',enabled:false,sortOrder:10},
 {id:'cars',path:'/cars',label:'Автомобили',enabled:false,sortOrder:11},
 {id:'about',path:'/about',label:'О чемпионате',enabled:false,sortOrder:12},
 {id:'contacts',path:'/contacts',label:'Контакты',enabled:false,sortOrder:13},
 ...featureSections,
] as const;
export type PublicMenuItem={id:string;path:string;label:string;enabled:boolean;sortOrder:number};
const allowed=new Map<string,typeof DEFAULT_PUBLIC_NAVIGATION[number]>(DEFAULT_PUBLIC_NAVIGATION.map(item=>[item.path,item]));
type SettingsNavigation={items?:unknown}|null|undefined;
function savedRows(navigation:SettingsNavigation,editing=false):PublicMenuItem[]|null{
 const rows=navigation?.items;
 if(!Array.isArray(rows)||rows.length===0)return null;
 const seen=new Set<string>();
 const saved=rows.flatMap((value:unknown,index:number)=>{
  if(!value||typeof value!=='object')return [];
  const item=value as Record<string,unknown>;
  const def=allowed.get(String(item.path??''));
  if(!def||seen.has(def.path))return [];
  seen.add(def.path);
  // Preserve trailing spaces while typing a multi-word label in the editor.
  const label=typeof item.label==='string'?(editing?item.label:item.label.trim()||def.label):def.label;
  return [{id:def.id,path:def.path,label,
   enabled:hasFooterFallback(def.path)||def.path==='/cars'?item.enabled===true:item.enabled!==false,sortOrder:typeof item.sortOrder==='number'&&Number.isFinite(item.sortOrder)?item.sortOrder:index}];
 }).sort((a,b)=>a.sortOrder-b.sortOrder);
 // Existing published menus predate this section. Put it beside visible
 // records once, but never override an explicitly enabled/hidden CMS row.
 const records=saved.findIndex(item=>item.path==='/records'&&item.enabled);
 if(records>=0&&!seen.has('/hall-of-fame')){
  saved.splice(records+1,0,{...allowed.get('/hall-of-fame')!,sortOrder:saved[records].sortOrder});
 }
 return saved;
}
/** A missing/legacy menu uses defaults. An explicitly hidden menu stays hidden. */
export function visiblePublicNavigationItems(navigation:SettingsNavigation,access?:NavigationAccess):string[][]{
 const saved=savedRows(navigation);
 return (saved??DEFAULT_PUBLIC_NAVIGATION).filter(item=>item.enabled&&menuRouteAvailable(item.path,access)).map(item=>[item.path,item.label]);
}
/** Studios have their own publication setting; old CMS menus do not contain this route.
 * Keep the persisted navigation schema and mobile dock unchanged. */
export function publicHeaderNavigationItems(navigation:SettingsNavigation,access?:NavigationAccess):string[][]{
 const items=visiblePublicNavigationItems(navigation,access);
 if(access?.features?.usdPro!==false){
  const news=items.findIndex(([path])=>path==='/news');
  items.splice(news<0?items.length:news,0,['/usd-pro','Студии']);
 }
 if(access?.features?.wiki===true){
  const news=items.findIndex(([path])=>path==='/news');
  items.splice(news<0?items.length:news+1,0,['/wiki','База знаний']);
 }
 return items;
}
export function publicNavigationGroups(items:string[][]){
 const groups=[
  {id:'competitions',label:'Соревнования',items:[] as string[][]},
  {id:'community',label:'Сообщество',items:[] as string[][]},
  {id:'information',label:'Информация',items:[] as string[][]},
 ];
 const competitions=new Set(['/stages','/results','/records','/hall-of-fame']);
 const information=new Set(['/about','/rules','/documents','/contacts','/partners']);
 for(const entry of items){
  if(entry[0]==='/')continue;
  groups[competitions.has(entry[0])?0:information.has(entry[0])?2:1].items.push(entry);
 }
 return groups.filter(group=>group.items.length>0);
}
/** Studio legacy aliases should highlight only the independent Studio menu item. */
export function publicNavigationActive(route:string,href:string){
 const [path,query]=route.split('?');
 const canonical=path==='/partners'&&new URLSearchParams(query).get('view')==='studios'?'/usd-pro':path;
 return canonical===href||(href!=='/'&&canonical.startsWith(href+'/'));
}
/** Footer links obey the same CMS visibility, names and ordering as the header.
 * Legal documents remain independently accessible even if the menu is hidden.
 */
export function footerPublicNavigationGroups(navigation:SettingsNavigation,access?:NavigationAccess){
 const groups={competitions:[] as string[][],community:[] as string[][],information:[] as string[][]};
 const competitions=new Set(['/stages','/results','/records','/hall-of-fame']);
 const community=new Set(['/participants','/teams','/cars','/news','/usd-pro','/wiki',...featureSections.map(item=>item.path)]);
 const information=new Set(['/about','/rules','/documents','/contacts','/partners']);
 for(const entry of publicHeaderNavigationItems(navigation,access)){
  const path=entry[0];
  if(competitions.has(path))groups.competitions.push(entry);
  else if(community.has(path))groups.community.push(entry);
  else if(information.has(path))groups.information.push(entry);
 }
 // Old installations linked these sections only from the footer. An explicit
 // disabled CMS entry is a choice, not a missing value.
 const explicit=new Set(savedRows(navigation)?.map(item=>item.path));
 for(const item of featureSections){
  if(!explicit.has(item.path)&&menuRouteAvailable(item.path,access))groups.community.push([item.path,item.label]);
 }
 return groups;
}

/** Show every supported route in the editor, including routes hidden in old CMS data. */
export type EditableMenuItem=PublicMenuItem&{implicit?:boolean};
export function publishedMenuRows(rows:EditableMenuItem[]):PublicMenuItem[]{
 return rows.filter(item=>!item.implicit).map(({id,path,label,enabled},sortOrder)=>({id,path,label,enabled,sortOrder}));
}
export function editablePublicNavigationItems(navigation:SettingsNavigation):EditableMenuItem[]{
 const saved=savedRows(navigation,true);
 if(saved===null)return DEFAULT_PUBLIC_NAVIGATION.map(item=>({...item,implicit:hasFooterFallback(item.path)}));
 const existing=new Set(saved.map(item=>item.path));
 return [...saved,...DEFAULT_PUBLIC_NAVIGATION.filter(item=>!existing.has(item.path)).map((item,index)=>({...item,implicit:hasFooterFallback(item.path),enabled:false,sortOrder:saved.length+index}))];
}

/** The mobile dock follows the published CMS menu, never resurrecting hidden routes.
 * Reserve the fourth slot for the account so a custom menu remains usable on iPhone.
 */
export function mobileDockNavigationItems(navigation:SettingsNavigation,access?:NavigationAccess):string[][]{
 return visiblePublicNavigationItems(navigation,access).slice(0,3);
}
