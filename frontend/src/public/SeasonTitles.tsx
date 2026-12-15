import {useState} from 'react';
import {getPublicEntityPhotoUrl} from './public-entity-photo-url';
import {EmptyState, Link, Photo, PublicReadError} from './PremiumUI';
import {PageSkeleton} from '../ui/PageSkeleton';
import {Award, Medal, Trophy} from 'lucide-react';
import {usePublicResource} from './use-public-resource';

import {groupSeasonTitles} from './season-title-gallery';
import './season-title-gallery.css';

export type SeasonTitle = {id:string;year:number;classId:string;className:string;direction:string;participantId:string;
 firstName:string;lastName:string;protocolUrl:string;place:number;
 hasPhoto?:boolean;currentTeam?:string|null;seasonCar?:{id:string;brand:string;model:string}|null};
type TitlePage = {data:SeasonTitle[];nextCursor:string|null};
const labels = ['Чемпион USD','Вице-чемпион USD','Призёр сезона'];
const icons = [Trophy,Award,Medal];

function SeasonTitleGallery({rows}:{rows:SeasonTitle[]}){
 return <div className="usd-title-gallery">{groupSeasonTitles(rows).map(season=>
  <section className="usd-title-season" key={season.year}>
   <h3>Сезон {season.year}</h3>
   {season.groups.map(group=>{
    const first=group.rows[0];
    return <section className="usd-title-class" key={group.id}>
     <div className="usd-title-class__heading">
      <h4>{first.direction} · {first.className}</h4>
      <a className="u-text-link" href={first.protocolUrl}>Утверждённый итоговый протокол</a>
     </div>
     <ul className="sport-award-list usd-title-podium">{group.rows.map(row=>{
      const Icon=icons[row.place-1]??Award;
      return <li className="sport-award-card" key={row.id+'-'+row.place} data-place={row.place}>
       <div className="usd-title-podium__rank">
        <strong aria-label={row.place+'-е место'}>{String(row.place).padStart(2,'0')}</strong>
        <span className="sport-badge"><Icon aria-hidden size={16}/>{labels[row.place-1]}</span>
       </div>
       <Link className="usd-title-identity" to={'/participants/'+encodeURIComponent(row.participantId)}>
        {row.hasPhoto&&<Photo className="usd-title-avatar" alt="" src={getPublicEntityPhotoUrl('PARTICIPANT_PHOTO',row.participantId)} fallback={<Icon aria-hidden/>}/>}
        <span className="usd-title-podium__name">{row.lastName} {row.firstName}</span>
       </Link>
       {row.currentTeam&&<p>Сейчас в команде: {row.currentTeam}</p>}
       {row.seasonCar&&<Link className="usd-title-car" to={'/cars/'+encodeURIComponent(row.seasonCar.id)}>
        <Photo className="usd-title-car-photo" alt="" src={getPublicEntityPhotoUrl('CAR_PHOTO',row.seasonCar.id)} fallback={<Icon aria-hidden/>}/>
        <span>На этапе сезона: {row.seasonCar.brand} {row.seasonCar.model}</span>
       </Link>}
      </li>;
     })}</ul>
    </section>;
   })}
  </section>)}</div>;
}

export default function SeasonTitles({path,showAthlete=false,showcase=true}:{path:string;showAthlete?:boolean;showcase?:boolean}){
 const {rows,resource,more}=useSeasonTitles(path);
 return <section className="ath-panel" aria-label="Сезонные титулы">
  {showAthlete?<h2>Сезонные титулы</h2>:<h3>Сезонные титулы</h3>}
  {resource.failed&&<PublicReadError retry={resource.retry} stale={rows.length>0}>Не удалось загрузить сезонные титулы.</PublicReadError>}
  {resource.loading&&<PageSkeleton layout="cards" compact label="Загружаем сезонные титулы"/>}
  {!!rows.length&&showAthlete&&showcase&&<SeasonTitleGallery rows={rows}/>}
  {!!rows.length&&(!showAthlete||!showcase)&&<ul className="sport-award-list">{rows.map(row=>{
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
  {resource.data?.nextCursor&&!resource.loading&&<button type="button" className="u-btn u-quiet" onClick={more}>Показать ещё титулы</button>}
 </section>;
}


export function useSeasonTitles(path:string){
 const [page,setPage]=useState<{path:string;rows:SeasonTitle[];cursor:string;sources:Map<SeasonTitle,string>}>();
 const current=page?.path===path?page:undefined;
 const query=path+(current?(path.includes('?')?'&':'?')+'cursor='+encodeURIComponent(current.cursor):'');
 const resource=usePublicResource<TitlePage>(query);
 const sources=new Map(current?.sources);
 for(const row of resource.data?.data??[])sources.set(row,query);
 const rows=[...new Map([...(current?.rows??[]),...(resource.data?.data??[])].map(row=>[row.id+':'+row.place,row])).values()];
 const more=()=>{
  const cursor=resource.data?.nextCursor;
  if(cursor&&!resource.loading)setPage({path,rows,cursor,sources});
 };
 return {rows,resource,more,sourcePath:(row:SeasonTitle)=>sources.get(row)??path};
}
