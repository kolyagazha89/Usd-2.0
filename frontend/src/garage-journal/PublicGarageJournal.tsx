import {useState} from 'react';
import {journalCarPath,journalDate,type PublicEntry,useJournalPage} from './journal-api';
import './garage-journal.css';

export default function PublicGarageJournal({carId}:{carId:string}){
 const [page,setPage]=useState(0);
 const {data}=useJournalPage<PublicEntry>(journalCarPath(carId)+'/public?page='+page);
 if(!data?.enabled||(!data.items.length&&!page))return null;
 return <section className="p-section garage-journal public-garage-journal" aria-label="Бортжурнал автомобиля">
  <h2>Бортжурнал</h2><p>История сборки от владельца машины. Это не официальные результаты соревнований.</p>
  <ul className="garage-journal-list">{data.items.map(entry=><li className="u-panel" key={entry.id}>
   <small>{journalDate(entry.publishedAt)}</small><h3>{entry.title}</h3><p className="garage-journal-text">{entry.body}</p>
  </li>)}</ul>
  {(page>0||data.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы бортжурнала">
   <button type="button" className="u-btn u-quiet" disabled={!page} onClick={()=>setPage(page-1)}>Назад</button>
   <button type="button" className="u-btn u-quiet" disabled={!data.hasMore} onClick={()=>setPage(page+1)}>Дальше</button>
  </nav>}
 </section>;
}
