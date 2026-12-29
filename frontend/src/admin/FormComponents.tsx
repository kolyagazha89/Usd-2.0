import {AdminEntityLink,AdminRelatedEntities} from './AdminEntityLink';
import {relationForColumn} from './entity-navigation';
import './form-journey.css';
import {groupFormFields,isJourneyFieldFilled,journeyRequiredProgress,journeyReviewRows,missingJourneyField} from './form-journey-model';
import {useEffect,useId,useLayoutEffect,useRef,useState,type FormEvent} from 'react';
import {AlertTriangle,Check,ChevronDown,ChevronLeft,ChevronRight,Info,Loader2,Pencil,Trash2} from 'lucide-react';
import {formatPlateInput,formatPhoneInput,isValidInternationalPhone,isValidPlate} from '../profile-validation';

type Field={name:string;label:string;type?:string;required?:boolean;options?:string[];optionsPath?:string;optionLabel?:(item:any)=>string;placeholder?:string;help?:string;readOnlyInEdit?:{display:(item:any)=>string;help:string}};

function fieldPlaceholder(f:Field){if(f.placeholder)return f.placeholder;const p:Record<string,string>={name:'Например: USD Тюмень 2026',lastName:'Фамилия',firstName:'Имя',middleName:'Отчество (необязательно)',city:'Например: Тюмень',team:'Название команды',phone:'+7 900 000-00-00',venue:'Название площадки',address:'Адрес проведения',description:'Короткое описание…',registrationNumber:'Госномер',brand:'Например: Lada',model:'Например: Priora',color:'Например: чёрный'};return p[f.name]??'';}
export function SearchableSelect({value,options,onChange,placeholder='Выберите…',required=false,ariaLabel,clearOnSearch=false,onQueryChange,searchOptions}:{value:any;options:any[];onChange:(value:string)=>void;placeholder?:string;required?:boolean;ariaLabel?:string;clearOnSearch?:boolean;onQueryChange?:(query:string)=>void;searchOptions?:{query?:string;maxLength?:number;emptyMessage?:string;keepQueryOnBlur?:boolean;hideMenu?:boolean;disabled?:boolean}}){
 const[localQuery,setQuery]=useState(''),[open,setOpen]=useState(false),[active,setActive]=useState(0);
 const query=searchOptions?.query??localQuery, menuOpen=open&&!searchOptions?.hideMenu;
 const id=useId(),input=useRef<HTMLInputElement>(null),menu=useRef<HTMLDivElement>(null);
 const optionId=(option:any)=>String(option.id??option.value);
 const optionLabel=(option:any)=>String(option.label??option.name??option.value??option.id);
 const selected=options.find(option=>optionId(option)===String(value));
 const selectedLabel=selected?optionLabel(selected):'';
 const filtered=options.filter(option=>optionLabel(option).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())).slice(0,80);
 const close=()=>{setOpen(false);setQuery('');setActive(0);onQueryChange?.('')};
 const choose=(option:any)=>{onChange(optionId(option));close()};
 useEffect(()=>{input.current?.setCustomValidity(required&&!selected?'Выберите значение из списка.':'')},[required,selected]);
 useEffect(()=>{if(menuOpen)menu.current?.querySelector('[data-active="true"]')?.scrollIntoView?.({block:'nearest'})},[active,menuOpen,query]);
 return <div className="searchable-select">
  <input ref={input} role="combobox" aria-autocomplete="list" aria-expanded={menuOpen} aria-controls={menuOpen?id:undefined} aria-activedescendant={menuOpen&&filtered[active]?id+'-'+active:undefined} aria-required={required||undefined} aria-label={ariaLabel} autoComplete="off"
   value={open?query:selectedLabel} placeholder={placeholder} required={required&&!selected} maxLength={searchOptions?.maxLength} disabled={searchOptions?.disabled}
   onFocus={()=>{setOpen(true);setActive(0)}}
   onChange={event=>{setQuery(event.target.value);onQueryChange?.(event.target.value);setActive(0);setOpen(true);if(value&&(clearOnSearch||!event.target.value))onChange('')}}
   onBlur={()=>{if(searchOptions?.keepQueryOnBlur)setOpen(false);else close()}}
   onKeyDown={event=>{
    if(event.key==='Escape'){event.preventDefault();close();return}
    if(event.key==='ArrowDown'||event.key==='ArrowUp'){
     event.preventDefault();setOpen(true);
     setActive(index=>!open?0:Math.max(0,Math.min(filtered.length-1,index+(event.key==='ArrowDown'?1:-1))));return;
    }
    if(open&&(event.key==='Home'||event.key==='End')){event.preventDefault();setActive(event.key==='Home'?0:Math.max(0,filtered.length-1));return}
    if(open&&event.key==='Enter'){event.preventDefault();if(menuOpen&&filtered[active])choose(filtered[active])}
   }}/>
  <ChevronDown className="searchable-select-chevron" aria-hidden="true"/>
  {menuOpen&&<div ref={menu} id={id} role="listbox" className="searchable-select-menu">{filtered.length?filtered.map((option,index)=><button type="button" role="option" id={id+'-'+index} key={optionId(option)} tabIndex={-1} aria-selected={optionId(option)===String(value)} data-active={index===active} className={index===active?'is-active':''} onMouseEnter={()=>setActive(index)} onMouseDown={event=>event.preventDefault()} onPointerDown={event=>{if(event.pointerType==='touch'){event.preventDefault();choose(option)}}} onClick={()=>choose(option)}>{optionLabel(option)}</button>):<span className="searchable-select-empty" role="status">{searchOptions?.emptyMessage??'Ничего не найдено'}</span>}</div>}
 </div>
}

export function EntityForm({fields,initial,saving,relationOptions={},onSubmit,enumLabel}:{fields:Field[];initial:any;saving:boolean;relationOptions?:Record<string,any[]>;onSubmit:(v:any)=>Promise<void>;enumLabel:(v:any)=>string}){
 const[v,setV]=useState<any>(()=>fields.some(f=>f.name==='startTimeMsk')?{...initial,startTimeMsk:initial?.startTimeMsk??'10:00'}:initial??{}),[validationError,setValidationError]=useState(''),[step,setStep]=useState(0);
 // Keep the stage editor at two data pages after adding the start-time field.
 const groups=groupFormFields(fields,fields.some(f=>f.name==='startTimeMsk')?6:5);
 const hasReview=groups.length>1;
 const reviewStep=groups.length;
 const activeStep=Math.min(step,hasReview?reviewStep:groups.length-1);
 const onReview=hasReview&&activeStep===reviewStep;
 const visible=onReview?[]:groups[activeStep];
 const required=journeyRequiredProgress(fields,v);
 const formRef=useRef<HTMLFormElement>(null);
 const [requiredFocus,setRequiredFocus]=useState<{label:string}|null>(null);
 // Focus after the validation message and any step change commit. In WebKit,
 // native focus scrolling before layout can leave the control behind the sticky header.
 useLayoutEffect(()=>{
  if(!requiredFocus)return;
  const control=Array.from(formRef.current?.querySelectorAll<HTMLElement>('input,textarea,select')??[])
   .find(el=>el.getAttribute('aria-label')===requiredFocus.label);
  if(control){control.focus({preventScroll:true});control.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});}
  setRequiredFocus(null);
 },[requiredFocus]);
 const lockedFieldId=useId();
 const lockedField=(f:Field)=>initial?.id?f.readOnlyInEdit:undefined;
 const renderControl=(f:Field)=>{const lock=lockedField(f);if(lock)return <input aria-label={f.label} aria-describedby={lockedFieldId+f.name} readOnly value={lock.display(initial)}/>;const opts=relationOptions[f.name]??[];const inputValue=f.type==='date'&&typeof v[f.name]==='string'?v[f.name].slice(0,10):f.type==='datetime-local'&&typeof v[f.name]==='string'?v[f.name].slice(0,16):v[f.name]??'';if(f.type==='checkbox')return <div className="field-check"><input type="checkbox" aria-label={f.label} checked={v[f.name]===true} onChange={e=>setV({...v,[f.name]:e.target.checked})}/><span><b>{f.label}</b>{f.help&&<small>{f.help}</small>}</span></div>;if(f.optionsPath){const options=f.name==='team'?opts.map(o=>({value:String(o.name),label:String(o.name)})):opts.map(o=>({id:o.id,label:f.optionLabel?f.optionLabel(o):o.name??o.id}));return <SearchableSelect value={v[f.name]??''} options={options} onChange={value=>setV({...v,[f.name]:value})} required={f.required} ariaLabel={f.label}/>};if(f.options)return <SearchableSelect value={v[f.name]??''} options={f.options.map(o=>({value:o,label:enumLabel(o)}))} onChange={value=>setV({...v,[f.name]:value})} required={f.required} ariaLabel={f.label}/>;if(f.type==='textarea')return <textarea aria-label={f.label} rows={4} required={f.required} value={v[f.name]??''} placeholder={fieldPlaceholder(f)} onChange={e=>setV({...v,[f.name]:e.target.value})}/>;return <input aria-label={f.label} type={f.type??(f.name==='phone'?'tel':'text')} inputMode={f.name==='phone'?'tel':f.name==='registrationNumber'?'text':undefined} autoCapitalize={f.name==='registrationNumber'?'characters':undefined} maxLength={f.name==='registrationNumber'?9:f.name==='phone'?25:undefined} value={inputValue} placeholder={fieldPlaceholder(f)} onChange={e=>setV({...v,[f.name]:f.type==='number'?(e.target.value===''?undefined:Number(e.target.value)):f.name==='registrationNumber'?formatPlateInput(String(v.registrationCountry??'RU'),e.target.value):f.name==='phone'?formatPhoneInput(e.target.value):e.target.value})} required={f.required}/>;};
 const invalidValue=()=>{
  if(fields.some(f=>f.name==='phone')&&v.phone&&!isValidInternationalPhone(String(v.phone)))return {message:'Введите международный номер телефона с корректным кодом страны, например +7 999 123-45-67.',field:'phone'};
  const country=String(v.registrationCountry??'RU');
  if(fields.some(f=>f.name==='registrationNumber')&&v.registrationNumber&&!isValidPlate(country,String(v.registrationNumber)))return {message:'Госномер не соответствует формату выбранной страны.',field:'registrationNumber'};
  return null;
 };
 const submit=(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault();setValidationError('');
  const missing=missingJourneyField(visible,v);
  if(missing){
   setValidationError('Заполните обязательное поле: '+missing.label);
   setRequiredFocus({label:missing.label});
   return;
  }
  if(!onReview&&activeStep<groups.length-1){
   const invalid=invalidValue();
   if(invalid&&groups[activeStep].some(f=>f.name===invalid.field)){
    setValidationError(invalid.message);return;
   }
   setStep(activeStep+1);return;
  }
  const firstMissing=missingJourneyField(fields,v);
  if(firstMissing){
   setStep(Math.max(0,groups.findIndex(group=>group.some(f=>f.name===firstMissing.name))));
   setValidationError('Заполните обязательное поле: '+firstMissing.label);setRequiredFocus({label:firstMissing.label});return;
  }
  const invalid=invalidValue();
  if(invalid){
   setStep(Math.max(0,groups.findIndex(group=>group.some(f=>f.name===invalid.field))));
   setValidationError(invalid.message);return;
  }
  if(hasReview&&!onReview){setStep(reviewStep);return}
  void onSubmit(clean(v));
 };
 const reviewValue=(name:string,value:string)=>{
  const field=fields.find(f=>f.name===name);
  if(!field)return value;
  const lock=lockedField(field);
  if(lock)return lock.display(initial);
  if(field.optionsPath){
   const selected=(relationOptions[name]??[]).find(item=>String(field.name==='team'?item.name:item.id)===String(v[name]));
   if(selected)return String(field.optionLabel?field.optionLabel(selected):selected.name??selected.id);
  }
  return field.options&&value!=='Не указано'?enumLabel(value):value;
 };

 return <form ref={formRef} className="form modal-form entity-form-journey" noValidate onSubmit={submit}>
  <div className="form-intro"><Info size={17}/><span>Поля со звёздочкой <b>*</b> обязательны.</span></div>
  {groups.length>1&&<nav className="entity-form-step-nav" aria-label="Этапы заполнения формы">{groups.map((group,index)=>{
   const ready=!missingJourneyField(group,v);
   const previousReady=!missingJourneyField(groups.slice(0,index).flat(),v);
   return <button key={index} type="button" className={'entity-form-step'+(index===activeStep?' is-active':'')+(ready?' is-complete':'')} aria-current={index===activeStep?'step':undefined} disabled={saving||!previousReady} onClick={()=>{setValidationError('');setStep(index)}}>
    <span>{index+1}</span><strong>Шаг {index+1}</strong><small>{!group.some(f=>f.required)?'Дополнительные поля':ready?'Обязательные поля заполнены':group.filter(f=>f.required).filter(f=>isJourneyFieldFilled(f,v[f.name])).length+' / '+group.filter(f=>f.required).length+' обязательных'}</small>
   </button>})}{hasReview&&<button type="button" className={'entity-form-step'+(onReview?' is-active':'')} aria-current={onReview?'step':undefined} disabled={saving||Boolean(missingJourneyField(fields,v))} onClick={()=>{setValidationError('');setStep(reviewStep)}}><span>{reviewStep+1}</span><strong>Проверка</strong><small>Перед сохранением</small></button>}</nav>}
  {groups.length>1&&<div className="entity-form-journey-progress"><span>Шаг {activeStep+1} из {groups.length+(hasReview?1:0)}</span><span>Обязательные: {required.done} из {required.total}</span><div className="entity-form-progress-track"><div role="progressbar" aria-label="Заполнение обязательных полей" aria-valuemin={0} aria-valuemax={required.total||1} aria-valuenow={required.done} style={{width:required.total?required.done/required.total*100+'%':'100%'}}/></div></div>}
  {onReview&&<section className="entity-form-review" aria-label="Проверка перед сохранением"><h3>Проверка перед сохранением</h3><p role="status">Проверьте данные. При необходимости вернитесь к нужному шагу — введённые значения сохранятся.</p><dl>{journeyReviewRows(fields,v).map(item=><div key={item.name}><dt>{item.label}</dt><dd>{reviewValue(item.name,item.value)}</dd></div>)}</dl></section>}
  <div className="entity-fields">{visible.map(f=><label key={f.name} className={f.type==='checkbox'?'checkbox-row field-wrapper':''}><span className="field-label">{f.type==='checkbox'?null:<>{f.label}{f.required&&<em>*</em>}</>}</span>{renderControl(f)}{lockedField(f)?<small id={lockedFieldId+f.name} className="field-help">{lockedField(f)?.help}</small>:f.type!=='checkbox'&&f.help&&<small className="field-help">{f.help}</small>}</label>)}</div>
  {validationError&&<div className="form-error" role="alert">{validationError}</div>}
  <div className="entity-form-actions">{groups.length>1&&activeStep>0&&<button type="button" className="secondary-button" disabled={saving} onClick={()=>{setValidationError('');setStep(activeStep-1)}}><ChevronLeft size={16}/>Назад</button>}<button type="submit" className="primary-button save-button" disabled={saving}>{saving?<><Loader2 className="spin" size={16}/>Сохраняем…</>:activeStep<groups.length-1?<><ChevronRight size={16}/>Продолжить</>:hasReview&&!onReview?<><ChevronRight size={16}/>Проверить данные</>:<><Check size={16}/>Сохранить изменения</>}</button></div>
 </form>
}

function clean(v:any){return Object.fromEntries(Object.entries(v).filter(([,x])=>x!==''&&x!==undefined))}
function getPath(o:any,path:string){return path.split('.').reduce((a,k)=>a?.[k],o)}
export function EntityDetailWorkspace({title,item,fields,columns,onClose,onEdit,onDelete,onDeleteLabel='Удалить',onOpen,extra,body,enumLabel,formatDate}:{title:string;item:any;fields?:Field[];columns?:{key:string;label:string}[];onClose:()=>void;onEdit?:()=>void;onDelete?:()=>Promise<void>|void;onDeleteLabel?:string;onOpen?:()=>void;extra?:React.ReactNode;body?:React.ReactNode;inline?:boolean;enumLabel:(v:any)=>string;formatDate:(v:string)=>string}){
 const defs=(fields?.length?fields.map(f=>({key:f.name,label:f.label})):columns??[]).filter((x,i,a)=>a.findIndex(y=>y.key===x.key)===i);
 const detailValue=(key:string)=>{
  const raw=getPath(item,key);
  if(raw==null||raw==='')return raw;
  if(key==='stageKind')return enumLabel(raw);
  return fields?.find(f=>f.name===key)?.readOnlyInEdit?.display(item)??raw;
 };
 const values=defs.map(d=>({label:d.label,value:detailValue(d.key),relation:relationForColumn(item,d.key)})).filter(x=>x.value!==undefined&&x.value!==null&&x.value!=='');
 return <section className="panel resource-editor-page"><div className="resource-editor-heading"><div><span className="eyebrow">USD · ПОДРОБНАЯ ИНФОРМАЦИЯ</span><h2>{item.name||item.lastName||item.email||title}</h2><p>{title}</p></div><div className="page-actions">{item.status&&<span className="badge">{enumLabel(item.status)}</span>}<button type="button" className="secondary-button" onClick={onClose}><ChevronLeft size={16}/>Назад</button></div></div>{body??<><div className="detail-grid">{values.length?values.map((x,i)=><div key={x.label+i}><span>{x.label}</span><strong>{x.relation?<AdminEntityLink {...x.relation}>{formatDetailValue(x.value,x.label,formatDate,enumLabel)}</AdminEntityLink>:formatDetailValue(x.value,x.label,formatDate,enumLabel)}</strong></div>):<div><span>Информация</span><strong>Нет данных для отображения</strong></div>}</div><AdminRelatedEntities item={item}/></>}{extra&&<div className="entity-detail-extra">{extra}</div>}<div className="detail-actions">{onOpen&&<button className="secondary-button" onClick={onOpen}><ChevronRight size={16}/>Открыть раздел</button>}{onEdit&&<button className="primary-button" onClick={onEdit}><Pencil size={16}/>Редактировать</button>}{onDelete&&<button className="danger-button" onClick={()=>void onDelete()}><Trash2 size={16}/>{onDeleteLabel}</button>}</div></section>
}
function formatDetailValue(v:any,label='',formatDate:(v:string)=>string,enumLabel:(v:any)=>string){if(typeof v==='boolean')return v?'Да':'Нет';if(typeof v==='number')return String(v);if(typeof v==='string'&&v.includes('T')&&!Number.isNaN(Date.parse(v)))return formatDate(v);if(typeof v==='object')return Array.isArray(v)?(v.length?JSON.stringify(v):'Нет данных'):JSON.stringify(v);if(label.toLowerCase().includes('статус')||label.toLowerCase().includes('роль'))return enumLabel(v);return String(v)}
export {clean};
