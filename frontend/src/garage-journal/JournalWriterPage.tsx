import {lazy,Suspense,useEffect,useState} from 'react';
import {apiGet,type User} from '../api';
import {isVenueLan} from '../venue-runtime';
import {journalCarPath,type JournalEntry,type JournalPage,type JournalWriterSeed} from './journal-api';
import MemberGarageJournal from './MemberGarageJournal';
import JournalWriterBack from './JournalWriterBack';
import {confirmedUnifiedWriter,rememberUnifiedWriter} from './unified-journal-writer-confirmation';
import './journal-writer.css';
import type {parseJournalWriter} from './journal-writer-route';

const UnifiedJournalWriterPage=lazy(()=>import('./UnifiedJournalWriterPage'));
type WriterPermission=JournalPage<JournalEntry>&{unifiedEditor?:boolean};
type Props={sessionExpired:boolean;seed?:JournalWriterSeed;target:NonNullable<ReturnType<typeof parseJournalWriter>>;user:User;close:(notice?:string)=>void};
function ResolveWriter({target,user,close,seed,sessionExpired}:Props){
 const scope={accountId:user.id,carId:target.carId,entryId:target.entryId};
 const [state,setState]=useState<{permission?:WriterPermission;offline?:true;failed?:true}>(()=>seed?
  {permission:{...seed.capabilities,items:[],hasMore:false}}:{});
 const [attempt,retry]=useState(0);
 useEffect(()=>{
  if(sessionExpired)return;
  let active=true;
  const author={accountId:user.id,carId:target.carId,entryId:target.entryId};
  if(seed&&attempt===0){
   rememberUnifiedWriter(author,seed.capabilities.enabled&&seed.capabilities.unifiedEditor===true);
   return;
  }
  apiGet<WriterPermission>(journalCarPath(target.carId)+'/mine?page=0').then(permission=>{
   if(!active)return;
   const enabled=permission.enabled&&permission.unifiedEditor===true;
   rememberUnifiedWriter(author,enabled);
   if(!enabled){
    // If a mounted rich draft lost access while reconnecting, keep its local
    // manuscript in the same component instead of switching writers mid-edit.
    setState(current=>current.offline?current:{permission});
   }else setState({permission});
  }).catch((error:unknown)=>{
   if(!active)return;
   const status=(error as {status?:number}|null)?.status;
   if(user.role==='PARTICIPANT'&&(status===undefined||status>=500)&&confirmedUnifiedWriter(author)){
    setState({offline:true,permission:{enabled:true,unifiedEditor:true,items:[],hasMore:false}});
   }else{
    if(status===401||status===403||status===404)rememberUnifiedWriter(author,false);
    setState(current=>current.offline?current:{failed:true});
   }
  });
  return()=>{active=false};
 },[user.id,user.role,target.carId,target.entryId,attempt,seed,sessionExpired]);
 useEffect(()=>{
  if(!state.offline||sessionExpired)return;
  const online=()=>retry(x=>x+1);
  window.addEventListener('online',online);return()=>window.removeEventListener('online',online);
 },[state.offline,sessionExpired]);
 const loading=<><header className="journal-writer-header"><JournalWriterBack close={()=>close()}/></header>
  <p className="journal-writer-state" role="status">Открываем редактор…</p></>;
 if(state.failed)return <><header className="journal-writer-header"><JournalWriterBack close={()=>close()}/></header>
  <section className="journal-writer-state" role="alert"><h1>Не удалось открыть редактор</h1>
   <p>Проверьте подключение и повторите попытку.</p>
   <button type="button" className="secondary-button" onClick={()=>{setState({});retry(n=>n+1)}}>Повторить</button>
  </section></>;
 const permission=state.permission;
 if(!permission)return loading;
 if(permission.enabled&&permission.unifiedEditor===true&&user.role==='PARTICIPANT')return <Suspense fallback={loading}>
  <UnifiedJournalWriterPage scope={scope} permission={permission} offlineCapability={state.offline}
   onVerifyCapability={()=>retry(n=>n+1)} sessionExpired={sessionExpired} close={close}/>
 </Suspense>;
 return <MemberGarageJournal key={user.id} carId={target.carId} accountId={user.role==='PARTICIPANT'?user.id:undefined}
  writer={{entryId:target.entryId,close,seed,sessionExpired,verifiedPermission:seed?undefined:permission}}/>;
}
export function JournalWriterPage(props:Props){
 const {target,user,close}=props;
 return <div className="participant-portal usd-member journal-writer"><main className="journal-writer-main">
  {!target.valid||isVenueLan()?<section className="journal-writer-state" aria-labelledby="journal-writer-unavailable">
   <h1 id="journal-writer-unavailable">Редактор недоступен</h1><p>{isVenueLan()?'Бортжурнал можно редактировать только на основном сайте USD.':'Проверьте ссылку или откройте Бортжурнал из Гаража.'}</p>
   <button type="button" className="secondary-button" onClick={()=>close()}>К списку статей</button>
  </section>:<ResolveWriter key={user.id+':'+target.carId+':'+target.entryId} {...props}/>}
 </main></div>;
}
