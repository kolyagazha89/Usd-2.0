import {useEffect,useRef} from 'react';
import {AlertTriangle} from 'lucide-react';
import './action-error.css';

/** Keep validation and API feedback in the same action group as its button. */
export function ActionError({message,reveal=false}:{message:string;reveal?:boolean}){
 const alert=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  if(reveal&&message)alert.current?.scrollIntoView?.({block:'nearest',behavior:'instant'});
 },[message,reveal]);
 return message?<div ref={alert} className="form-error action-error" role="alert"><AlertTriangle size={16} aria-hidden="true"/><span>{message}</span></div>:null;
}
