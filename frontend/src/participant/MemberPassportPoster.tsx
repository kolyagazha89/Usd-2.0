import {useEffect,useState} from 'react';
import {flushSync} from 'react-dom';
import {passportCountryDetail} from '../public/athlete-country-model';
import {getVerifiedSession} from '../api';
import {PageSkeleton} from '../ui/PageSkeleton';
import AchievementCardDownload, {profileRevision,type ShareCard} from '../public/AchievementCardDownload';
import {seasonClassCaption} from '../public/season-title-gallery';
import {useSportAwards,type SportAward} from '../public/SportAwards';
import {useSeasonTitles,seasonTitleLabel} from '../public/SeasonTitles';
import {usePublicResource} from '../public/use-public-resource';
import {athleteSummary} from '../public/athlete-model';
import {resultAndSeasonCards} from '../public/result-poster-cards';
import {publicGarage} from '../public/passport-model';
import {personName,carName,stageDate} from '../public/premium-model';
import {publicEntityPhotoSource} from '../public/photo-source';
import {getPublicEntityPhotoUrl} from '../public/public-entity-photo-url';
import {publicResultUnit,publicResultValue} from '../public-result-utils';
import './member-passport-poster.css';

const posterTitleRoles=['Чемпион','Вице-чемпион','Бронзовый призёр'];

const unit=(point:{unit:string;direction:string;className:string})=>
 publicResultUnit(point.unit,{name:point.className,direction:{name:point.direction}});

export default function MemberPassportPoster(props:{accountId:string;participantId:string}){
 const [active,setActive]=useState(()=>document.visibilityState!=='hidden'),[revision,R]=useState(0);
 useEffect(()=>{
  const clear=()=>flushSync(()=>setActive(false));
  const refresh=()=>{if(document.visibilityState!=='hidden'){R(value=>value+1);setActive(true)}};
  const pageHide=(event:PageTransitionEvent)=>{if(event.persisted)clear()};
  const pageShow=(event:PageTransitionEvent)=>{if(event.persisted)refresh()};
  const visibility=()=>document.visibilityState==='hidden'?clear():refresh();
  window.addEventListener('pagehide',pageHide);window.addEventListener('pageshow',pageShow);document.addEventListener('visibilitychange',visibility);
  window.addEventListener('usd:participant-publication-changed',refresh);window.addEventListener('usd:athlete-country-changed',refresh);
  return()=>{window.removeEventListener('pagehide',pageHide);window.removeEventListener('pageshow',pageShow);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('usd:participant-publication-changed',refresh);window.removeEventListener('usd:athlete-country-changed',refresh)};
 },[]);
 // Unmounting the local preview invalidates old blobs and in-flight downloads.
 // A restored page must fetch the current public country again.
 return active?<MemberPassportPosterContent key={props.accountId+':'+props.participantId+':'+revision} {...props}/>:null;
}
function MemberPassportPosterContent({accountId,participantId}:{accountId:string;participantId:string}){
 const settings=usePublicResource<{settings?:{features?:{sportPosters?:boolean}}}>('/site-settings/public?view=site');
 const enabled=settings.data?.settings?.features?.sportPosters===true;
 const profilePath='/participants/'+encodeURIComponent(participantId);
 const profile=usePublicResource<any>(enabled?profilePath:'');
 if(settings.failed)return <section className="participant-section"><p>Не удалось проверить доступность карточек.</p><button className="secondary-button" type="button" onClick={settings.retry}>Повторить проверку</button></section>;
 if(!enabled)return null;
 if(profile.loading)return <PageSkeleton layout="cards" compact label="Загружаем данные для карточки"/>;
 if(profile.failed||profile.data?.id!==participantId||profile.data?.isPublic===false)return <section className="participant-section">
  <h2>Карточка для публикации</h2>
  <p>Для карточки нужен доступный публичный паспорт. Проверьте видимость профиля и согласия.</p>
  <button type="button" className="secondary-button" onClick={profile.retry}>Проверить ещё раз</button>
 </section>;
 const confirmOwner=async(signal:AbortSignal)=>{
  const session=await getVerifiedSession(signal).catch(()=>null);
  return session?.sub===accountId&&session.participantId===participantId;
 };
 return <OwnerPosterData entity={profile.data} profilePath={profilePath} confirmOwner={confirmOwner}/>;
}

function OwnerPosterData({entity,profilePath,confirmOwner}:{entity:any;profilePath:string;confirmOwner:(signal:AbortSignal)=>Promise<boolean>}){
 const sportAwards=useSportAwards(entity.sportAwardsVisible?'/sport-achievements/athlete/'+encodeURIComponent(entity.id):'');
 const summary=athleteSummary(entity.registrations??[]);
 const cars=publicGarage<any>(entity.cars??[]);
 const titlePath='/sport-achievements/classifications?athleteId='+encodeURIComponent(entity.id);
 const titles=useSeasonTitles(entity.sportAwardsVisible?titlePath:'');
 const sportCards=resultAndSeasonCards(entity.sportAwardsVisible?summary.points:[]);
 const pointsById=new Map(summary.points.map(point=>[point.id,point]));
 const verifiedAwardCar=(award:SportAward)=>{
  if(award.car!==undefined)return award.car?.id??null;
  // Podium award sourceId is the result ID; record sourceId is a different entity.
  const point=award.source==='result'?pointsById.get(award.sourceId):undefined;
  return point&&point.stageId===award.stage.id&&point.classId===award.class.id?point.carId||null:null;
 };
 const shareCards: ShareCard[] = [
  {id:'passport',title:'Спортивный паспорт',detail:[passportCountryDetail(entity.representedCountry),entity.city,entity.team].filter(Boolean)},
  ...sportCards.results,
  ...sportCards.seasons,
  ...titles.rows.filter(row=>row.participantId===entity.id&&row.place>=1&&row.place<=3).map(row=>({
   id:'title-'+row.id,group:'Сезонные титулы',title:row.nomination==='KING_OF_BASSRACE'?seasonTitleLabel(row):posterTitleRoles[row.place-1]+' сезона '+row.year,
   ...(row.nomination==='KING_OF_BASSRACE'?{}:{measure:row.place+'-е место'}),
   detail:row.nomination==='KING_OF_BASSRACE'?['Победы во всех классах финала','Сезон '+row.year]:[seasonClassCaption(row)],
   finalPhotoId:row.sourceStageId?row.seasonCar?.id??null:null,
   verifyPath:titles.sourcePath(row),verifyRow:row,
  })),
  ...sportAwards.data.filter(award=>award.kind!=='FORMER_RECORD').map(award=>({
   id:award.source+'-'+award.sourceId,group:'Официальные достижения',verifyPath:sportAwards.sourcePath(award),verifyRow:award,resultCarId:verifiedAwardCar(award),
   title:award.kind==='CURRENT_RECORD'?'Рекорд USD':award.kind==='STAGE_WINNER'?'Победа на этапе':'Призовое место',
   measure:publicResultValue(award.value)+' '+unit({...award,className:award.class.name,direction:award.class.direction}),
   detail:[award.class.direction+' · '+award.class.name,award.stage.name+' · '+award.season,...(award.place?[award.place+'-е место']:[])],
  })),
  ...summary.bests.map(point=>({id:'personal-'+point.id,group:'Личные лучшие измерения',title:'Личное лучшее измерение',
   resultCarId:point.carId||undefined,resultPhotoOnly:true,measure:publicResultValue(point.value)+' '+unit(point),
   detail:[point.direction+' · '+point.className,point.stage+' · '+stageDate(point.date)]})),
  ...(summary.stages?[{id:'career',title:'Спортивная карьера',detail:['Этапов: '+summary.stages,'Выступлений: '+summary.performances]}]:[]),
 ];
 const participantPhotoUrl=publicEntityPhotoSource('PARTICIPANT_PHOTO',entity,getPublicEntityPhotoUrl);
 const photos=cars.map(car=>({id:car.id,name:carName(car),url:publicEntityPhotoSource('CAR_PHOTO',car,getPublicEntityPhotoUrl)})).filter((car):car is {id:string;name:string;url:string}=>!!car.url);
 return <AchievementCardDownload name={personName(entity)} profilePath={profilePath} cards={shareCards}
  confirmOwner={confirmOwner} participantPhotoUrl={participantPhotoUrl} loadTitles={titles.resource.data?.nextCursor?titles.more:undefined}
  loadAwards={sportAwards.hasNext?sportAwards.more:undefined}
  retryTitles={titles.resource.failed?titles.resource.retry:undefined}
  retryAwards={sportAwards.failed?sportAwards.retry:undefined}
  loadingMore={titles.resource.loading||sportAwards.loading}
  profileStamp={profileRevision(entity)} photos={photos}/>;
}
