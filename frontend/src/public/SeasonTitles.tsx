import {useCallback,useEffect,useMemo,useState} from 'react';
import {EmptyState, Link, PublicReadError} from './PremiumUI';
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
 const king=row.nomination==='KING_OF_BASSRACE';
 const measure=formatSeasonFinalMeasure(row);
 return <li className="usd-title-result" data-feature={feature||undefined} data-place={king?undefined:row.place} data-nomination={king?row.nomination:undefined} data-class={row.classId}>
  <div className="usd-title-result__athlete">
   <Link className="usd-title-identity" to={'/participants/'+encodeURIComponent(row.participantId)}>
    <span className="usd-title-result__identity-copy">
     {feature&&<span className="usd-title-feature-class">{row.className}</span>}
     {king&&<span className="usd-title-result__label">{seasonTitleLabel(row)}</span>}
     <span className="usd-title-podium__name">{row.lastName} {row.firstName}</span>
     {!king&&<span className="usd-title-result__label">{!feature&&<span>{row.className}</span>}{measure&&<span className="usd-title-measure usd-title-measure--inline">{!feature&&<span aria-hidden> · </span>}<span className="usd-title-measure__context">Результат финала: </span>{measure}</span>}</span>}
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

/** Original line engraving of a loudspeaker. Decorative, never a plot of measured results. */
function SeasonImprint(){
 return <svg className="usd-title-imprint" viewBox="0 0 246 105" aria-hidden="true" focusable="false" preserveAspectRatio="xMaxYMid meet">
  <g transform="translate(2 1) rotate(-8 123 53)" fill="#12171c" stroke="currentColor" strokeLinejoin="round">
   <path d="M92 75a32 8 0 0 1 64 0v11a32 8 0 0 1-64 0z"/><ellipse cx="124" cy="85" rx="32" ry="8"/>
   <path d="M94 87v4a30 7 0 0 0 60 0v-4m-60 2a30 7 0 0 0 60 0" fill="none"/>
   <path d="m31 35 13 3 48 34c5 4 58 7 65-1l43-37 16-4-58 48c-7 6-60 5-69-1z"/>
   <path d="m48 45 14 4 40 23-10-1zm31 8 13 2 17 20-6-2zm43 1 6-2 2 24h-8zm34-3 15-3-23 27-9 1zm26-8 12-4-39 34-7 1z"/>
   <ellipse cx="123" cy="33" rx="96" ry="28"/>
   <path d="M27 29a96 28 0 0 1 192 0v5a96 28 0 0 1-192 0z"/>
   <ellipse cx="123" cy="29" rx="96" ry="28"/><ellipse cx="123" cy="29" rx="90" ry="24"/>
   <ellipse cx="123" cy="29" rx="85" ry="21"/><ellipse cx="123" cy="29" rx="80" ry="18"/>
   {Array.from({length:7},(_,i)=><ellipse key={i} cx="123" cy={29+i*.66} rx={75-i*6.4} ry={17-i*1.35} fill="none" opacity={.8-i*.05}/>)}
   <path d="M94 35q29-21 58 0a29 6 0 0 1-58 0z"/>
   <path d="M101 31q9-5 18-5" fill="none" stroke="#f14c53" strokeWidth="2"/>
   <g stroke="none" fill="currentColor"><circle cx="32" cy="29" r="1.5"/><circle cx="214" cy="29" r="1.5"/><circle cx="123" cy="55" r="1.5"/><circle cx="126" cy="3" r="1.3"/></g>
  </g>
 </svg>;
}

function SeasonTitleGallery({rows,catalog,partialYear}:{rows:SeasonTitle[];catalog:readonly SeasonTitleCatalogClass[];partialYear?:number}){
 return <div className="usd-title-gallery">{groupSeasonTitlesByDirection(rows,catalog).map(season=>{
  const head=season.groups[0].rows[0];
  const partial=season.year===partialYear;
  const sharedFinal=!partial&&head.sourceStageId&&season.groups.every(group=>group.rows.every(row=>row.sourceStageId===head.sourceStageId));
  return <section className="usd-title-season" key={season.year}>
   <div className="usd-title-heading">
    <div className="usd-title-mast"><h2><span className="usd-title-mast__word">Сезон</span> <span className="usd-title-mast__year">{season.year}</span></h2><SeasonImprint/></div>
   </div>
   {partial&&<p className="sport-hall-note" role="status">Не все классы сезона загружены. Призёры появятся после всех чемпионов.</p>}
   {season.directions.map((direction,index)=>{
    const lead=direction.groups[0].rows[0];
    const directionFinal=!partial&&lead.sourceStageId&&direction.groups.every(group=>group.rows.every(row=>row.sourceStageId===lead.sourceStageId));
    const showRowProtocol=!sharedFinal&&!directionFinal;
    const {places,nominations}=seasonDirectionMedalGroups(direction.groups);
    if(partial&&!places.some(section=>section.place===1))return null;
    return <section className="usd-title-direction" key={direction.id}>
     <div className="usd-title-heading">
      <h3 className="usd-title-direction__name">{direction.label}</h3>
      {sharedFinal&&index===0?<TitleProtocol row={head}/>:!sharedFinal&&directionFinal?<TitleProtocol row={lead}/>:null}
     </div>
     <div className="usd-title-edition">
      {places.filter(section=>!partial||section.place===1).map(({place,rows})=><section className="usd-title-medal" data-medal={place} key={place}>
       <h4 className="usd-title-medal__heading">{place===1?<><span>Чемпионы</span><span className="usd-title-measure__context"> сезона {season.year}</span></>:podiumHeadings[place-1]??('Место '+place)}</h4>
       <ul className="usd-title-podium">{rows.map(row=><SeasonAwardRow key={row.id+'-'+row.place} row={row} showProtocol={showRowProtocol} feature={place===1}/>)}</ul>
      </section>)}
      {!partial&&!!nominations.length&&<section className="usd-title-medal" data-medal="special">
       <h4 className="usd-title-medal__heading"><Trophy size={18} aria-hidden/>Особая номинация</h4>
       <ul className="usd-title-podium">{nominations.map(row=><SeasonAwardRow key={row.id} row={row} showProtocol={showRowProtocol}/>)}</ul>
      </section>}
     </div>
    </section>;
   })}
  </section>})}</div>;
}

export default function SeasonTitles({path,showAthlete=false,showcase=true,catalog=[]}:{path:string;showAthlete?:boolean;showcase?:boolean;catalog?:readonly SeasonTitleCatalogClass[]}){
 const {rows,resource,more,partialYear,stalled,restart}=useSeasonTitles(path,showAthlete&&showcase);
 const gallery=!!rows.length&&showAthlete&&showcase;
 return <section className={gallery?'usd-title-surface':'ath-panel'} aria-label="Сезонные титулы">
  {!gallery&&(showAthlete?<h2>Сезонные титулы</h2>:<h3>Сезонные титулы</h3>)}
  {resource.failed&&<PublicReadError retry={resource.retry} stale={rows.length>0}>Не удалось загрузить сезонные титулы.</PublicReadError>}
  {stalled&&<PublicReadError retry={restart} stale>Не удалось продолжить список титулов.</PublicReadError>}
  {resource.loading&&!rows.length&&<PageSkeleton layout="cards" compact label="Загружаем сезонные титулы"/>}
  {gallery&&<SeasonTitleGallery rows={rows} catalog={catalog} partialYear={partialYear}/>}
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
