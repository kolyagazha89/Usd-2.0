import type {ReactNode} from 'react';
import './operation-segments.css';
type Segment<K extends string>={key:K;label:string;icon?:ReactNode;detail?:string};
export function OperationSegments<K extends string>({name,items,active,onChange,locked=false,idPrefix}:{name:string;items:Segment<K>[];active:K;onChange:(key:K)=>void;locked?:boolean;idPrefix:string}){
 return <><div className="usd-operation-segments" role="group" aria-label={name}>{items.map(item=><button key={item.key} type="button" className={'usd-operation-segment'+(active===item.key?' is-active':'')} aria-pressed={active===item.key} aria-controls={idPrefix+'-'+item.key} disabled={locked&&active!==item.key} onClick={()=>{if(!locked&&active!==item.key)onChange(item.key)}}>{item.icon&&<span className="usd-operation-icon" aria-hidden>{item.icon}</span>}<span className="usd-operation-label">{item.label}{item.detail&&<small>{item.detail}</small>}</span></button>)}</div>{locked&&<p className="usd-operation-lock" role="status">Операция выполняется или ожидает сверки. Переключение доступно после подтверждения.</p>}</>
}
/** Never conditionally unmount an operation panel merely to switch views. */
export function OperationPane({id,active,children}:{id:string;active:boolean;children:ReactNode}){
 return <div id={id} className="usd-operation-pane" hidden={!active} inert={!active}>{children}</div>
}
