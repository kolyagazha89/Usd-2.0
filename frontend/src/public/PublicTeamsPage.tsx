import {FollowTarget} from '../garage-journal/GarageFollow';
import {SportBadge} from './SportBadge';
import {useProfileBadges} from './use-sport-highlights';
import {usePublicQuery} from './use-public-query';
import {usePublicFavorites} from './use-public-favorites';
import {PageSkeleton} from '../ui/PageSkeleton';
import {useEffect,useState} from 'react';
import {apiGet,listData,getTeamPostPhotoUrl} from '../api';
import type {PublicTeam,TeamPerson} from '../teams/types';
import {EmptyState,Link,PublicReadError} from './PremiumUI';
import {Shield,Users,CarFront,ArrowUpRight} from 'lucide-react';
import {Photo} from './PremiumUI';
import {publicEntityPhotoSource} from './photo-source';
import {getPublicEntityPhotoUrl} from './public-entity-photo-url';
import {personName,carName} from './premium-model';
import {memberCars} from './passport-model';
import './public-passports.css';

import TeamStageAchievements from '../teams/TeamStageAchievements';
import TeamStandings from '../teams/TeamStandings';
import '../teams/teams.css';
import './community-profile-actions.css';
const memberPhoto=(p:TeamPerson)=>publicEntityPhotoSource('PARTICIPANT_PHOTO',p,getPublicEntityPhotoUrl);
function Emblem(){return <div className="passport-team-emblem" aria-hidden><Shield size={40} strokeWidth={1.4}/></div>}
function Members({people}:{people:TeamPerson[]}){
 const [limit,setLimit]=useState(24);
 const visible=people.slice(0,limit);
 const badges=useProfileBadges(visible.map(person=>person.id));
 return <>
  <ul className="team-public-members">{visible.map(person=>{
   const badge=badges.get(person.id);
   return <li key={person.id}>
    <Link to={'/participants/'+encodeURIComponent(person.id)} className="passport-team-member">
     <Photo kind="participant" src={memberPhoto(person)} alt={personName(person)} className="passport-team-avatar"/>
     <div><strong>{personName(person)}</strong><span>{person.city||'Участник USD'}</span>{badge&&<SportBadge kind={badge}/>}</div>
    </Link>
   </li>;
  })}</ul>
  {people.length>limit&&<button type="button" className="u-btn u-quiet" onClick={()=>setLimit(value=>value+24)}>Показать ещё участников</button>}
 </>;
}
function TeamGarage({members}:{members:TeamPerson[]}){
 const [cars,C]=useState<ReturnType<typeof memberCars>>([]),[state,S]=useState<'idle'|'loading'|'ready'|'error'>('idle'),[limit,L]=useState(12),[retry,R]=useState(0);
 useEffect(()=>{
  if(state!=='loading')return;
  let active=true;
  const load=async()=>{
   const people:any[]=[];
   const ids=members.map(member=>member.id);
   for(let start=0;active&&start<ids.length;start+=100){
    let cursor='';
    do {
     const params=new URLSearchParams({ids:ids.slice(start,start+100).join(','),garage:'1',cursor});
     const response=await apiGet<{data:any[];nextCursor:string|null}>('/participants/directory?'+params);
     people.push(...response.data);
     cursor=response.nextCursor??'';
    } while(active&&cursor);
   }
   if(active){C(memberCars(people,members));S('ready');}
  };
  void load().catch(()=>{if(active)S('error')});
  return ()=>{active=false};
 },[state,retry,members]);
 return <section className="passport-panel passport-team-garage"><h3><CarFront size={22}/> Командный гараж</h3><p>Автомобили текущего публичного состава.</p>{state==='idle'?<button className="u-btn u-quiet" onClick={()=>S('loading')}>Показать автомобили команды</button>:state==='loading'?<PageSkeleton layout="cards" compact label="Загружаем автомобили"/>:state==='error'?<div role="alert"><p>Не удалось загрузить гараж.</p><button className="u-btn u-quiet" onClick={()=>{R(x=>x+1);S('loading')}}>Повторить загрузку</button></div>:cars.length?<><div className="passport-garage-grid">{cars.slice(0,limit).map(({person,car})=><Link className="passport-car-card" key={car.id} to={'/participants/'+encodeURIComponent(person.id)+'?garage='+encodeURIComponent(car.id)}><Photo kind="car" src={publicEntityPhotoSource('CAR_PHOTO',car,getPublicEntityPhotoUrl)} alt={carName(car)} className="passport-car-cover" fallback={<CarFront size={54}/>}/><div className="passport-card-copy"><h4>{carName(car)}</h4><small>{personName(person)}</small><span>Гараж участника</span></div></Link>)}</div>{cars.length>limit&&<button className="u-btn u-quiet" onClick={()=>L(n=>n+12)}>Показать ещё</button>}</>:<EmptyState title="Публичных автомобилей пока нет"/>}</section>;
}
export default function PublicTeamsPage({path,accountId,followingEnabled}:{path:string;accountId?:string;followingEnabled?:boolean}){
 const [full,setFull]=useState(false);
 const [visibleSection,setVisibleSection]=useState<'CATALOG'|'RESULTS'>('CATALOG');
 const [teamFilter,setTeamFilter]=usePublicQuery('status','ALL');
 const favorites=usePublicFavorites('teams');
 const [teams,setTeams]=useState<PublicTeam[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[query,setQuery]=usePublicQuery('q'),[retry,setRetry]=useState(0);
 let name='';try{name=decodeURIComponent(path.split('?')[0].split('/')[2]??'')}catch{/* invalid share URL */}
 useEffect(()=>{let active=true;setLoading(true);setError('');Promise.all([apiGet('/teams/public'),apiGet<{fullManagement:boolean}>('/teams/mode')]).then(([r,mode])=>{if(active){setTeams(listData<PublicTeam>(r));setFull(mode.fullManagement===true)}}).catch(e=>{if(active)setError(e instanceof Error?e.message:'Не удалось загрузить команды')}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[retry]);
 if(loading)return <PageSkeleton layout={name?'team-profile':'team-catalog'} label="Загружаем команды"/>;
 if(error)return <PublicReadError retry={()=>setRetry(retry+1)}>Не удалось загрузить каталог команд.</PublicReadError>;
 if(name){const team=teams.find(t=>t.name.normalize('NFKC').toLocaleLowerCase('ru')===name.normalize('NFKC').toLocaleLowerCase('ru'));return <div className="team-public passport-team"><Link className="u-back" to="/teams">Все команды</Link>{team?<><section className="p-team-intro passport-hero passport-team-hero"><Emblem/><div className="passport-hero-copy"><span className="passport-kicker">USD / Паспорт команды</span><h1>{team.name}</h1><p>{team.id?(team.isActive?'Команда USD':'Команда в архиве'):'Архивное название команды'}</p>{full&&team.description&&<p className="team-plain-text">{team.description}</p>}<div className="team-passport-controls">{team.id&&team.isActive&&<Link className="u-btn u-primary" to={'/participant?tab=team&teamId='+encodeURIComponent(team.id)}>{full?'Вступить в команду':'Выбрать команду'}</Link>}<button type="button" className="team-passport-save" aria-pressed={favorites.ids.includes(team.id??team.name)} onClick={()=>favorites.toggle(team.id??team.name)}>{favorites.ids.includes(team.id??team.name)?'В избранном':'В избранное'}</button></div>{favorites.writeFailed&&<span className="public-favorite-error" role="status">Не удалось сохранить на этом устройстве.</span>}</div></section>{full&&followingEnabled&&team.id&&team.isActive&&<section className="passport-panel" aria-label="Обновления команды"><FollowTarget
 key={JSON.stringify([team.id,accountId])} accountId={accountId} secondary label="Подписка на команду"
 endpoint={'/garage-journal/community/teams/'+encodeURIComponent(team.id)+'/follow'} returnTo={'/teams/'+encodeURIComponent(team.name)}/></section>}{full&&<div className="passport-metrics"><div><strong>{team.members.length}</strong><span>В текущем публичном составе</span></div><div><strong>{team.historicalMembers.length}</strong><span>Архивных участников</span></div><div><strong>{team.posts.length}</strong><span>Публикаций</span></div></div>}{full&&team.id&&<section className="passport-panel"><h3><Users size={22}/> Текущий состав</h3>{team.members.length?<Members people={team.members}/>:<p>Публичных участников в текущем составе пока нет.</p>}</section>}{full&&team.historicalMembers.length>0&&<section className="passport-panel"><h3>Архивные участники</h3><p>Название команды из истории выступлений. Эти связи не подтверждают текущее членство.</p><Members people={team.historicalMembers}/></section>}{full&&team.id&&team.members.length>0&&<TeamGarage key={team.id} members={team.members}/>} {team.id&&<><TeamStageAchievements teamId={team.id} mode="inspected"/>{full&&<TeamStageAchievements teamId={team.id}/>}</>} {full&&team.posts.length>0&&<section className="passport-panel"><h3>Новости и достижения</h3><div className="team-public-posts">{team.posts.map(post=><article key={post.id}><span>{post.kind==='ACHIEVEMENT'?'Достижение':'Новость'}{post.publishedAt?' · '+new Date(post.publishedAt).toLocaleDateString('ru-RU'):''}</span><h4>{post.title}</h4><p className="team-plain-text">{post.body}</p>{Array.isArray(post.images)&&post.images.length>0&&<div className="team-public-gallery">{post.images.map((key,index)=><img key={key} src={getTeamPostPhotoUrl(key)} alt={post.title+' · фотография '+(index+1)} loading="lazy" decoding="async"/>)}</div>}</article>)}</div></section>}</>:<><h1>Команда недоступна</h1><EmptyState title="Команда не найдена">Проверьте название в каталоге команд.</EmptyState></>}</div>}
 const filtered=teams.filter(t=>t.name.toLocaleLowerCase('ru').includes(query.trim().toLocaleLowerCase('ru'))).filter(t=>teamFilter==='ALL'||(teamFilter==='FAVORITES'?favorites.ids.includes(t.id??t.name):teamFilter==='ACTIVE'?t.id&&t.isActive:!t.id||!t.isActive)).sort((a,b)=>a.name.localeCompare(b.name,'ru'));
 return <div className="team-public usd-public-teams-approved passport-team"><div className="usd-team-switch" role="group" aria-label="Раздел команд"><button type="button" aria-pressed={visibleSection==='CATALOG'} className={visibleSection==='CATALOG'?'is-active':''} onClick={()=>setVisibleSection('CATALOG')}>Каталог команд</button><button type="button" aria-pressed={visibleSection==='RESULTS'} className={visibleSection==='RESULTS'?'is-active':''} onClick={()=>setVisibleSection('RESULTS')}>Результаты по этапам и сезонам</button></div>{visibleSection==='RESULTS'?<TeamStandings/>:<><section className="passport-hero passport-team-hero"><Emblem/><div className="passport-hero-copy"><span className="passport-kicker">USD / Команды</span><h2>Одна команда. Общая цель.</h2><p>Составы, опубликованные выступления и спортивная история.</p></div></section><div className="passport-metrics"><div><strong>{teams.length}</strong><span>Команд и архивных названий</span></div><div><strong>{teams.filter(t=>t.id&&t.isActive).length}</strong><span>Активных команд</span></div>{full&&<div><strong>{new Set(teams.flatMap(t=>t.members.map(p=>p.id))).size}</strong><span>Участников публичных составов</span></div>}</div><div className="team-directory-filters"><label className="p-search">Найти команду<input aria-label="Поиск команды" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Название команды"/></label><label>Показать<select aria-label="Публичный статус команд" value={teamFilter} onChange={e=>setTeamFilter(e.target.value)}><option value="ALL">Все команды · {teams.length}</option><option value="ACTIVE">Активные</option><option value="ARCHIVED">Архивные</option><option value="FAVORITES">Избранные</option></select></label></div>{filtered.length?<div className="team-public-directory">{filtered.map(team=><Link key={team.id??team.name} className="p-team-card passport-team-card" to={'/teams/'+encodeURIComponent(team.name)}><div className="passport-team-card-head"><Emblem/><div><h2>{team.name}</h2><p>{team.id?(team.isActive?'Активная команда':'Команда в архиве'):'Архивное название'}</p></div></div>{full&&<p>{team.members.length} в текущем составе · {team.historicalMembers.length} в архиве</p>}<span>Открыть команду <ArrowUpRight size={16}/></span></Link>)}</div>:<p>{query?'Команды не найдены.':'Команды пока не созданы.'}</p>}</>}</div>;
}
