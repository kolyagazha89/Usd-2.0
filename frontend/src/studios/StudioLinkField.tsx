import {useId} from 'react';

const linkCopy={
 contact:{
  label:'Ссылка для связи со студией',
  hint:'Сайт, страница ВКонтакте или Telegram. Вставьте полную ссылку, начиная с https://. После публикации по ней смогут перейти клиенты.',
  example:'https://vk.com/ваша_студия',
 },
 portfolio:{
  label:'Ссылка на примеры работ',
  hint:'Необязательно. Подойдёт ссылка на альбом, страницу с работами или сайт. Ссылка должна начинаться с https://.',
  example:'https://',
 },
} as const;

export function StudioLinkField({kind,value,onChange,disabled,name,error}:{kind:keyof typeof linkCopy;value:string;onChange:(value:string)=>void;disabled?:boolean;name?:string;error?:string}){
 const hintId=useId(),copy=linkCopy[kind];
 return <div className="usd-studio-field">
  <label>{copy.label}<input type="url" pattern="[Hh][Tt][Tt][Pp][Ss]://.+" title="Ссылка должна начинаться с https://" inputMode="url" autoCapitalize="none" spellCheck={false} name={name} aria-invalid={error?true:undefined} aria-describedby={error?hintId+' '+hintId+'-error':hintId}
   placeholder={copy.example} maxLength={500} required={kind==='contact'} disabled={disabled}
   value={value} onChange={event=>onChange(event.target.value)}/></label>
  <small id={hintId}>{copy.hint}</small>{error&&<small id={hintId+'-error'} role="alert">{error}</small>}
 </div>;
}
