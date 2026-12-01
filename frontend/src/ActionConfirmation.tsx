import {useId,useLayoutEffect,useRef,type ReactNode} from 'react';
import {ActionError} from './ActionError';
import './action-confirmation.css';

export function ActionConfirmation({title,description,children,error,busy,confirmLabel,confirmDisabled,dark,onCancel,onConfirm,trigger}:{
 title:string;description:string;children?:ReactNode;error?:string;busy:boolean;
 confirmLabel:string;confirmDisabled?:boolean;dark?:boolean;trigger?:HTMLElement|null;
 onCancel:()=>void;onConfirm:()=>void;
}){
 const dialog=useRef<HTMLDialogElement>(null);
 const cancel=useRef<HTMLButtonElement>(null);
 const id=useId();

 useLayoutEffect(()=>{
  const node=dialog.current!;
  const previous=trigger??document.activeElement;
  node.showModal();
  cancel.current?.focus({preventScroll:true});
  return ()=>{
   node.close();
   if(previous instanceof HTMLElement&&previous.isConnected)previous.focus({preventScroll:true});
  };
 },[trigger]);

 return <dialog ref={dialog} className={'usd-action-confirmation'+(dark?' is-dark':'')} role="alertdialog"
  aria-labelledby={id+'-title'} aria-describedby={id+'-description'} aria-busy={busy}
  onCancel={event=>{event.preventDefault();if(!busy)onCancel()}}>
  <h2 id={id+'-title'}>{title}</h2>
  <p id={id+'-description'}>{description}</p>
  {children}
  <ActionError message={error??''}/>
  <div className="usd-action-confirmation-buttons">
   <button ref={cancel} type="button" className="secondary-button" disabled={busy} onClick={onCancel}>Отмена</button>
   <button type="button" className="danger-button" disabled={busy||confirmDisabled} onClick={onConfirm}>{confirmLabel}</button>
  </div>
 </dialog>;
}
