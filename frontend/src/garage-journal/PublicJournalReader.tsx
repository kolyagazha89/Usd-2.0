import {ArrowLeft} from 'lucide-react';
import {Link,PublicReadError} from '../public/PremiumUI';
import {garageFeedLink,journalCarPath,journalDate,type PublicEntry,useJournalPage} from './journal-api';
import GarageDiscussion from './GarageDiscussion';
import GarageFollow from './GarageFollow';
import JournalStory from './JournalStory';
import './garage-journal.css';

export type JournalReturn={href:string;label:string};

export default function PublicJournalReader({carId,entryId,accountId,carLabel,feedReturn,ownerHref}:{
 carId:string;entryId:string;accountId?:string;carLabel:string;feedReturn?:JournalReturn;ownerHref?:string;
}){
 const {data,error,refresh}=useJournalPage<PublicEntry>(journalCarPath(carId)+'/public/'+encodeURIComponent(entryId)+'?format=2');
 const carPath='/cars/'+encodeURIComponent(carId),journalPath=carPath+'?view=journal';
 const back=feedReturn??{href:journalPath,label:'Все статьи машины'};
 const entry=data?.enabled?data.items[0]:null;
 const missing=(error as {status?:number}|null)?.status===404||data&&!entry;
 const related=<nav className="garage-story-nav" aria-label="Другие страницы бортжурнала">
  {feedReturn?<Link className="u-text-link" to={journalPath}>Все статьи машины</Link>:
   <Link className="u-text-link" to={garageFeedLink(false)}>В ленту бортжурналов</Link>}
  <Link className="u-text-link" to={carPath}>Паспорт автомобиля</Link>
  {ownerHref&&<Link className="u-text-link" to={ownerHref}>Гараж участника</Link>}
 </nav>;
 return <section className="garage-story-reader" aria-label="Бортжурнал автомобиля">
  <Link className="u-back" to={back.href}><ArrowLeft size={16} aria-hidden/>{back.label}</Link>
  {missing?<><h1>Статья недоступна</h1><p>Запись могла быть снята с публикации или закрыта владельцем.</p>{related}</>:
   error?<><PublicReadError retry={refresh} retryLabel="Повторить">Не удалось загрузить статью.</PublicReadError>{related}</>:
   !entry?<p role="status">Загружаем статью…</p>:
   <><JournalStory title={entry.title} blocks={entry.blocks} body={entry.body} articleFormat={entry.articleFormat} byline={<p className="garage-story-byline">
    {carLabel}{entry.publishedAt&&<> · <time dateTime={entry.publishedAt}>{journalDate(entry.publishedAt)}</time></>}
   </p>}/>
    <footer className="garage-story-footer">
     {related}
     <GarageFollow key={JSON.stringify([accountId,carId,entryId])} carId={carId} entryId={entryId} accountId={accountId}/>
    </footer>
    <GarageDiscussion key={JSON.stringify([accountId,entryId])} carId={carId} entryId={entryId} accountId={accountId}/>
   </>}
 </section>;
}
