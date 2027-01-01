import {registrationDirectionLabel} from '../participant/registration-classes';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {apiGet,apiPost,listData} from '../api';
import {stageKindLabels} from '../public/stage-calendar-number';
import {stageCoordinates} from '../public/sport-next';

type Form={seasonId:string;stageKind:string;name:string;date:string;startTimeMsk:string;city:string;venue:string;address:string;description:string;latitude:string;longitude:string};
const initial:Form={seasonId:'',stageKind:'REGULAR',name:'',date:'',startTimeMsk:'10:00',city:'',venue:'',address:'',description:'',latitude:'',longitude:''};
export default function StageTemplatePage({sourceId,go,PageFrame,LoadingPage}:{sourceId:string;go:(path:string)=>void;PageFrame:React.ComponentType<any>;LoadingPage:React.ComponentType<any>}){
 const [source,S]=useState<any>(null),[seasons,T]=useState<any[]>([]),[form,F]=useState<Form>(initial),[loading,L]=useState(true),[saving,B]=useState(false),[error,E]=useState(''),[retry,R]=useState(0);
 const pending=useRef(false);
 useEffect(()=>{let active=true;L(true);E('');S(null);Promise.all([apiGet<any>('/stages/'+encodeURIComponent(sourceId)),apiGet<any>('/seasons')]).then(([raw,list])=>{
  if(!active)return;const s=raw?.stage??raw?.data??raw;if(s?.id!==sourceId)throw Error('Исходный этап не найден');
  const coord=stageCoordinates(s);S(s);T(listData<any>(list).filter(x=>x.status!=='ARCHIVED'));
  F({...initial,name:String(s.name??''),startTimeMsk:String(s.startTimeMsk||'10:00'),city:String(s.city??''),venue:String(s.venue??''),address:String(s.address??''),description:String(s.description??''),latitude:coord?String(coord.lat):'',longitude:coord?String(coord.lon):''});
 }).catch(e=>{if(active)E(e instanceof Error?e.message:'Не удалось загрузить шаблон')}).finally(()=>{if(active)L(false)});return()=>{active=false}},[sourceId,retry]);
 const classes=(source?.stageClasses??[]).filter((x:any)=>x.isActive!==false&&x.class?.isActive!==false&&x.class?.direction?.isActive!==false);
 const change=(key:keyof Form,value:string)=>F(old=>({...old,[key]:value}));
 const submit=async(e:FormEvent)=>{e.preventDefault();if(pending.current||!source||!classes.length)return;E('');
  const coords=stageCoordinates(form);
  if(!form.seasonId||!form.name.trim()||!form.date){E('Укажите сезон, название и новую дату.');return}
  if((form.latitude.trim()||form.longitude.trim())&&!coords){E('Укажите корректные широту и долготу вместе или оставьте оба поля пустыми.');return}
  pending.current=true;B(true);
  try{
   const created=await apiPost<any>('/stages',{templateStageId:sourceId,seasonId:form.seasonId,stageKind:form.stageKind,name:form.name.trim(),date:form.date+'T12:00:00',startTimeMsk:form.startTimeMsk,city:form.city.trim(),venue:form.venue.trim(),address:form.address.trim(),description:form.description.trim(),status:'DRAFT',registrationOpen:false,...(coords?{latitude:coords.lat,longitude:coords.lon}:{})});
   const stage=created?.stage??created?.data??created;if(typeof stage?.id!=='string'||stage.id===sourceId)throw Error('Сервер не подтвердил новый ID. Проверьте список этапов перед повторным созданием.');
   go('/admin/stages/classes?stageId='+encodeURIComponent(stage.id));
  }catch(e){E(e instanceof Error?e.message:'Не удалось создать черновик. Проверьте список этапов перед повтором.')}finally{pending.current=false;B(false)}
 };
 return <PageFrame title="Новый этап по шаблону" subtitle={source?.name||'Копирование настроек'} action={<button type="button" className="secondary-button" disabled={saving} onClick={()=>go('/admin/stages')}>К этапам</button>}>
 {loading?<LoadingPage/>:!source?<section className="panel"><p role="alert">{error||'Шаблон недоступен'}</p><button className="secondary-button" onClick={()=>R(n=>n+1)}>Повторить</button></section>:<section className="panel resource-editor-page"><p>Будет создан новый закрытый черновик с действующими классами исходного этапа. Регистрации, результаты, регламент, афиша и старые сроки не копируются. Проверьте название, адрес, координаты и описание перед сохранением.</p>
 <form className="form modal-form" onSubmit={submit}>
 <label>Сезон<select required value={form.seasonId} onChange={e=>change('seasonId',e.target.value)}><option value="">Выберите сезон</option>{seasons.map(x=><option key={x.id} value={x.id}>{x.year} · {x.name}</option>)}</select></label>
 <label>Тип этапа<select value={form.stageKind} onChange={e=>change('stageKind',e.target.value)}>{Object.entries(stageKindLabels).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select><small>Порядковый номер присваивается по дате после публикации. Зимний кубок не нумеруется.</small></label>
 <label>Название<input required maxLength={160} value={form.name} onChange={e=>change('name',e.target.value)}/></label>
 <label>Новая дата<input type="date" required value={form.date} onChange={e=>change('date',e.target.value)}/></label>
 <label>Начало (МСК)<input type="time" required value={form.startTimeMsk} onChange={e=>change('startTimeMsk',e.target.value)}/></label>
 {([['city','Город',120],['venue','Площадка',240],['address','Адрес',500]] as const).map(([key,label,max])=><label key={key}>{label}<input maxLength={max} value={form[key]} onChange={e=>change(key,e.target.value)}/></label>)}
 <label>Широта<input type="number" step="any" min="-90" max="90" value={form.latitude} onChange={e=>change('latitude',e.target.value)}/></label>
 <label>Долгота<input type="number" step="any" min="-180" max="180" value={form.longitude} onChange={e=>change('longitude',e.target.value)}/></label>
 <label>Описание<textarea maxLength={2000} value={form.description} onChange={e=>change('description',e.target.value)}/></label>
 <details><summary>Действующие классы шаблона ({classes.length})</summary><ul>{classes.map((x:any)=><li key={x.classId}>{registrationDirectionLabel(x,'')} · {x.class?.name||x.classId}</li>)}</ul><small>Список повторно проверяется сервером при создании.</small></details>
 {!classes.length&&<p role="alert">У исходного этапа нет действующих классов.</p>}
 {error&&<p className="form-error" role="alert">{error}</p>}
 <button type="submit" className="primary-button" disabled={saving||!classes.length}>{saving?'Создаём черновик…':'Создать черновик и проверить классы'}</button>
 </form></section>}
 </PageFrame>;
}
