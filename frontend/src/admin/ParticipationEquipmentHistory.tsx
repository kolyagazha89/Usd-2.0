function textValue(value:unknown){return value===null||value===undefined||value===''?'—':String(value)}
function equipmentLabel(item:any){return [item?.brand,item?.model].filter(Boolean).join(' ')||item?.name||'Оборудование не указано'}
export function entryEquipmentMissing(snapshot:any){
  return snapshot?.configurationPending===true&&(snapshot.entryEquipmentNotProvided===true||
    snapshot.additionalDescription==='USD_ON_SITE_DRAFT_PENDING');
}
export function ConfigurationSnapshot({snapshot}:{snapshot:any}){
  const later=snapshot?.postStageCompletion;
  return <><DayEquipment snapshot={snapshot}/>{later&&typeof later.versionId==='string'&&later.versionId.trim()&&
    <section aria-label="Конфигурация, указанная позже"><h5>Указано после регистрации</h5><DayEquipment snapshot={later}/></section>}</>;
}
function DayEquipment({snapshot}:{snapshot:any}){
  if(entryEquipmentMissing(snapshot))return <div className="participant-history-missing">При регистрации оборудование не указано.</div>;
  if(!snapshot||typeof snapshot!=='object'||Object.keys(snapshot).length===0)return <div className="participant-history-missing">Конфигурация на момент выступления не сохранена в архивных данных. Текущая конфигурация вместо неё не подставляется.</div>;
  const groups=[
    {title:'Головные устройства',items:snapshot.headUnits,label:equipmentLabel},
    {title:'Акустические компоненты',items:snapshot.audioComponents,label:(x:any)=>[equipmentLabel(x),x.type,x.direction?'· '+x.direction:'',x.quantity? '× '+x.quantity:''].filter(Boolean).join(' ')},
    {title:'Усилители',items:snapshot.amplifiers,label:(x:any)=>[equipmentLabel(x),x.direction?'· '+x.direction:'',x.quantity?'× '+x.quantity:''].filter(Boolean).join(' ')},
    {title:'Аккумуляторы',items:snapshot.batteries,label:(x:any)=>equipmentLabel(x)+(x.quantity?' × '+x.quantity:'')},
    {title:'Генераторы',items:snapshot.generators,label:(x:any)=>equipmentLabel(x)+(x.quantity?' × '+x.quantity:'')},
  ];
  return <div className="participant-history-config">
    <div className="participant-history-config-meta"><span>Конфигурация: <strong>{textValue(snapshot.configurationName)}</strong></span><span>Версия: <strong>{textValue(snapshot.version)}</strong></span></div>
    {snapshot.vibrationIsolation&&<div className="participant-history-equipment-row"><span>Виброизоляция</span><strong>{snapshot.vibrationIsolation}</strong></div>}
    {groups.map(group=>Array.isArray(group.items)&&group.items.length>0?<div className="participant-history-equipment-group" key={group.title}><h5>{group.title} <span>{group.items.length}</span></h5><ul>{group.items.map((item:any,index:number)=><li key={item.id??index}>{group.label(item)}</li>)}</ul></div>:null)}
    {snapshot.additionalDescription&&<div className="participant-history-description"><span>Дополнительное описание</span><p>{snapshot.additionalDescription}</p></div>}
    {!groups.some(group=>Array.isArray(group.items)&&group.items.length>0)&&!snapshot.vibrationIsolation&&!snapshot.additionalDescription&&<div className="muted">В сохранённом снимке нет подробного перечня оборудования.</div>}
  </div>;
}
