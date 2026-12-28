import FollowedTeamNews from './FollowedTeamNews';
import {ArrowUpRight} from 'lucide-react';
import {useEffect,useState,type ReactNode} from 'react';
import {Link} from '../public/PremiumUI';
import {garageFeedLink,garageFollowingLink,journalDate,journalFromFeed,type FeedEntry,useJournalPage} from './journal-api';
import {JournalPhoto} from './ArticleBody';
import './garage-journal.css';
import './public-reading-navigation.css';

function FollowedCars(){
 const [open,setOpen]=useState(false),[page,setPage]=useState(0);
 const {data,error,refresh}=useJournalPage<FeedEntry['car']>(open?'/garage-journal/feed/following/cars?page='+page:'');
 return <section className="u-panel garage-followed-cars" aria-label="Машины в подписках">
  <button type="button" className="u-btn u-quiet" aria-expanded={open} aria-controls="garage-followed-cars"
   onClick={()=>setOpen(!open)}>{open?'Скрыть машины':'Машины в подписках'}</button>
  <div id="garage-followed-cars" hidden={!open}>
   {!data&&!error&&<p role="status">Загружаем машины…</p>}
   {Boolean(error)&&<p role="alert">Не удалось загрузить машины. <button type="button" className="u-btn u-quiet" onClick={refresh}>Повторить</button></p>}
   {data?.items.length===0&&!page&&<p>Пока нет открытых машин в подписках.</p>}
   {Boolean(data?.items.length)&&<ul className="garage-followed-list">{data?.items.map(car=><li key={car.id}>
    <Link className="u-btn u-quiet" to={'/cars/'+encodeURIComponent(car.id)}>{car.brand} {car.model}</Link>
   </li>)}</ul>}
   {(page>0||data?.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы списка машин">
    <button type="button" className="u-btn u-quiet" disabled={!page} onClick={()=>setPage(page-1)}>Назад</button>
    <button type="button" className="u-btn u-quiet" disabled={!data?.hasMore} onClick={()=>setPage(page+1)}>Дальше</button>
   </nav>}
  </div>
 </section>;
}

export default function GarageNewsFeed({showGarage,following,accountId,official,showWiki=false,wikiEnabled=true,page=0}:{showGarage:boolean;following:boolean;accountId?:string;official:ReactNode;showWiki?:boolean;wikiEnabled?:boolean;page?:number}){
 const signedOut=following&&!accountId;
 const feedPath=following?'/garage-journal/feed/following':'/garage-journal/public/feed';
 const {data,error,refresh}=useJournalPage<FeedEntry>(signedOut?'':feedPath+'?page='+page);
 // Preserve a confirmed tab during destination changes, not across failures or accounts.
 const [knownGarage,setKnownGarage]=useState(false);
 useEffect(()=>{if(data)setKnownGarage(data.enabled===true);else if(error)setKnownGarage(false)},[data,error]);
 const garageVisible=showGarage||Boolean(data?.enabled??(!error&&knownGarage));
 return <>
  <nav className="garage-journal-actions garage-news-tabs" aria-label="Ленты USD">
   <Link aria-current={!showGarage&&!showWiki?'page':undefined} to="/news">Новости USD</Link>
   {garageVisible&&<Link aria-current={showGarage?'page':undefined} to="/news?feed=garage">Бортжурналы</Link>}
   {wikiEnabled&&<Link aria-current={showWiki?'page':undefined} to="/news?feed=wiki">База знаний</Link>}
  </nav>
  {!showGarage?official:<section className="p-section garage-news" aria-label="Лента бортжурналов">
   <div className="garage-journal-heading garage-reader-heading">
    <div><h2>{following?'Мои подписки':'Истории из гаражей'}</h2><p>{following?'Статьи из гаражей, подписки на спортсменов и новости команд.':'Новые сборки и доработки от владельцев машин.'}</p></div>
    <nav className="garage-journal-actions garage-feed-filter" aria-label="Показать бортжурналы">
     <Link aria-current={!following?'page':undefined} to="/news?feed=garage">Все статьи</Link>
     <Link aria-current={following?'page':undefined} to={garageFollowingLink}>Мои подписки</Link>
    </nav>
   </div>
   {signedOut&&<div className="u-panel garage-feed-empty"><p>Войди, чтобы читать статьи машин, на которые ты подписан.</p><Link className="u-btn u-primary" to={'/login?next='+encodeURIComponent(garageFollowingLink)}>Войти в USD</Link></div>}
   {following&&data?.enabled&&<FollowedCars/>}
   {!signedOut&&!data&&!error&&<p role="status">Загружаем статьи…</p>}
   {Boolean(error)&&<p role="alert">Не удалось загрузить ленту. <button className="u-btn u-quiet" onClick={refresh}>Повторить</button></p>}
   {data?.items.length===0&&<div className="u-panel garage-feed-empty">
    <p>{!data.enabled?'Бортжурналы пока недоступны.':following?'В подписках пока нет опубликованных статей.':'Опубликованных статей пока нет.'}</p>
    {following&&data.enabled&&<Link className="u-btn u-quiet" to="/news?feed=garage">Найти интересные машины</Link>}
   </div>}
   <div className="garage-news-grid">{data?.items.map(story=><article className="u-panel garage-news-card" key={story.id}>
    {story.cover&&<div className="garage-news-cover"><JournalPhoto block={{...story.cover,caption:''}}/></div>}
    <div><small><Link className="u-text-link" to={'/cars/'+encodeURIComponent(story.car.id)}>{story.car.brand} {story.car.model}</Link> · {journalDate(story.publishedAt)}</small>
     <h3><Link to={journalFromFeed(story.car.id,story.id,following,page)}>{story.title}</Link></h3>
     {story.description&&<p>{story.description}</p>}
     <Link className="u-text-link" to={journalFromFeed(story.car.id,story.id,following,page)}>Читать статью <ArrowUpRight size={14} aria-hidden/></Link></div>
   </article>)}</div>
   {(page>0||data?.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы ленты">
    {page>0&&<Link className="u-btn u-quiet" to={garageFeedLink(following,page-1)}>Назад</Link>}
    {data?.hasMore&&<Link className="u-btn u-quiet" to={garageFeedLink(following,page+1)}>Дальше</Link>}
   </nav>}
  </section>}
  {showGarage&&following&&accountId&&<FollowedTeamNews key={accountId}/>}
 </>;
}
