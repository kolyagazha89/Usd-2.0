import {useState} from 'react';
import {getPublicEntityPhotoUrl} from './public-entity-photo-url';
import {EmptyState, Link, Photo, PublicReadError} from './PremiumUI';
import {PageSkeleton} from '../ui/PageSkeleton';
import {ArrowUpRight, Award, Medal, Trophy} from 'lucide-react';
import {usePublicResource} from './use-public-resource';

import {groupSeasonTitlesByDirection,seasonClassCaption,type SeasonTitleCatalogClass} from './season-title-gallery';
import './season-title-gallery.css';

export type SeasonTitle = {id:string;year:number;classId:string;className:string;direction:string;participantId:string;
 firstName:string;lastName:string;protocolUrl:string;place:number;
 sourceStageId?:string|null;sourceStageName?:string|null;nomination?:'KING_OF_BASSRACE'|null;
 hasPhoto?:boolean;currentTeam?:string|null;seasonCar?:{id:string;brand:string;model:string}|null};
type TitlePage = {data:SeasonTitle[];nextCursor:string|null};
const labels = ['Чемпион USD','Вице-чемпион USD','Бронзовый призёр сезона'];
const icons = [Trophy,Award,Medal];
const seasonGalleryPlaces=['Чемпион сезона','Вице-чемпион сезона','Бронзовый призёр сезона'];
export const seasonTitleLabel=(row:SeasonTitle)=>row.nomination==='KING_OF_BASSRACE'?'King of BassRace':labels[row.place-1];
function TitleProtocol({row}:{row:SeasonTitle}){
 return row.sourceStageId
  ?<Link className="u-text-link" to={'/results?stageId='+encodeURIComponent(row.sourceStageId)}
    aria-label={'Протокол финала'+(row.sourceStageName?': '+row.sourceStageName:'')}>Протокол финала <ArrowUpRight size={16} aria-hidden/></Link>
  :<a className="u-text-link" href={row.protocolUrl}>Утверждённый итоговый протокол</a>;
}

function SeasonTitleGallery({rows,catalog}:{rows:SeasonTitle[];catalog:readonly SeasonTitleCatalogClass[]}){
 return <div className="usd-title-gallery">{groupSeasonTitlesByDirection(rows,catalog).map(season=>{
  const head=season.groups[0].rows[0];
  const sharedFinal=head.sourceStageId&&season.groups.every(group=>group.rows[0].sourceStageId===head.sourceStageId);
  return <section className="usd-title-season" key={season.year}>
   <div className="usd-title-class__heading">
    <h2>Сезон {season.year}</h2>
    {sharedFinal&&<TitleProtocol row={head}/>}
   </div>
   {season.directions.map(direction=><section className="usd-title-direction" key={direction.id}>
    <h3 className="usd-title-direction__name">{direction.label}</h3>
    {direction.groups.map(group=>{
    const first=group.rows[0];
    return <section className="usd-title-class" key={group.id}>
     <div className="usd-title-class__heading">
      <h4>{first.nomination==='KING_OF_BASSRACE'?'Особая номинация':first.className}</h4>
      {!sharedFinal&&<TitleProtocol row={first}/>}
     </div>
     <ul className="usd-title-podium">{group.rows.map(row=>{
      const king=row.nomination==='KING_OF_BASSRACE';
      const Icon=icons[row.place-1]??Award;
      return <li className="usd-title-result" key={row.id+'-'+row.place} data-place={king?undefined:row.place} data-nomination={king?row.nomination:undefined}>
       <div className="usd-title-podium__rank">
        {king?<Trophy aria-hidden size={23}/>:<strong aria-label={row.place+'-е место'}>{String(row.place).padStart(2,'0')}</strong>}
       </div>
       <div className="usd-title-result__athlete">
        <p className="usd-title-result__label">{king?seasonTitleLabel(row):seasonGalleryPlaces[row.place-1]+' '+row.year}</p>
        <Link className="usd-title-identity" to={'/participants/'+encodeURIComponent(row.participantId)}>
         {row.hasPhoto&&<Photo className="usd-title-avatar" alt="" src={getPublicEntityPhotoUrl('PARTICIPANT_PHOTO',row.participantId)} fallback={<Icon aria-hidden/>}/>}
         <span className="usd-title-podium__name">{row.lastName} {row.firstName}</span>
        </Link>
        {king&&<p className="usd-title-result__note">Победа во всех классах финала</p>}
       </div>
       {(row.currentTeam||row.seasonCar)&&<div className="usd-title-result__meta">
        {row.currentTeam&&<p className="usd-title-result__team">Сейчас в команде: {row.currentTeam}</p>}
        {row.seasonCar&&<Link className="usd-title-car" to={'/cars/'+encodeURIComponent(row.seasonCar.id)}>
         <span>{row.sourceStageId?'На финале: ':'На этапе сезона: '}{row.seasonCar.brand} {row.seasonCar.model}</span>
         <ArrowUpRight aria-hidden size={14}/>
        </Link>}
       </div>}
      </li>;
     })}</ul>
    </section>;
    })}
   </section>)}
  </section>})}</div>;
}

export default function SeasonTitles({path,showAthlete=false,showcase=true,catalog=[]}:{path:string;showAthlete?:boolean;showcase?:boolean;catalog?:readonly SeasonTitleCatalogClass[]}){
 const {rows,resource,more}=useSeasonTitles(path);
 const gallery=!!rows.length&&showAthlete&&showcase;
 return <section className={gallery?'usd-title-surface':'ath-panel'} aria-label="Сезонные титулы">
  {!gallery&&(showAthlete?<h2>Сезонные титулы</h2>:<h3>Сезонные титулы</h3>)}
  {resource.failed&&<PublicReadError retry={resource.retry} stale={rows.length>0}>Не удалось загрузить сезонные титулы.</PublicReadError>}
  {resource.loading&&<PageSkeleton layout="cards" compact label="Загружаем сезонные титулы"/>}
  {gallery&&<SeasonTitleGallery rows={rows} catalog={catalog}/>}
  {!!rows.length&&(!showAthlete||!showcase)&&<ul className="sport-award-list">{rows.map(row=>{
   const king=row.nomination==='KING_OF_BASSRACE';
   const Icon=icons[row.place-1]??Award;
   return <li className="sport-award-card" key={row.id+'-'+row.place}>
    <span className="sport-badge"><Icon aria-hidden size={16}/>{seasonTitleLabel(row)}</span>
    {showAthlete&&<Link to={'/participants/'+encodeURIComponent(row.participantId)}>{row.lastName} {row.firstName}</Link>}
    <p>{row.year} · {king?'Победа во всех классах финала':seasonClassCaption(row)}</p>
    <TitleProtocol row={row}/>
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
