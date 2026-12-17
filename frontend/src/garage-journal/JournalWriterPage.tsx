import type {User} from '../api';
import {isVenueLan} from '../venue-runtime';
import type {JournalWriterSeed} from './journal-api';
import MemberGarageJournal from './MemberGarageJournal';
import './journal-writer.css';
import type {parseJournalWriter} from './journal-writer-route';

export function JournalWriterPage({target,user,close,seed,sessionExpired}:{sessionExpired:boolean;seed?:JournalWriterSeed;target:NonNullable<ReturnType<typeof parseJournalWriter>>;user:User;close:(notice?:string)=>void}){
 return <div className="participant-portal usd-member journal-writer"><main className="journal-writer-main">
  {!target.valid||isVenueLan()?<section className="journal-writer-state" aria-labelledby="journal-writer-unavailable">
   <h1 id="journal-writer-unavailable">Редактор недоступен</h1><p>{isVenueLan()?'Бортжурнал можно редактировать только на основном сайте USD.':'Проверьте ссылку или откройте Бортжурнал из Гаража.'}</p>
   <button type="button" className="secondary-button" onClick={()=>close()}>К списку статей</button>
  </section>:<MemberGarageJournal key={user.id} carId={target.carId} accountId={user.role==='PARTICIPANT'?user.id:undefined} writer={{entryId:target.entryId,close,seed,sessionExpired}}/>}
 </main></div>;
}
