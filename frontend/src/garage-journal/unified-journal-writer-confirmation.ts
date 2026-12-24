import type {JournalWriterIdentity} from './unified-journal-writer-model';

const confirmedAge=24*60*60*1000;
const confirmationKey=({accountId,carId}:JournalWriterIdentity)=>'usd-unified-journal-confirmed:'+JSON.stringify([accountId,carId]);
export function rememberUnifiedWriter(scope:JournalWriterIdentity,enabled:boolean){
 try{
  if(enabled)window.sessionStorage.setItem(confirmationKey(scope),String(Date.now()));
  else window.sessionStorage.removeItem(confirmationKey(scope));
 }catch{/* Offline support is optional. */}
}
export function confirmedUnifiedWriter(scope:JournalWriterIdentity){
 try{
  const time=Number(window.sessionStorage.getItem(confirmationKey(scope))),age=Date.now()-time;
  return time>0&&age>=0&&age<=confirmedAge;
 }catch{return false}
}
