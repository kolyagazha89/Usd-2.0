export type MarketAreaId='catalog'|'stock'|'fulfillment'|'finance';
export type MarketTab='catalog'|'stock'|'points'|'issue'|'returns'|'transfers'|'stockReport'|'stockJournal'|'receiving'|'counts'|'labels'|'deskAccess'|'shipments'|'settlement'|'custody'|'preorder'|'orders'|'shippingProfiles'|'providerSetup'|'writeoffs';
type Tab={id:MarketTab;label:string;sandbox?:true;stock?:true;offline?:true;realStockOnly?:true};
type MarketArea={id:MarketAreaId;label:string;tabs:Tab[]};
const areas:MarketArea[]=[
 {id:'catalog',label:'Каталог',tabs:[
  {id:'catalog',label:'Товары'},{id:'labels',label:'Этикетки'},{id:'preorder',label:'Предзаказы',sandbox:true},
 ]},
 {id:'stock',label:'Склад',tabs:[
  {id:'stock',label:'Остатки'},{id:'receiving',label:'Поставки',stock:true},{id:'transfers',label:'Перемещения',stock:true},
  {id:'writeoffs',label:'Списания',realStockOnly:true},{id:'counts',label:'Инвентаризация',stock:true},{id:'stockReport',label:'Отчёт по складу',stock:true},
  {id:'stockJournal',label:'Журнал движений',stock:true},
 ]},
 {id:'fulfillment',label:'Получение',tabs:[
  {id:'points',label:'Точки получения'},{id:'orders',label:'Заказы',sandbox:true},{id:'issue',label:'Тестовая выдача',sandbox:true},
  {id:'deskAccess',label:'Сотрудники выдачи',sandbox:true},{id:'custody',label:'Автономная выдача',sandbox:true,offline:true},
  {id:'shipments',label:'Доставка',sandbox:true},{id:'returns',label:'Тестовые возвраты',sandbox:true},
 ]},
 {id:'finance',label:'Оплаты',tabs:[{id:'settlement',label:'Сверка оплат',sandbox:true},{id:'providerSetup',label:'Подключение',sandbox:true}]},
];
export function marketWorkspace(sandbox:boolean,offline:boolean,realStock=false,providerSetup=false,commercialOrders=false):MarketArea[]{
 return areas.map(area=>{
  const tabs=area.tabs.filter(tab=>(tab.id!=='providerSetup'||providerSetup)&&(!tab.sandbox||sandbox)&&(!tab.stock||sandbox||realStock)&&(!tab.offline||offline)&&(!tab.realStockOnly||realStock&&!sandbox));
  if(realStock&&!sandbox){
   if(area.id==='stock')return {...area,tabs:[...tabs,{id:'points' as const,label:'Склады'},{id:'shippingProfiles' as const,label:'Упаковка и отправка'}]};
   if(area.id==='fulfillment')return {...area,label:commercialOrders?'Заказы':area.label,tabs:commercialOrders?[{id:'orders' as const,label:'Заказы'}]:tabs.filter(tab=>tab.id!=='points')};
  }
  return {...area,tabs};
 }).filter(area=>area.tabs.length>0);
}
export function resolveMarketTab(groups:MarketArea[],query:string){
 for(const area of groups){
  const tab=area.tabs.find(item=>item.id===query);
  if(tab)return {area,tab};
 }
 const area=groups[0]??areas[0];return {area,tab:area.tabs[0]??areas[0].tabs[0]};
}
export function selectMarketArea(groups:MarketArea[],id:MarketAreaId,previous:Partial<Record<MarketAreaId,MarketTab>>){
 const area=groups.find(row=>row.id===id);
 return area?.tabs.find(row=>row.id===previous[id])?.id??area?.tabs[0]?.id??'catalog';
}
