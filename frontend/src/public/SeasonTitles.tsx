import {useState} from 'react';
import {getPublicEntityPhotoUrl} from './public-entity-photo-url';
import {EmptyState, Link, Photo, PublicReadError} from './PremiumUI';
import {PageSkeleton} from '../ui/PageSkeleton';
import {ArrowUpRight, Award, Medal, Trophy} from 'lucide-react';
import {usePublicResource} from './use-public-resource';

import {groupSeasonTitlesByDirection,seasonDirectionMedalGroups,seasonClassCaption,formatSeasonFinalMeasure,type SeasonFinalMeasure,type SeasonTitleCatalogClass} from './season-title-gallery';
import './season-title-gallery.css';

export type SeasonTitle = {id:string;year:number;classId:string;className:string;direction:string;participantId:string;
 firstName:string;lastName:string;protocolUrl:string;place:number;
 sourceStageId?:string|null;sourceStageName?:string|null;nomination?:'KING_OF_BASSRACE'|null;
 finalMeasure?:SeasonFinalMeasure|null;hasPhoto?:boolean;currentTeam?:string|null;seasonCar?:{id:string;brand:string;model:string}|null};
type TitlePage = {data:SeasonTitle[];nextCursor:string|null};
const labels = ['Чемпион USD','Вице-чемпион USD','Бронзовый призёр сезона'];
const icons = [Trophy,Award,Medal];
const podiumHeadings=['Чемпионы','Вице-чемпионы','Бронзовые призёры'];
export const seasonTitleLabel=(row:SeasonTitle)=>row.nomination==='KING_OF_BASSRACE'?'King of BassRace':labels[row.place-1];
function TitleProtocol({row}:{row:SeasonTitle}){
 return row.sourceStageId
  ?<Link className="u-text-link" to={'/results?stageId='+encodeURIComponent(row.sourceStageId)}
    aria-label={'Протокол финала'+(row.sourceStageName?': '+row.sourceStageName:'')}>Протокол финала <ArrowUpRight size={16} aria-hidden/></Link>
  :<a className="u-text-link" href={row.protocolUrl}>Утверждённый итоговый протокол</a>;
}

function SeasonAwardRow({row,showProtocol,feature=false}:{row:SeasonTitle;showProtocol:boolean;feature?:boolean}){
 const [failedPortrait,setFailedPortrait]=useState(false);
 const king=row.nomination==='KING_OF_BASSRACE';
 const Icon=icons[row.place-1]??Award;
 const measure=formatSeasonFinalMeasure(row);
 const portrait=row.hasPhoto?getPublicEntityPhotoUrl('PARTICIPANT_PHOTO',row.participantId):undefined;
 return <li className="usd-title-result" data-feature={feature||undefined} data-place={king?undefined:row.place} data-nomination={king?row.nomination:undefined} data-class={row.classId}>
  <div className="usd-title-result__athlete">
   <Link className="usd-title-identity" to={'/participants/'+encodeURIComponent(row.participantId)}>
    {portrait&&feature&&!failedPortrait&&<img className="usd-title-portrait" alt="" src={portrait} loading="lazy" decoding="async" onError={()=>setFailedPortrait(true)}/>}
    {portrait&&!feature&&<Photo className="usd-title-avatar" alt="" src={portrait} fallback={<Icon aria-hidden/>}/>}
    <span className="usd-title-result__identity-copy">
     {king&&<span className="usd-title-result__label">{seasonTitleLabel(row)}</span>}
     <span className="usd-title-podium__name">{row.lastName} {row.firstName}</span>
     {!king&&<span className="usd-title-result__label"><span>{row.className}</span>{measure&&<span className="usd-title-measure usd-title-measure--inline">{!feature&&<span aria-hidden> · </span>}<span className="usd-title-measure__context">Результат финала: </span>{measure}</span>}</span>}
    </span>
   </Link>
   {king&&<p className="usd-title-result__note">Победа во всех классах финала</p>}
  </div>
  {(row.currentTeam||row.seasonCar||showProtocol)&&<div className="usd-title-result__meta">
   {row.currentTeam&&<p className="usd-title-result__team"><span className="usd-title-measure__context">Сейчас в команде: </span>{row.currentTeam}</p>}
   {row.seasonCar&&<Link className="usd-title-car" to={'/cars/'+encodeURIComponent(row.seasonCar.id)}
    aria-label={(row.sourceStageId?'На финале: ':'На этапе сезона: ')+row.seasonCar.brand+' '+row.seasonCar.model}>
    <span>{row.seasonCar.brand} {row.seasonCar.model}</span>
    <ArrowUpRight aria-hidden size={14}/>
   </Link>}
   {showProtocol&&<TitleProtocol row={row}/>}
  </div>}
  {measure&&!feature&&<span className="usd-title-measure usd-title-measure--column"><span className="usd-title-measure__context">Результат финала: </span>{measure}</span>}
 </li>;
}

function SeasonTitleGallery({rows,catalog}:{rows:SeasonTitle[];catalog:readonly SeasonTitleCatalogClass[]}){
 return <div className="usd-title-gallery">{groupSeasonTitlesByDirection(rows,catalog).map(season=>{
  const head=season.groups[0].rows[0];
  const sharedFinal=head.sourceStageId&&season.groups.every(group=>group.rows[0].sourceStageId===head.sourceStageId);
  return <section className="usd-title-season" key={season.year}>
   <div className="usd-title-heading">
    <h2>Сезон {season.year}</h2>
    {sharedFinal&&<TitleProtocol row={head}/>}
   </div>
   {season.directions.map(direction=>{
    const lead=direction.groups[0].rows[0];
    const directionFinal=lead.sourceStageId&&direction.groups.every(group=>group.rows[0].sourceStageId===lead.sourceStageId);
    const showRowProtocol=!sharedFinal&&!directionFinal;
    const {places,nominations}=seasonDirectionMedalGroups(direction.groups);
    return <section className="usd-title-direction" key={direction.id}>
     <div className="usd-title-heading">
      <h3 className="usd-title-direction__name">{direction.label}</h3>
      {!sharedFinal&&directionFinal&&<TitleProtocol row={lead}/>}
     </div>
     <div className="usd-title-edition">
      {places.map(({place,rows})=><section className="usd-title-medal" data-medal={place} key={place}>
       <h4 className="usd-title-medal__heading">{place===1?'Чемпионы сезона '+season.year:podiumHeadings[place-1]??('Место '+place)}</h4>
       <ul className="usd-title-podium">{rows.map(row=><SeasonAwardRow key={row.id+'-'+row.place} row={row} showProtocol={showRowProtocol} feature={place===1}/>)}</ul>
      </section>)}
      {!!nominations.length&&<section className="usd-title-medal" data-medal="special">
       <h4 className="usd-title-medal__heading"><Trophy size={18} aria-hidden/>Особая номинация</h4>
       <ul className="usd-title-podium">{nominations.map(row=><SeasonAwardRow key={row.id} row={row} showProtocol={showRowProtocol}/>)}</ul>
      </section>}
     </div>
    </section>;
   })}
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
