import {useCallback,useEffect,useMemo,useState} from 'react';
import {EmptyState, Link, PublicReadError} from './PremiumUI';
import {getPublicEntityPhotoUrl} from './public-entity-photo-url';
import {PageSkeleton} from '../ui/PageSkeleton';
import {ArrowUpRight, Award, Medal, Trophy} from 'lucide-react';
import {usePublicResource} from './use-public-resource';

import {groupSeasonTitlesByDirection,seasonClassCaption,formatSeasonFinalMeasure,type SeasonFinalMeasure,type SeasonTitleCatalogClass} from './season-title-gallery';
import './season-title-gallery.css';

export type SeasonTitle = {id:string;year:number;classId:string;className:string;direction:string;participantId:string;
 firstName:string;lastName:string;protocolUrl:string;place:number;
 sourceStageId?:string|null;sourceStageName?:string|null;nomination?:'KING_OF_BASSRACE'|null;
 finalMeasure?:SeasonFinalMeasure|null;hasPhoto?:boolean;currentTeam?:string|null;seasonCar?:{id:string;brand:string;model:string}|null};
type TitlePage = {data:SeasonTitle[];nextCursor:string|null};
const labels = ['Чемпион USD','Вице-чемпион USD','Бронзовый призёр сезона'];
const icons = [Trophy,Award,Medal];
const podiumHeadings=['Чемпионы','Вице-чемпионы','Бронзовые призёры'];
const podiumRoles=['Чемпион','Вице-чемпион','Бронзовый призёр'];
export type TitlePlace = 1 | 2 | 3;
export function readTitlePlace(value:string):TitlePlace{return value==='2'?2:value==='3'?3:1;}
export const seasonTitleLabel=(row:SeasonTitle)=>row.nomination==='KING_OF_BASSRACE'?'King of BassRace':labels[row.place-1];
function TitleProtocol({row}:{row:SeasonTitle}){
 return row.sourceStageId
  ?<Link className="u-text-link" to={'/results?stageId='+encodeURIComponent(row.sourceStageId)}
    aria-label={'Протокол финала'+(row.sourceStageName?': '+row.sourceStageName:'')}>Протокол финала <ArrowUpRight size={16} aria-hidden/></Link>
  :<a className="u-text-link" href={row.protocolUrl}>Утверждённый итоговый протокол</a>;
}

function SeasonPortrait({participantId}:{participantId:string}){
 const [failed,markFailed]=useState(false);
 const url=getPublicEntityPhotoUrl('PARTICIPANT_PHOTO',participantId);
 return !failed&&url?<img className="usd-title-portrait" src={url} alt="" width={24} height={24} loading="lazy"
  decoding="async" onError={()=>markFailed(true)}/>:null;
}

function SeasonAwardRow({row,showProtocol,step=false}:{row:SeasonTitle;showProtocol:boolean;step?:boolean}){
 const king=row.nomination==='KING_OF_BASSRACE';
 const measure=formatSeasonFinalMeasure(row);
 return <li className="usd-title-result" data-place={king?undefined:row.place} data-nomination={king?row.nomination:undefined} data-class={row.classId}>
  <div className="usd-title-result__athlete">
   <Link className="usd-title-identity" to={'/participants/'+encodeURIComponent(row.participantId)}>
    {step&&row.hasPhoto===true&&<SeasonPortrait key={row.participantId} participantId={row.participantId}/>}
    <span className="usd-title-result__identity-copy">
     {king&&<span className="usd-title-result__label">{seasonTitleLabel(row)}</span>}
     <span className="usd-title-podium__name">{row.firstName} {row.lastName}</span>
    </span>
   </Link>
   {king&&<p className="usd-title-result__note">Победа во всех классах финала</p>}
  </div>
  {measure&&<span className="usd-title-measure"><span className="usd-title-measure__context">Результат финала: </span>{measure}</span>}
  {step&&<span className="usd-season-podium-role">{podiumRoles[row.place-1]}</span>}
  {(row.currentTeam||row.seasonCar||showProtocol)&&<div className="usd-title-result__meta">
   {row.currentTeam&&<p className="usd-title-result__team"><span className="usd-title-measure__context">Сейчас в команде: </span>{row.currentTeam}</p>}
   {row.seasonCar&&<Link className="usd-title-car" to={'/cars/'+encodeURIComponent(row.seasonCar.id)}
    aria-label={(row.sourceStageId?'На финале: ':'На этапе сезона: ')+row.seasonCar.brand+' '+row.seasonCar.model}>
    <span>{row.seasonCar.brand} {row.seasonCar.model}</span><ArrowUpRight aria-hidden size={14}/>
   </Link>}
   {showProtocol&&<TitleProtocol row={row}/>}
  </div>}
 </li>;
}

type SeasonDirection=ReturnType<typeof groupSeasonTitlesByDirection<SeasonTitle>>[number]['directions'][number];

function SeasonDirectionShowcase({direction,partial,place,selectedClass,onSelect}:{direction:SeasonDirection;partial:boolean;place:TitlePlace;selectedClass?:string;onSelect:(classId:string)=>void}){
 const nominations=direction.groups.flatMap(group=>group.rows.filter(row=>row.nomination));
 const classes=direction.groups.flatMap(group=>{
  const rows=group.rows.filter(row=>!row.nomination&&row.place>=1&&row.place<=3);
  const nominee=rows.find(row=>row.place===place);
  return nominee&&(!partial||place===1)?[{id:group.id,classId:group.classId,rows,nominee}]:[];
 });
 const selected=classes.find(group=>group.classId===selectedClass)??classes[0];
 const podium=selected?.rows.filter(row=>!partial||row.place===1)??[];
 const lead=podium[0];
 const shared=!partial&&lead&&podium.every(row=>lead.sourceStageId
  ?row.sourceStageId===lead.sourceStageId
  :!row.sourceStageId&&row.protocolUrl===lead.protocolUrl);
 return <section className="usd-title-direction">
  <header className="usd-title-heading"><h3 className="usd-title-direction__name">{direction.label}</h3></header>
  {selected?<div className="usd-season-scene">
   <div className="usd-season-directory">
    <h4>{podiumHeadings[place-1]} по классам</h4>
    <ul className="usd-season-class-list">{classes.map(group=><li key={group.id}>
     <button type="button" aria-pressed={group===selected} data-class={group.classId} onClick={()=>onSelect(group.classId)}>
      <span className="usd-season-class-name">{group.nominee.className}</span>
      <span className="usd-season-class-athlete">{group.nominee.firstName} {group.nominee.lastName}</span>
     </button>
    </li>)}</ul>
   </div>
   <div className="usd-season-selected">
    <span className="usd-season-kicker">{partial?'Опубликованный титул':lead?.sourceStageId?'Пьедестал финала':'Пьедестал сезона'}</span>
    <h4 aria-live="polite">{selected.nominee.className}</h4>
    <ul className="usd-title-podium usd-season-steps" data-complete={!partial&&podium.length===3?'true':undefined}>
     {podium.map(row=><SeasonAwardRow key={row.id+'-'+row.place} row={row} showProtocol={!shared} step/>)}
    </ul>
    {shared&&<div className="usd-season-protocol"><TitleProtocol row={lead}/></div>}
   </div>
  </div>:!partial&&<p className="sport-hall-note">Для этого титула нет опубликованных результатов в выбранном направлении.</p>}
  {!partial&&!!nominations.length&&<section className="usd-season-nominations">
   <h4>Особая номинация</h4><ul className="usd-title-podium">{nominations.map(row=><SeasonAwardRow key={row.id} row={row} showProtocol/>)}</ul>
  </section>}
 </section>;
}

function SeasonTitleGallery({rows,catalog,partialYear,place,podiumClass,onSelect}:{rows:SeasonTitle[];catalog:readonly SeasonTitleCatalogClass[];partialYear?:number;place:TitlePlace;podiumClass:string;onSelect:(value:string)=>void}){
 return <div className="usd-title-gallery">{groupSeasonTitlesByDirection(rows,catalog).map(season=>{
  const partial=season.year===partialYear;
  const prefix=season.year+':';
  const selectedClass=podiumClass.startsWith(prefix)?podiumClass.slice(prefix.length):undefined;
  return <section className="usd-title-season" key={season.year}>
   <h2 className="usd-season-title">{podiumHeadings[place-1]} сезона {season.year}</h2>
   {partial&&<p className="sport-hall-note" role="status">Не все классы сезона загружены. Призёры появятся после всех чемпионов.</p>}
   {season.directions.map(direction=><SeasonDirectionShowcase key={direction.id} direction={direction} partial={partial} place={place} selectedClass={selectedClass} onSelect={classId=>onSelect(prefix+classId)}/>)}
  </section>;
 })}</div>;
}

export default function SeasonTitles({path,showAthlete=false,showcase=true,catalog=[],place=1,podiumClass='',onSelect=()=>{}}:{path:string;showAthlete?:boolean;showcase?:boolean;catalog?:readonly SeasonTitleCatalogClass[];place?:TitlePlace;podiumClass?:string;onSelect?:(value:string)=>void}){
 const {rows,resource,more,partialYear,stalled,restart}=useSeasonTitles(path,showAthlete&&showcase);
 const gallery=!!rows.length&&showAthlete&&showcase;
 return <section className={gallery?'usd-title-surface':'ath-panel'} aria-label="Сезонные титулы">
  {!gallery&&(showAthlete?<h2>Сезонные титулы</h2>:<h3>Сезонные титулы</h3>)}
  {resource.failed&&<PublicReadError retry={resource.retry} stale={rows.length>0}>Не удалось загрузить сезонные титулы.</PublicReadError>}
  {stalled&&<PublicReadError retry={restart} stale>Не удалось продолжить список титулов.</PublicReadError>}
  {resource.loading&&!rows.length&&<PageSkeleton layout="cards" compact label="Загружаем сезонные титулы"/>}
  {gallery&&<SeasonTitleGallery rows={rows} catalog={catalog} partialYear={partialYear} place={place} podiumClass={podiumClass} onSelect={onSelect}/>}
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
  {resource.data?.nextCursor&&!resource.loading&&!stalled&&<button type="button" className="u-btn u-quiet" onClick={more}>Показать ещё титулы</button>}
 </section>;
}


// The public cursor is class-first, not medal-first. Finish the active season
// before exposing lower places. No archive crawl: stop at a year boundary or
// after three background pages; an explicit click starts the next bounded batch.
const backgroundPageBudget=3;
export function useSeasonTitles(path:string,completeSeason=false){
 type PageState={path:string;rows:SeasonTitle[];cursor:string;sources:Map<SeasonTitle,string>;seen:ReadonlySet<string>;target?:number;budget:number};
 const [page,setPage]=useState<PageState>();
 const current=page?.path===path?page:undefined;
 const query=path+(current?(path.includes('?')?'&':'?')+'cursor='+encodeURIComponent(current.cursor):'');
 const resource=usePublicResource<TitlePage>(query);
 const result=resource.data;
 const {rows,sources}=useMemo(()=>{
  const sources=new Map(current?.sources);
  for(const row of result?.data??[])sources.set(row,query);
  const rows=[...new Map([...(current?.rows??[]),...(result?.data??[])].map(row=>[row.id+':'+row.place,row])).values()];
  return {rows,sources};
 },[current,query,result]);
 const next=result?.nextCursor;
 const stalled=!!next&&!!current?.seen.has(next);
 const tail=rows.at(-1)?.year;
 // While fetching/retrying the next page, "nextCursor" is temporarily
 // undefined. That does not make the last loaded season complete.
 const partialYear=next||(!result&&current)?tail:undefined;
 const target=current?.target??rows[0]?.year;
 const budget=current?.budget??backgroundPageBudget;
 const advance=useCallback((year:number|undefined,remaining:number)=>{
  if(!next||stalled||resource.loading||resource.failed)return;
  setPage({path,rows,cursor:next,sources,seen:new Set([...(current?.seen??[]),next]),target:year,budget:remaining});
 },[next,stalled,resource.loading,resource.failed,path,rows,sources,current]);
 useEffect(()=>{
  if(completeSeason&&tail!=null&&tail===target&&budget>0)advance(target,budget-1);
 },[completeSeason,tail,target,budget,advance]);
 return {rows,resource,partialYear,stalled,restart:()=>setPage(undefined),
  more:()=>advance(tail,backgroundPageBudget),sourcePath:(row:SeasonTitle)=>sources.get(row)??path};
}
