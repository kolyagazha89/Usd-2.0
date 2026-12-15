import {useState} from 'react';
import {EmptyState, Link, PublicReadError} from './PremiumUI';
import {PageSkeleton} from '../ui/PageSkeleton';
import {Award, Medal, Trophy} from 'lucide-react';
import {usePublicResource} from './use-public-resource';

type SeasonTitle = {id:string;year:number;classId:string;className:string;direction:string;participantId:string;
 firstName:string;lastName:string;protocolUrl:string;place:number;sourceStageId?:string|null;sourceStageName?:string|null;nomination?:'KING_OF_BASSRACE'|null};
type TitlePage = {data:SeasonTitle[];nextCursor:string|null};
const labels = ['Чемпион USD','Вице-чемпион USD','Бронзовый призёр сезона'];
const icons = [Trophy,Award,Medal];

export default function SeasonTitles({path,showAthlete=false}:{path:string;showAthlete?:boolean}){
 const [page,setPage]=useState<{rows:SeasonTitle[];cursor:string}>();
 const resource=usePublicResource<TitlePage>(path+(page?(path.includes('?')?'&':'?')+'cursor='+encodeURIComponent(page.cursor):''));
 const rows=[...(page?.rows??[]),...(resource.data?.data??[])];
 return <section className="ath-panel" aria-label="Сезонные титулы">
  <h3>Сезонные титулы</h3>
  {resource.failed&&<PublicReadError retry={resource.retry} stale={rows.length>0}>Не удалось загрузить сезонные титулы.</PublicReadError>}
  {resource.loading&&<PageSkeleton layout="cards" compact label="Загружаем сезонные титулы"/>}
  {!!rows.length&&<ul className="sport-award-list">{rows.map(row=>{
   const king=row.nomination==='KING_OF_BASSRACE';
   const Icon=king?Trophy:(icons[row.place-1]??Award);
   return <li className="sport-award-card" key={row.id+'-'+row.place}>
    <span className="sport-badge"><Icon aria-hidden size={16}/>{king?'King of BassRace':labels[row.place-1]}</span>
    {showAthlete&&<Link to={'/participants/'+encodeURIComponent(row.participantId)}>{row.lastName} {row.firstName}</Link>}
    <p>{row.year} · {row.direction}{king?' · Победа во всех классах финала':' · '+row.className}</p>
    {row.sourceStageId
     ?<Link className="u-text-link" to={'/results?stageId='+encodeURIComponent(row.sourceStageId)}>Официальный финал: {row.sourceStageName||'протокол'}</Link>
     :<a className="u-text-link" href={row.protocolUrl}>Утверждённый итоговый протокол</a>}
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
