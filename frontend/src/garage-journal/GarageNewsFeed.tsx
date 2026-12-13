import {useState,type ReactNode} from 'react';
import {Link} from '../public/PremiumUI';
import {journalDate,journalLink,type FeedEntry,useJournalPage} from './journal-api';
import {JournalPhoto} from './ArticleBody';
import './garage-journal.css';

export default function GarageNewsFeed({showGarage,official}:{showGarage:boolean;official:ReactNode}){
 const [page,setPage]=useState(0);
 const {data,error,refresh}=useJournalPage<FeedEntry>('/garage-journal/public/feed?page='+page);
 return <>
  {(data?.enabled||showGarage)&&<nav className="garage-journal-actions garage-news-tabs" aria-label="Ленты USD">
   <Link className={'u-btn '+(!showGarage?'u-primary':'u-quiet')} aria-current={!showGarage?'page':undefined} to="/news">Новости USD</Link>
   <Link className={'u-btn '+(showGarage?'u-primary':'u-quiet')} aria-current={showGarage?'page':undefined} to="/news?feed=garage">Бортжурналы</Link>
  </nav>}
  {!showGarage?official:<section className="p-section garage-news" aria-label="Лента бортжурналов">
   <h2>Истории из гаражей</h2><p>Новые сборки и доработки от владельцев машин.</p>
   {!data&&!error&&<p role="status">Загружаем статьи…</p>}
   {Boolean(error)&&<p role="alert">Не удалось загрузить ленту. <button className="u-btn u-quiet" onClick={refresh}>Повторить</button></p>}
   {data?.items.length===0&&<p>Опубликованных статей пока нет.</p>}
   <div className="garage-news-grid">{data?.items.map(story=><article className="u-panel garage-news-card" key={story.id}>
    {story.cover&&<JournalPhoto block={story.cover}/>}
    <div><small>{story.car.brand} {story.car.model} · {journalDate(story.publishedAt)}</small>
     <h3><Link to={journalLink(story.car.id,story.id)}>{story.title}</Link></h3>
     {story.description&&<p>{story.description}</p>}
     <Link className="u-text-link" to={journalLink(story.car.id,story.id)}>Читать статью</Link></div>
   </article>)}</div>
   {(page>0||data?.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы ленты">
    <button type="button" className="u-btn u-quiet" disabled={!page} onClick={()=>setPage(page-1)}>Назад</button>
    <button type="button" className="u-btn u-quiet" disabled={!data?.hasMore} onClick={()=>setPage(page+1)}>Дальше</button>
   </nav>}
  </section>}
 </>;
}
