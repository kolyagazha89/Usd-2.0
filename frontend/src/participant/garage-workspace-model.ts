const sections=[
 {key:'car',label:'Данные авто',hint:'Фото, марка и видимость'},
 {key:'equipment',label:'Оборудование',hint:'Состав системы и её версии'},
 {key:'project',label:'Проект',hint:'Что менялось и как звучит'},
 {key:'journal',label:'Бортжурнал',hint:'Статьи, фото и публикация'},
 {key:'calculations',label:'Расчёты',hint:'Сохранённые расчёты для авто'},
] as const;
export type GarageSection=typeof sections[number]['key'];
export type GaragePanel=Exclude<GarageSection,'equipment'>;
export function garageSections(features?:{communityFollows?:boolean;audioTools?:boolean}){
 return sections.filter(({key})=>{
  if(key==='project'||key==='journal')return features?.communityFollows===true;
  if(key==='calculations')return features?.audioTools===true;
  return true;
 });
}
export function resolveGarageSection(requested:string,visible:readonly {key:GarageSection}[]):GaragePanel{
 return visible.find(item=>item.key===requested&&item.key!=='equipment')?.key as GaragePanel??'car';
}
export function vehicleWorkspacePath(carId:string,section:GarageSection,stageId=''){
 const query=new URLSearchParams({carId});
 if(stageId)query.set('stageId',stageId);
 if(section==='equipment')return '/participant/configurations?'+query;
 if(section!=='car')query.set('section',section);
 return '/participant/car?'+query;
}
