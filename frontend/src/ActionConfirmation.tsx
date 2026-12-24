import {useId,useLayoutEffect,useRef,type ReactNode} from 'react';
import {ActionError} from './ActionError';
import './action-confirmation.css';

export function ActionConfirmation({title,description,children,error,busy,confirmLabel,confirmDisabled,dark,onCancel,onConfirm,trigger}:{
 title:string;description:string;children?:ReactNode;error?:string;busy:boolean;
 confirmLabel:string;confirmDisabled?:boolean;dark?:boolean;trigger?:HTMLElement|null;
 onCancel:()=>void;onConfirm:()=>void;
}){
 const panel=useRef<HTMLDivElement>(null);
 const cancel=useRef<HTMLButtonElement>(null);
 const id=useId();

 useLayoutEffect(()=>{
  cancel.current?.focus({preventScroll:true});
  panel.current?.scrollIntoView?.({block:'nearest',behavior:'instant'});
 },[trigger]);

 function dismiss(){
  onCancel();
  trigger?.focus({preventScroll:true});
 }

 return <div ref={panel} className={'usd-action-confirmation'+(dark?' is-dark':'')} role="group"
  aria-labelledby={id+'-title'} aria-describedby={id+'-description'} aria-busy={busy}
  onKeyDown={event=>{if(event.key==='Escape'&&!busy){event.stopPropagation();event.preventDefault();dismiss()}}}>
  <strong id={id+'-title'}>{title}</strong>
  <p id={id+'-description'}>{description}</p>
  {children}
  <ActionError message={error??''} reveal/>
  <div className="usd-action-confirmation-buttons">
   <button ref={cancel} type="button" className="secondary-button" disabled={busy} onClick={dismiss}>Отмена</button>
   <button type="button" className="danger-button" disabled={busy||confirmDisabled} onClick={onConfirm}>{confirmLabel}</button>
  </div>
 </div>;
}
