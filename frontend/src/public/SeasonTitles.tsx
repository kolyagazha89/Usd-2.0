import {useState} from 'react';
import {EmptyState, Link, PublicReadError} from './PremiumUI';
import {PageSkeleton} from '../ui/PageSkeleton';
import {Award, Medal, Trophy} from 'lucide-react';
import {usePublicResource} from './use-public-resource';

import {groupSeasonTitles} from './season-title-gallery';
import './season-title-gallery.css';

type SeasonTitle = {id:string;year:number;classId:string;className:string;direction:string;participantId:string;
 firstName:string;lastName:string;protocolUrl:string;place:number};
type TitlePage = {data:SeasonTitle[];nextCursor:string|null};
const labels = ['Чемпион USD','Вице-чемпион USD','Призёр сезона'];
const icons = [Trophy,Award,Medal];

function SeasonTitleGallery({rows}:{rows:SeasonTitle[]}){
 return <div className="usd-title-gallery">{groupSeasonTitles(rows).map(season=>
  <section className="usd-title-season" key={season.year}>
   <h4>Сезон {season.year}</h4>
   {season.groups.map(group=>{
    const first=group.rows[0];
    return <section className="usd-title-class" key={group.id}>
     <div className="usd-title-class__heading">
      <h5>{first.direction} · {first.className}</h5>
      <a className="u-text-link" href={first.protocolUrl}>Утверждённый итоговый протокол</a>
     </div>
     <ul className="sport-award-list usd-title-podium">{group.rows.map(row=>{
      const Icon=icons[row.place-1]??Award;
      return <li className="sport-award-card" key={row.id+'-'+row.place} data-place={row.place}>
       <div className="usd-title-podium__rank">
        <strong aria-label={row.place+'-е место'}>{String(row.place).padStart(2,'0')}</strong>
        <span className="sport-badge"><Icon aria-hidden size={16}/>{labels[row.place-1]}</span>
       </div>
       <div className="usd-title-podium__name"><Link to={'/participants/'+encodeURIComponent(row.participantId)}>{row.lastName} {row.firstName}</Link></div>
      </li>;
     })}</ul>
    </section>;
   })}
  </section>)}</div>;
}

export default function SeasonTitles({path,showAthlete=false}:{path:string;showAthlete?:boolean}){
 const [page,setPage]=useState<{rows:SeasonTitle[];cursor:string}>();
 const resource=usePublicResource<TitlePage>(path+(page?(path.includes('?')?'&':'?')+'cursor='+encodeURIComponent(page.cursor):''));
 const rows=[...(page?.rows??[]),...(resource.data?.data??[])];
 return <section className="ath-panel" aria-label="Сезонные титулы">
  <h3>Сезонные титулы</h3>
  {resource.failed&&<PublicReadError retry={resource.retry} stale={rows.length>0}>Не удалось загрузить сезонные титулы.</PublicReadError>}
  {resource.loading&&<PageSkeleton layout="cards" compact label="Загружаем сезонные титулы"/>}
  {!!rows.length&&showAthlete&&<SeasonTitleGallery rows={rows}/>}
  {!!rows.length&&!showAthlete&&<ul className="sport-award-list">{rows.map(row=>{
   const Icon=icons[row.place-1]??Award;
   return <li className="sport-award-card" key={row.id+'-'+row.place}>
    <span className="sport-badge"><Icon aria-hidden size={16}/>{labels[row.place-1]}</span>
    {showAthlete&&<Link to={'/participants/'+encodeURIComponent(row.participantId)}>{row.lastName} {row.firstName}</Link>}
    <p>{row.year} · {row.direction} · {row.className}</p>
    <a className="u-text-link" href={row.protocolUrl}>Утверждённый итоговый протокол</a>
   </li>;
  })}</ul>}
  {!rows.length&&!resource.loading&&!resource.failed&&<EmptyState title="Нет опубликованных сезонных титулов">
   Титулы появятся после публикации утверждённого итогового протокола.
  </EmptyState>}
  {resource.data?.nextCursor&&!resource.loading&&<button type="button" className="u-btn u-quiet" onClick={()=>setPage({
   rows,cursor:resource.data!.nextCursor!,
  })}>Показать ещё титулы</button>}
 </section>;
}
