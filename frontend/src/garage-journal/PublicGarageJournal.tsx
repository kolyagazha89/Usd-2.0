import {useState} from 'react';
import {Button,Link} from '../public/PremiumUI';
import {journalCarPath,journalDate,journalLink,type PublicEntry,useJournalPage} from './journal-api';
import GarageDiscussion from './GarageDiscussion';
import GarageFollow from './GarageFollow';
import ArticleBody from './ArticleBody';
import './garage-journal.css';

export default function PublicGarageJournal({carId,entryId,accountId}:{carId:string;entryId?:string;accountId?:string}){
 const [page,setPage]=useState(0);
 const {data,error}=useJournalPage<PublicEntry>(journalCarPath(carId)+'/public'+(entryId?'/'+encodeURIComponent(entryId):'?page='+page));
 if(entryId&&error)return <section className="p-section" aria-label="Бортжурнал автомобиля"><h2>Статья недоступна</h2><Button quiet to={'/cars/'+encodeURIComponent(carId)}>К бортжурналу</Button></section>;
 if(!data?.enabled)return null;
 return <section className="p-section garage-journal public-garage-journal" aria-label="Бортжурнал автомобиля">
  <div className="garage-journal-heading garage-reader-heading">
   {entryId?<Link className="u-back" to={'/cars/'+encodeURIComponent(carId)}>Все статьи машины</Link>:<div><h2>Бортжурнал</h2><p>История сборки от владельца машины.</p></div>}
   <GarageFollow key={JSON.stringify([accountId,carId,entryId])} carId={carId} entryId={entryId} accountId={accountId}/>
  </div>
  {!entryId&&!data.items.length&&<p>Записей пока нет. Подпишись, чтобы не пропустить первую.</p>}
  <div className="garage-journal-list">{data.items.map(entry=><article className="u-panel" key={entry.id}>
   <small>{journalDate(entry.publishedAt)}</small>
   {entryId?<><h2>{entry.title}</h2><ArticleBody blocks={entry.blocks} body={entry.body}/></>:
    <><h3><Link to={journalLink(carId,entry.id)}>{entry.title}</Link></h3>{entry.body&&<p className="garage-article-excerpt">{entry.body}</p>}<Link className="u-text-link" to={journalLink(carId,entry.id)}>Читать статью</Link></>}
  </article>)}</div>
  {entryId&&data.items.length>0&&<GarageDiscussion key={JSON.stringify([accountId,entryId])} carId={carId} entryId={entryId} accountId={accountId}/>}
  {!entryId&&(page>0||data.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы бортжурнала">
   <button type="button" className="u-btn u-quiet" disabled={!page} onClick={()=>setPage(page-1)}>Назад</button>
   <button type="button" className="u-btn u-quiet" disabled={!data.hasMore} onClick={()=>setPage(page+1)}>Дальше</button>
  </nav>}
 </section>;
}
