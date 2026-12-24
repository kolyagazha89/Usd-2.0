import {useState} from 'react';
import {Link,PublicReadError} from '../public/PremiumUI';
import {journalCarPath,journalDate,journalLink,type PublicEntry,useJournalPage} from './journal-api';
import GarageFollow from './GarageFollow';
import './garage-journal.css';
import './public-reading-navigation.css';

export default function PublicGarageJournal({carId,accountId}:{carId:string;accountId?:string}){
 const [page,setPage]=useState(0);
 const {data,error,refresh}=useJournalPage<PublicEntry>(journalCarPath(carId)+'/public?page='+page);
 const missing=(error as {status?:number}|null)?.status===404;
 if(error&&!missing)return <section className="p-section garage-journal" aria-label="Бортжурнал автомобиля">
  <PublicReadError retry={refresh} retryLabel="Повторить">Не удалось загрузить бортжурнал.</PublicReadError>
 </section>;
 if(!data?.enabled)return null;
 return <section className="p-section garage-journal public-garage-journal" aria-label="Бортжурнал автомобиля">
  <div className="garage-journal-heading garage-reader-heading">
   <div><h2>Бортжурнал</h2><p>История сборки от владельца машины.</p></div>
   <GarageFollow carId={carId} accountId={accountId}/>
  </div>
  {!data.items.length&&<p>Записей пока нет. Подпишись, чтобы не пропустить первую.</p>}
  <div className="garage-journal-list">{data.items.map(entry=><article className="u-panel" key={entry.id}>
   <small>{journalDate(entry.publishedAt)}</small>
   <h3><Link to={journalLink(carId,entry.id)}>{entry.title}</Link></h3>
   {entry.body&&<p className="garage-article-excerpt">{entry.body}</p>}
   <Link className="u-text-link" to={journalLink(carId,entry.id)}>Читать статью</Link>
  </article>)}</div>
  {(page>0||data.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы бортжурнала">
   <button type="button" className="u-btn u-quiet" disabled={!page} onClick={()=>setPage(page-1)}>Назад</button>
   <button type="button" className="u-btn u-quiet" disabled={!data.hasMore} onClick={()=>setPage(page+1)}>Дальше</button>
  </nav>}
 </section>;
}
