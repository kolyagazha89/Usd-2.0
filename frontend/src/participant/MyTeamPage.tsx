import {PageSkeleton} from '../ui/PageSkeleton';
import {useEffect,useState} from 'react';
import {apiGet,apiPost,listData} from '../api';
import SimpleTeamPage from './SimpleTeamPage';
import TeamWorkspace from '../teams/TeamWorkspace';
import TeamStageAchievements from '../teams/TeamStageAchievements';
import type {PublicTeam,Team} from '../teams/types';
export default function MyTeamPage({canJoin=true}:{canJoin?:boolean}){
 const [full,setFull]=useState<boolean|null>(null),[error,setError]=useState('');
 const load=()=>{setError('');apiGet<{fullManagement:boolean}>('/teams/mode').then(r=>setFull(r.fullManagement===true)).catch(e=>setError(e instanceof Error?e.message:'Не удалось загрузить команды'))};
 useEffect(load,[]);
 if(error)return <div role="alert">{error}<button className="secondary-button" onClick={load}>Повторить загрузку</button></div>;
 if(full===null)return <div className="my-team-page"><section className="participant-section team-membership"><h2>Моя команда</h2><PageSkeleton layout="member-team" label="Загружаем команды"/></section></div>;
 return full?<FullTeamPage canJoin={canJoin}/>:<SimpleTeamPage canJoin={canJoin}/>;
}
function FullTeamPage({canJoin}:{canJoin:boolean}){
 const [teams,setTeams]=useState<PublicTeam[]>([]),[mine,setMine]=useState<{membership:any;commandedTeam:Team|null}|null>(null),[selected,setSelected]=useState(()=>new URLSearchParams(window.location.search).get('teamId')??''),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[confirm,setConfirm]=useState(false),[notice,setNotice]=useState('');
 const load=async()=>{setError('');try{const [current,directory]=await Promise.all([apiGet<any>('/teams/me'),apiGet<PublicTeam[]>('/teams/public')]);setMine(current);setTeams(listData<PublicTeam>(directory).filter(t=>t.id&&t.isActive))}catch(e){setError(e instanceof Error?e.message:'Не удалось загрузить команды. Попробуйте ещё раз.')}finally{setLoading(false)}};
 useEffect(()=>{void load()},[]);
 const mutate=async(path:string,message:string)=>{setBusy(true);setNotice('');try{await apiPost(path,{});setConfirm(false);await load();setNotice(message)}catch(e){setError(e instanceof Error?e.message:'Не удалось изменить заявку')}finally{setBusy(false)}};
 const member=mine?.membership,current=member&&['PENDING','APPROVED'].includes(member.status);
 return <div className="my-team-page"><section className="participant-section team-membership"><div className="team-section-heading"><h2>Моя команда</h2><button className="secondary-button compact" disabled={busy||loading} onClick={()=>void load()}>Обновить команды</button></div>
 {error&&<div role="alert" className="form-error"><p>{error}</p><button className="secondary-button" onClick={()=>void load()}>Повторить загрузку</button></div>}{notice&&<p role="status" className="notice">{notice}</p>}
 {loading?<PageSkeleton layout="member-team" label="Загружаем команды"/>:mine&&<>{current?<><h3>{member.team.name}</h3><p>{member.status==='PENDING'?'Ожидает решения командира':'Вы в составе команды'}{!member.team.isActive?' · Команда в архиве':''}</p>{confirm?<div className="team-confirm"><p>После выхода для возвращения понадобится новая заявка.</p><div className="team-actions"><button className="danger-button" disabled={busy} onClick={()=>void mutate('/teams/me/leave','Заявка или участие отменены')}>Подтвердить выход</button><button className="secondary-button" disabled={busy} onClick={()=>setConfirm(false)}>Остаться</button></div></div>:<button className="secondary-button" onClick={()=>setConfirm(true)}>{member.status==='PENDING'?'Отменить заявку':'Выйти из команды'}</button>}</>:canJoin?<form className="team-join-form" onSubmit={e=>{e.preventDefault();void mutate('/teams/'+encodeURIComponent(selected)+'/join','Заявка отправлена командиру')}}><p>{member?.status==='REJECTED'?'Предыдущая заявка отклонена. Вы можете выбрать команду снова.':'Выберите команду. Командир увидит ваше имя, фамилию и город.'}</p><label>Команда для заявки<select aria-label="Команда для заявки" value={selected} required disabled={busy} onChange={e=>setSelected(e.target.value)}><option value="">Выберите команду</option>{teams.map(t=><option key={t.id} value={t.id!}>{t.name}</option>)}</select></label><button className="primary-button" disabled={busy||!selected||!teams.some(t=>t.id===selected)}>Подать заявку</button>{!teams.length&&<p>Сейчас нет команд, принимающих заявки.</p>}</form>:<p>Для вступления в команду сначала привяжите профиль участника.</p>}<p className="team-help">Текущее членство ведётся отдельно от архивного названия команды в истории выступлений.</p></>}
 </section>{mine?.commandedTeam&&<section className="participant-section"><TeamWorkspace key={mine.commandedTeam.id} team={mine.commandedTeam} onChanged={load}/></section>}{(mine?.commandedTeam?.id||(member?.status==='APPROVED'&&member.team?.id))&&<section className="participant-section"><TeamStageAchievements teamId={String(mine?.commandedTeam?.id??member?.team?.id)}/></section>}</div>;
}
