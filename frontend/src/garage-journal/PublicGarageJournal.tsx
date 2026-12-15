import {useState} from 'react';
import {Button,Link,PublicReadError} from '../public/PremiumUI';
import {journalCarPath,journalDate,journalLink,type PublicEntry,useJournalPage} from './journal-api';
import GarageDiscussion from './GarageDiscussion';
import GarageFollow from './GarageFollow';
import ArticleBody from './ArticleBody';
import './garage-journal.css';

export default function PublicGarageJournal({carId,entryId,accountId,carLabel,feedHref='/news?feed=garage'}:{carId:string;entryId?:string;accountId?:string;carLabel?:string;feedHref?:string}){
 const [page,setPage]=useState(0);
 const {data,error,refresh}=useJournalPage<PublicEntry>(journalCarPath(carId)+'/public'+(entryId?'/'+encodeURIComponent(entryId):'?page='+page));
 const carPath='/cars/'+encodeURIComponent(carId);
 const missing=(error as {status?:number}|null)?.status===404;
 const backToFeed=<Link className="u-btn u-quiet" to={feedHref}>В ленту бортжурналов</Link>;
 if(entryId&&(missing||data&&(!data.enabled||!data.items.length)))return <section className="p-section garage-journal" aria-label="Бортжурнал автомобиля">
  <h2>Статья недоступна</h2><p>Запись могла быть снята с публикации или закрыта владельцем.</p>
  <div className="garage-journal-actions"><Button quiet to={carPath}>К автомобилю</Button>{backToFeed}</div>
 </section>;
 if(error&&!missing)return <section className="p-section garage-journal" aria-label="Бортжурнал автомобиля">
  <PublicReadError retry={refresh} retryLabel="Повторить">{entryId?'Не удалось загрузить статью.':'Не удалось загрузить бортжурнал.'}</PublicReadError>
  {entryId&&backToFeed}
 </section>;
 if(entryId&&!data)return <p className="p-section" role="status">Загружаем статью…</p>;
 if(!data?.enabled)return null;
 return <section className="p-section garage-journal public-garage-journal" aria-label="Бортжурнал автомобиля">
  <div className="garage-journal-heading garage-reader-heading">
   {entryId?<nav className="garage-journal-actions" aria-label="Навигация по бортжурналу">
    {backToFeed}<Link className="u-btn u-quiet" to={carPath+'?view=journal'}>Все статьи машины</Link>
   </nav>:<div><h2>Бортжурнал</h2><p>История сборки от владельца машины.</p></div>}
   <GarageFollow key={JSON.stringify([accountId,carId,entryId])} carId={carId} entryId={entryId} accountId={accountId}/>
  </div>
  {!entryId&&!data.items.length&&<p>Записей пока нет. Подпишись, чтобы не пропустить первую.</p>}
  <div className="garage-journal-list">{data.items.map(entry=><article className="u-panel" key={entry.id}>
   <small>{entryId&&carLabel?<>{carLabel} · </>:null}{journalDate(entry.publishedAt)}</small>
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
