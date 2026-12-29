import {newWikiEditorial,wikiTopics,type WikiEditorial,type WikiSource} from './wiki-model';

export function WikiEditorialFields({value,onChange,locked=false}:{value:WikiEditorial|null;onChange:(value:WikiEditorial|null)=>void;locked?:boolean}){
 function sourceAt(index:number,part:Partial<WikiSource>){
  if(value)onChange({...value,sources:value.sources.map((row,i)=>i===index?{...row,...part}:row)});
 }
 return <>
  {!locked&&<label>Раздел публикации<select value={value?'wiki':'news'} onChange={event=>onChange(event.target.value==='wiki'?newWikiEditorial():null)}>
   <option value="news">Новости USD</option><option value="wiki">База знаний</option>
  </select></label>}
  {value&&<div className="settings-field-wide panel" aria-label="Данные статьи базы знаний">
   <h3>Редакционные данные</h3><p className="settings-help">Для публикации нужны текст, автор, дата последней проверки и хотя бы один источник. Черновик можно сохранить пустым.</p>
   <div className="settings-form-grid">
    <label>Тема<select value={value.topic} onChange={event=>onChange({...value,topic:event.target.value as WikiEditorial['topic']})}>
     {Object.entries(wikiTopics).map(([id,title])=><option key={id} value={id}>{title}</option>)}
    </select></label>
    <label>Имя автора для сайта<input value={value.author} maxLength={100} onChange={event=>onChange({...value,author:event.target.value})}/></label>
    <label>Дата проверки редакцией<input type="date" value={value.reviewedOn} onChange={event=>onChange({...value,reviewedOn:event.target.value})}/></label>
   </div>
   {value.sources.map((source,index)=><div key={index} className="settings-form-grid">
    <label>Название источника {index+1}<input value={source.label} maxLength={120} onChange={event=>sourceAt(index,{label:event.target.value})}/></label>
    <label>HTTPS-ссылка {index+1}<input type="url" value={source.href} maxLength={2048} onChange={event=>sourceAt(index,{href:event.target.value})}/></label>
    {value.sources.length>1&&<button type="button" className="secondary-button compact" onClick={()=>onChange({...value,sources:value.sources.filter((_,i)=>i!==index)})}>Убрать источник {index+1}</button>}
   </div>)}
   {value.sources.length<5&&<button type="button" className="secondary-button compact" onClick={()=>onChange({...value,sources:[...value.sources,{label:'',href:''}]})}>Добавить источник</button>}
  </div>}
 </>;
}
