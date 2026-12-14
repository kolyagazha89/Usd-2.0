import {useState} from 'react';
import {Link} from '../public/PremiumUI';
import {journalDate,useJournalPage} from './journal-api';

type TeamPost={id:string;title:string;kind:string;excerpt:string;publishedAt:string;team:{id:string;name:string}};
export default function FollowedTeamNews(){
 const [page,setPage]=useState(0);
 const {data,error,refresh}=useJournalPage<TeamPost>('/garage-journal/feed/following/teams?page='+page);
 if(data?.enabled===false)return null;
 return <section className="p-section" aria-label="Новости команд в подписках">
  <h2>Новости команд</h2>
  {!data&&!error&&<p role="status">Загружаем новости команд…</p>}
  {Boolean(error)&&<p role="alert">Не удалось загрузить новости команд. <button className="u-btn u-quiet" onClick={refresh}>Повторить</button></p>}
  {data?.items.length===0&&!page&&<p>Пока нет новостей от команд из ваших подписок. <Link className="u-text-link" to="/teams">Открыть команды</Link></p>}
  <div className="garage-news-grid">{data?.items.map(story=><article className="u-panel garage-news-card" key={story.id}><div>
   <small>{story.team.name} · {journalDate(story.publishedAt)}</small><h3>{story.title}</h3>
   {story.excerpt&&<p>{story.excerpt}</p>}
   <Link className="u-text-link" to={'/teams/'+encodeURIComponent(story.team.name)}>Страница команды</Link>
  </div></article>)}</div>
  {(page>0||data?.hasMore)&&<nav className="garage-journal-actions" aria-label="Страницы новостей команд">
   <button className="u-btn u-quiet" disabled={!page} onClick={()=>setPage(value=>value-1)}>Назад</button>
   <button className="u-btn u-quiet" disabled={!data?.hasMore} onClick={()=>setPage(value=>value+1)}>Дальше</button>
  </nav>}
 </section>;
}
