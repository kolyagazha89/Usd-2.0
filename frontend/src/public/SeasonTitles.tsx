import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {EmptyState, Link, PublicReadError} from './PremiumUI';
import {getPublicEntityPhotoUrl} from './public-entity-photo-url';
import {PageSkeleton} from '../ui/PageSkeleton';
import {ArrowUpRight, Award, ChevronLeft, ChevronRight, Medal, Trophy} from 'lucide-react';
import {usePublicResource} from './use-public-resource';

import {groupSeasonTitlesByDirection,seasonClassCaption,formatSeasonFinalMeasure,mergeRawSeasonTitlePages,dedupeSeasonTitleRows,seasonTitleResolver,seasonTitleRowKey,seasonTitleCompletion,seasonTitleSelectionValue,seasonTitleSelectedClass,type SeasonTitleIdentity,type SeasonFinalMeasure,type SeasonTitleCatalogClass} from './season-title-gallery';
import './season-title-gallery.css';

export type SeasonTitle = SeasonTitleIdentity&{id:string;classId:string;className:string;classCode?:string|null;direction:string;participantId:string;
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

/** The existing public media endpoint rechecks publication consent on every
 * request. Only IDs returned by the published title are used; a failed/withdrawn
 * image never masquerades as a photograph of the athlete. */
function ArchivePoster({row}:{row:SeasonTitle}){
 const choices=[...(row.seasonCar?[{kind:'CAR_PHOTO' as const,id:row.seasonCar.id,label:'Фото автомобиля',alt:row.seasonCar.brand+' '+row.seasonCar.model}]:[]),
  ...(row.hasPhoto===true?[{kind:'PARTICIPANT_PHOTO' as const,id:row.participantId,label:'Фото участника',alt:row.firstName+' '+row.lastName}]:[])];
 const [attempt,setAttempt]=useState(0),[ready,setReady]=useState(false);
 const source=choices[attempt],photo=ready&&source;
 return <figure className="usd-archive-poster" data-photo={photo?photo.kind:undefined}>
  {source&&<img key={source.kind+':'+source.id} className="usd-archive-poster__photo" src={getPublicEntityPhotoUrl(source.kind,source.id)} alt={photo?source.alt:''} aria-hidden={!photo}
    width={960} height={720} loading="lazy" decoding="async" onLoad={()=>setReady(true)} onError={()=>{setReady(false);setAttempt(i=>i+1)}}/>}
  <div className="usd-archive-poster__header"><img src="/usd/usd-emblem.webp" alt="" width={65} height={65}/><span>USD<br/>Сезон {row.year}</span></div>
  <div className="usd-archive-poster__graphic" aria-hidden><span>{podiumRoles[row.place-1]}</span><strong>{row.year}</strong></div>
  <span className="usd-archive-poster__livery" aria-hidden/>
  <figcaption className="usd-archive-poster__footer"><span><small>{row.direction}</small><strong>{row.className}</strong></span><small>{photo?photo.label:'Декоративная сцена USD'}</small></figcaption>
 </figure>;
}
function ArchiveAward({row,partial}:{row:SeasonTitle;partial:boolean}){
 const measure=formatSeasonFinalMeasure(row);
 const score=measure?.match(/^(.*) (дБ|м\/с)$/u);
 return <li className="usd-title-result usd-archive-stage" data-place={row.place} data-class={row.classId}>
  <div className="usd-archive-details">
   <div className="usd-archive-identity">
    <p className="usd-archive-eyebrow">{seasonClassCaption(row)}</p>
    <Link className="usd-title-identity" to={'/participants/'+encodeURIComponent(row.participantId)}>
     <span className="usd-title-podium__name"><span>{row.firstName}</span>{' '}<strong>{row.lastName}</strong></span>
    </Link>
    <p className="usd-season-podium-role">{seasonTitleLabel(row)} {row.place===3?'':'сезона '}{row.year}</p>
   </div>
   {measure&&<div className="usd-archive-measure-zone"><span className="usd-title-measure">{score?<><span>{score[1]}</span>{' '}<small>{score[2]}</small></>:measure}</span><span className="usd-archive-measure-caption">Результат финала</span></div>}
   {(row.currentTeam||row.seasonCar)&&<div className="usd-title-result__meta">
    {row.currentTeam&&<p className="usd-title-result__team"><span className="usd-title-measure__context">Сейчас в команде: </span>{row.currentTeam}</p>}
    {row.seasonCar&&<Link className="usd-title-car" to={'/cars/'+encodeURIComponent(row.seasonCar.id)}
      aria-label={(row.sourceStageId?'На финале: ':'На этапе сезона: ')+row.seasonCar.brand+' '+row.seasonCar.model}><span>{row.seasonCar.brand} {row.seasonCar.model}</span><ArrowUpRight aria-hidden size={14}/></Link>}
   </div>}
   <div className={partial?'usd-archive-links':'usd-archive-links usd-season-protocol'}>
    <Link to={'/participants/'+encodeURIComponent(row.participantId)}>Профиль участника <ArrowUpRight size={16} aria-hidden/></Link>
    <TitleProtocol row={row}/>
   </div>
  </div>
  <ArchivePoster key={JSON.stringify([row.seasonCar?.id??null,row.hasPhoto===true?row.participantId:null])} row={row}/>
 </li>;
}
function HonoraryAward({row}:{row:SeasonTitle}){
 return <li className="usd-title-result usd-archive-honour" data-nomination={row.nomination} data-class={row.classId}>
  <Award size={28} aria-hidden/>
  <div><p className="usd-title-result__label">{seasonTitleLabel(row)}</p><Link className="usd-title-identity" to={'/participants/'+encodeURIComponent(row.participantId)}><span className="usd-title-podium__name">{row.firstName} {row.lastName}</span></Link><p className="usd-title-result__note">Победа во всех классах финала</p></div>
  <div className="usd-title-result__meta">
   {row.currentTeam&&<p><span className="usd-title-measure__context">Сейчас в команде: </span>{row.currentTeam}</p>}
   {row.seasonCar&&<Link className="usd-title-car" to={'/cars/'+encodeURIComponent(row.seasonCar.id)}>{row.seasonCar.brand} {row.seasonCar.model}<ArrowUpRight size={14} aria-hidden/></Link>}
   <TitleProtocol row={row}/>
  </div>
 </li>;
}

type SeasonDirection=ReturnType<typeof groupSeasonTitlesByDirection<SeasonTitle>>[number]['directions'][number];
function eligibleClasses(direction:SeasonDirection,place:TitlePlace,partial:boolean){
 return direction.groups.flatMap(group=>{
  const rows=group.rows.filter(row=>!row.nomination&&row.place>=1&&row.place<=3);
  const nominee=rows.find(row=>row.place===place);
  return nominee&&(!partial||place===1)?[{id:group.id,classId:group.classId,nominee}]:[];
 });
}
function SeasonDirectionShowcase({direction,partial,place,selectedClass,onSelect,onPlace}:{direction:SeasonDirection;partial:boolean;place:TitlePlace;selectedClass?:string;onSelect:(classId:string)=>void;onPlace:(place:TitlePlace)=>void}){
 const classes=eligibleClasses(direction,place,partial);
 const selected=classes.find(group=>group.classId===selectedClass)??classes[0];
 const index=classes.findIndex(group=>group===selected), rail=useRef<HTMLUListElement>(null);
 useEffect(()=>{
  const list=rail.current,button=list?.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
  if(!list||!button)return;
  const a=list.getBoundingClientRect(),b=button.getBoundingClientRect();
  if(b.left<a.left)list.scrollLeft+=b.left-a.left;
  else if(b.right>a.right)list.scrollLeft+=b.right-a.right;
 },[selected?.classId]);
 return <section className="usd-title-direction">
  <header className="usd-title-heading"><h3 className="usd-title-direction__name">{direction.label}</h3></header>
  <nav className="usd-archive-ranks" aria-label="Титулы выбранного направления">
   {([1,2,3] as const).map(rank=><button type="button" key={rank} aria-pressed={place===rank} disabled={partial&&rank!==1} onClick={()=>onPlace(rank)}>{podiumHeadings[rank-1]}</button>)}
  </nav>
  {selected?<div className="usd-season-scene">
   <div className="usd-season-selected">
    <h4 className="usd-archive-sr-only" aria-live="polite">{selected.nominee.className}</h4>
    <ul className="usd-title-podium usd-season-steps"><ArchiveAward key={selected.nominee.id+':'+selected.nominee.place+':'+selected.nominee.participantId} row={selected.nominee} partial={partial}/></ul>
   </div>
   <div className="usd-season-directory">
    <h4>Классы {direction.label}<small>{podiumHeadings[place-1]}{classes.length>1&&<span className="usd-archive-index" aria-label={'Класс '+(index+1)+' из '+classes.length}>{String(index+1).padStart(2,'0')} / {String(classes.length).padStart(2,'0')}</span>}</small></h4>
    <ul className="usd-season-class-list" ref={rail}>{classes.map(group=><li key={group.classId+':'+group.id}>
      <button type="button" aria-pressed={group===selected} data-class={group.classId} onClick={()=>onSelect(group.classId)}>
       <span className="usd-season-class-name">{group.nominee.className}</span>
       <span className="usd-season-class-athlete">{group.nominee.firstName} {group.nominee.lastName}</span>
      </button></li>)}</ul>
    {classes.length>1&&<div className="usd-archive-arrows">
     <button type="button" aria-label="Предыдущий класс" disabled={index<=0} onClick={()=>onSelect(classes[index-1].classId)}><ChevronLeft aria-hidden size={23}/></button>
     <button type="button" aria-label="Следующий класс" disabled={index<0||index>=classes.length-1} onClick={()=>onSelect(classes[index+1].classId)}><ChevronRight aria-hidden size={23}/></button>
    </div>}
   </div>
  </div>:<p className="sport-hall-note">{partial?'Призёры появятся после загрузки всех чемпионов сезона.':'Для этого титула нет опубликованных результатов в выбранном направлении.'}</p>}
 </section>;
}
/** This header is outside the keyed async archive, so a filter update never
 * destroys keyboard focus or the route out of an empty/unavailable season. */
export function ArchiveHeading({year,years,onYear,exactSeason=false}:{year:string;years:readonly number[];onYear:(value:string)=>void;exactSeason?:boolean}){
 return <header className="usd-archive-heading"><h2>Архив чемпионов</h2>
  <label className="usd-archive-year-picker"><span>Сезон</span><select aria-label="Сезон архива" value={exactSeason?"__exact__":year} onChange={event=>onYear(event.target.value)}>{exactSeason&&<option value="__exact__">Выбранный сезон</option>}<option value="">Все сезоны</option>{year&&!years.some(value=>String(value)===year)&&<option value={year}>{year}</option>}{years.map(value=><option key={value} value={value}>{value}</option>)}</select></label>
 </header>;
}
function SeasonTitleGallery({rows,catalog,partialSeasonKey,place,podiumClass,onSelect,onPlace,year}:{rows:SeasonTitle[];catalog:readonly SeasonTitleCatalogClass[];partialSeasonKey?:string;place:TitlePlace;podiumClass:string;onSelect:(value:string)=>void;onPlace:(place:TitlePlace)=>void;year:string}){
 const seasons=groupSeasonTitlesByDirection(rows,catalog);
 return <div className="usd-title-gallery">{seasons.map(season=>{
  const partial=season.key===partialSeasonKey;
  const selectedClass=seasonTitleSelectedClass(podiumClass,season,seasons);
  const direction=season.directions.find(d=>d.groups.some(g=>g.classId===selectedClass))??season.directions.find(d=>eligibleClasses(d,place,partial).length>0)??season.directions[0];
  const nominations=partial?[]:season.directions.flatMap(d=>d.groups.flatMap(g=>g.rows.filter(row=>row.nomination)));
  return <section className="usd-title-season" key={season.key} data-season-key={season.key}>
   <header className="usd-archive-season-bar" data-focused-year={!!year&&seasons.length===1||undefined}><h3 className="usd-season-title" aria-label={podiumHeadings[place-1]+' сезона '+season.year}>Сезон <strong>{season.year}</strong></h3>
    {season.directions.length>1&&<nav className="usd-archive-directions" aria-label={'Направления сезона '+season.year}>{season.directions.map(d=><button type="button" key={d.id} aria-pressed={d===direction} onClick={()=>{const match=eligibleClasses(d,place,partial)[0]?.classId??d.groups[0].classId;onSelect(seasonTitleSelectionValue(season,match,seasons));}}>{d.label}</button>)}</nav>}
   </header>
   {partial&&<p className="sport-hall-note" role="status">Не все классы сезона загружены. Призёры появятся после всех чемпионов.</p>}
   {direction&&<SeasonDirectionShowcase direction={direction} partial={partial} place={place} selectedClass={selectedClass} onSelect={classId=>onSelect(seasonTitleSelectionValue(season,classId,seasons))} onPlace={onPlace}/>}
   {!!nominations.length&&<section className="usd-season-nominations"><h4>Особая номинация</h4><ul className="usd-title-podium">{nominations.map(row=><HonoraryAward key={row.classId+':'+row.id+':'+row.place} row={row}/>)}</ul></section>}
  </section>;
 })}</div>;
}

export default function SeasonTitles({path,showAthlete=false,showcase=true,catalog=[],place=1,podiumClass='',onSelect=()=>{},onPlace=()=>{},year='',embedded=false,focusSeasonId}:{path:string;showAthlete?:boolean;showcase?:boolean;catalog?:readonly SeasonTitleCatalogClass[];place?:TitlePlace;podiumClass?:string;onSelect?:(value:string)=>void;onPlace?:(place:TitlePlace)=>void;year?:string;embedded?:boolean;focusSeasonId?:string}){
 const {rows:loadedRows,rowKey,rowSeason,resource,nextCursor,more,partialSeasonKey,stalled,restart}=useSeasonTitles(path,showAthlete&&showcase);
 // A stale or pre-upgrade response must not display unrelated titles under
 // an exact direct-link filter; only resolved matching season identity is shown.
 const rows=focusSeasonId?loadedRows.filter(row=>rowSeason(row).seasonId===focusSeasonId):loadedRows;
 const gallery=!!rows.length&&showAthlete&&showcase;
 const Container=embedded?'div':'section';
 return <Container className={gallery?'usd-title-surface':'ath-panel'} aria-label={embedded?undefined:'Сезонные титулы'}>
  {!gallery&&!embedded&&(showAthlete?<h2>Сезонные титулы</h2>:<h3>Сезонные титулы</h3>)}
  {resource.failed&&<PublicReadError retry={resource.retry} stale={rows.length>0}>Не удалось загрузить сезонные титулы.</PublicReadError>}
  {stalled&&<PublicReadError retry={restart} stale>Не удалось продолжить список титулов.</PublicReadError>}
  {resource.loading&&!rows.length&&<PageSkeleton layout="cards" compact label="Загружаем сезонные титулы"/>}
  {gallery&&<SeasonTitleGallery rows={rows} catalog={catalog} partialSeasonKey={partialSeasonKey} place={place} podiumClass={podiumClass} onSelect={onSelect} onPlace={onPlace} year={year}/>}
  {!!rows.length&&(!showAthlete||!showcase)&&<ul className="sport-award-list">{rows.map(row=>{
   const king=row.nomination==='KING_OF_BASSRACE';
   const Icon=icons[row.place-1]??Award;
   return <li className="sport-award-card" key={rowKey(row)}>
    <span className="sport-badge"><Icon aria-hidden size={16}/>{seasonTitleLabel(row)}</span>
    {showAthlete&&<Link to={'/participants/'+encodeURIComponent(row.participantId)}>{row.lastName} {row.firstName}</Link>}
    <p>{row.year} · {king?'Победа во всех классах финала':seasonClassCaption(row)}</p>
    <TitleProtocol row={row}/>
   </li>;
  })}</ul>}
  {!rows.length&&!resource.loading&&!resource.failed&&<EmptyState title="Нет опубликованных сезонных титулов">
   Титулы появятся после публикации утверждённого итогового протокола.
  </EmptyState>}
  {nextCursor&&!resource.loading&&!stalled&&<button type="button" className="u-btn u-quiet" onClick={more}>Показать ещё титулы</button>}
 </Container>;
}


// The public cursor is class-first, not medal-first. Finish the active season
// before exposing lower places. No archive crawl: stop at a season identity boundary or
// after three background pages; an explicit click starts the next bounded batch.
const backgroundPageBudget=3;
export function useSeasonTitles(path:string,completeSeason=false){
 type PageState={path:string;rawRows:SeasonTitle[];cursor:string;sources:Map<SeasonTitle,string>;seen:ReadonlySet<string>;target?:SeasonTitleIdentity;tail?:SeasonTitleIdentity;budget:number};
 const [page,setPage]=useState<PageState>();
 const current=page?.path===path?page:undefined;
 const query=path+(current?(path.includes('?')?'&':'?')+'cursor='+encodeURIComponent(current.cursor):'');
 const resource=usePublicResource<TitlePage>(query);
 const result=resource.data;
 // A legacy/partial response without the paginated data array is an empty page.
 // Never dereference it or continue a cursor based on an unrecognized shape.
 const pageRows=Array.isArray(result?.data)?result.data:undefined;
 const {rawRows,rows,sources,resolve}=useMemo(()=>{
  const sources=new Map(current?.sources);
  for(const row of pageRows??[])sources.set(row,query);
  const rawRows=mergeRawSeasonTitlePages(current?.rawRows??[],pageRows??[]);
  const resolve=seasonTitleResolver(rawRows),rows=dedupeSeasonTitleRows(rawRows,resolve);
  return {rawRows,rows,sources,resolve};
 },[current,query,pageRows]);
 const next=pageRows&&typeof result?.nextCursor==='string'?result.nextCursor:undefined;
 const stalled=!!next&&!!current?.seen.has(next);
 // The actual page's last row defines the cursor boundary even when it
 // duplicates a previously loaded title. Keep raw target for reassignment
 // when a cached legacy season gains (or loses) an unambiguous exact ID.
 const tail=pageRows?.at(-1)??current?.tail??rawRows.at(-1);
 const target=current?.target??rawRows[0];
 const {partialSeasonKey,canComplete}=seasonTitleCompletion(rawRows,tail,target,!!(next||(!result&&current)));
 const budget=current?.budget??backgroundPageBudget;
 const advance=useCallback((target:SeasonTitleIdentity|undefined,remaining:number)=>{
  if(!next||stalled||resource.loading||resource.failed)return;
  setPage({path,rawRows,cursor:next,sources,seen:new Set([...(current?.seen??[]),next]),target,tail,budget:remaining});
 },[next,stalled,resource.loading,resource.failed,path,rawRows,sources,current,tail]);
 useEffect(()=>{
  if(completeSeason&&canComplete&&budget>0)advance(target,budget-1);
 },[completeSeason,canComplete,target,budget,advance]);
 return {rows,resource,nextCursor:next,partialSeasonKey,stalled,restart:()=>setPage(undefined),rowSeason:resolve,rowKey:(row:SeasonTitle)=>seasonTitleRowKey(row,resolve(row)),
  more:()=>advance(tail,backgroundPageBudget),sourcePath:(row:SeasonTitle)=>sources.get(row)??path};
}
