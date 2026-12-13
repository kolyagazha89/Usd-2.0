export type MarketAreaId='catalog'|'stock'|'fulfillment'|'finance';
export type MarketTab='catalog'|'stock'|'points'|'issue'|'returns'|'transfers'|'stockReport'|'stockJournal'|'receiving'|'counts'|'labels'|'deskAccess'|'shipments'|'settlement'|'custody'|'preorder'|'orders';
type Tab={id:MarketTab;label:string;sandbox?:true;offline?:true};
type MarketArea={id:MarketAreaId;label:string;tabs:Tab[]};
const areas:MarketArea[]=[
 {id:'catalog',label:'Каталог',tabs:[
  {id:'catalog',label:'Товары'},{id:'labels',label:'Этикетки',sandbox:true},{id:'preorder',label:'Предзаказы',sandbox:true},
 ]},
 {id:'stock',label:'Склад',tabs:[
  {id:'stock',label:'Остатки'},{id:'receiving',label:'Поставки',sandbox:true},{id:'transfers',label:'Перемещения',sandbox:true},
  {id:'counts',label:'Инвентаризация',sandbox:true},{id:'stockReport',label:'Отчёт по складу',sandbox:true},
  {id:'stockJournal',label:'Журнал движений',sandbox:true},
 ]},
 {id:'fulfillment',label:'Получение',tabs:[
  {id:'points',label:'Точки получения'},{id:'orders',label:'Заказы',sandbox:true},{id:'issue',label:'Тестовая выдача',sandbox:true},
  {id:'deskAccess',label:'Сотрудники выдачи',sandbox:true},{id:'custody',label:'Автономная выдача',sandbox:true,offline:true},
  {id:'shipments',label:'Доставка',sandbox:true},{id:'returns',label:'Тестовые возвраты',sandbox:true},
 ]},
 {id:'finance',label:'Оплаты',tabs:[{id:'settlement',label:'Сверка оплат',sandbox:true}]},
];
export function marketWorkspace(sandbox:boolean,offline:boolean):MarketArea[]{
 return areas.map(area=>({...area,tabs:area.tabs.filter(tab=>(!tab.sandbox||sandbox)&&(!tab.offline||offline))})).filter(area=>area.tabs.length>0);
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
