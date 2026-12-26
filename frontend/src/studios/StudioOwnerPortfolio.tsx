import {useEffect,useRef,useState,type MouseEvent} from 'react';
import {ArrowDown,ArrowUp} from 'lucide-react';
import {apiPatch,apiReadStudioCatalog} from '../api';
import {Link} from '../public/PremiumUI';
import type {StudioCabinetCard} from './StudioCabinet';
import {studioPreviewPath} from './studio-preview-navigation';
import {ownerPortfolioEndpoint,ownerPortfolioRequest,parseOwnerPortfolioPage,parseOwnerWork,workRevision,type OwnerPortfolioPage,type OwnerWorkSummary,type WorkMembership} from './studio-portfolio-protocol';
import './studio-bounded-portfolio.css';

type View={membership:WorkMembership;cursors:string[];generation:number};
type Props={card:StudioCabinetCard;writerLink:(id:string)=>string;guardWriterLink:(event:MouseEvent<HTMLAnchorElement>)=>void;disabled:boolean;onPreview:(id:string,target:string)=>void};
async function readPage(id:string,membership:WorkMembership,cursor?:string){const page=parseOwnerPortfolioPage(await apiReadStudioCatalog<unknown>(ownerPortfolioRequest(id,membership,cursor)),membership);if(!page?.enabled||!page.revision)throw Error('Портфолио недоступно');return page;}
async function readDetail(id:string,workId:string){const result=parseOwnerWork(await apiReadStudioCatalog<unknown>(ownerPortfolioEndpoint(id)+'/'+encodeURIComponent(workId)),workId);if(!result)throw Error();return result;}
export function StudioOwnerPortfolio({card,writerLink,guardWriterLink,disabled,onPreview}:Props){
 const [view,setView]=useState<View>({membership:'LISTED',cursors:[],generation:0});
 const [snapshot,setSnapshot]=useState<{view:View;page:OwnerPortfolioPage}>(),[error,setError]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[mutationError,setMutationError]=useState('');
 const [confirm,setConfirm]=useState<OwnerWorkSummary|null>(null),[uncertain,setUncertain]=useState<{work:OwnerWorkSummary;membership:WorkMembership}|null>(null);
 const live=useRef(false),lock=useRef(false);useEffect(()=>{live.current=true;return()=>{live.current=false}},[]);
 const cursor=view.cursors.at(-1),page=snapshot?.view===view?snapshot.page:undefined;
 useEffect(()=>{
  let alive=true;setError(false);setConfirm(null);
  void readPage(card.id,view.membership,cursor).then(value=>{if(alive){if(value.nextCursor&&view.cursors.includes(value.nextCursor))setError(true);else setSnapshot({view,page:value})}},()=>{if(alive)setError(true)});return()=>{alive=false};
 },[card.id,view,cursor]);
 function refresh(reset=false){setView(previous=>({...previous,...(reset?{cursors:[]}:{}),generation:previous.generation+1}));}
 function select(membership:WorkMembership){if(lock.current||view.membership===membership)return;setNotice('');setMutationError('');setConfirm(null);setView(previous=>({membership,cursors:[],generation:previous.generation+1}));}
 const editingBlocked=disabled||busy||lock.current;
 async function verifyMove(work:OwnerWorkSummary,wanted:WorkMembership){
  const latest=await readDetail(card.id,work.id);if(!live.current)return;
  setUncertain(null);setConfirm(null);setNotice(latest.item.membership===wanted?(wanted==='ARCHIVED'?'Работа в архиве.':'Работа возвращена в портфолио.'):'Изменение не подтверждено. Показано текущее состояние.');refresh(true);
 }
 async function move(work:OwnerWorkSummary){
  if(editingBlocked||!page?.revision||uncertain)return;
  lock.current=true;setBusy(true);setNotice('');setMutationError('');const wanted=work.membership==='LISTED'?'ARCHIVED':'LISTED',requestKey=crypto.randomUUID();
  try{
   const next=parseOwnerWork(await apiPatch<unknown>(ownerPortfolioEndpoint(card.id)+'/'+encodeURIComponent(work.id)+'/visibility',{revision:page.revision,workRevision:work.revision,requestKey,action:wanted==='ARCHIVED'?'withdraw':'restore'}),work.id);
   if(!next||next.item.membership!==wanted)throw Error();if(live.current){setConfirm(null);setNotice(wanted==='ARCHIVED'?'Работа в архиве.':'Работа возвращена в портфолио.');refresh(true);}
  }catch{try{await verifyMove(work,wanted)}catch{if(live.current){setConfirm(null);setUncertain({work,membership:wanted});setMutationError('Не удалось проверить результат. Повторно переносить работу не нужно.');}}}
  finally{lock.current=false;if(live.current)setBusy(false)}
 }
 async function verifyUncertain(){if(!uncertain||lock.current)return;lock.current=true;setBusy(true);setMutationError('');try{await verifyMove(uncertain.work,uncertain.membership)}catch{if(live.current)setMutationError('Не удалось получить текущее состояние работы.')}finally{lock.current=false;if(live.current)setBusy(false)}}
 async function reorder(work:OwnerWorkSummary,index:number,offset:-1|1){
  if(editingBlocked||!page?.revision||uncertain)return;
  lock.current=true;setBusy(true);setNotice('');setMutationError('');const original=page.revision;
  try{
   let other=page.items[index+offset];
   if(!other){const adjacent=offset===1?page.nextCursor:view.cursors.length>0?view.cursors.at(-2)??'':undefined;if(adjacent===undefined||adjacent===null)throw Error();const neighbor=await readPage(card.id,'LISTED',adjacent||undefined);if(neighbor.revision!==original)throw Error();other=offset===1?neighbor.items[0]:neighbor.items.at(-1)!;}
   if(!other||other.id===work.id)throw Error();
   const result=await apiPatch<{protocol?:number;revision?:string}>(ownerPortfolioEndpoint(card.id)+'/order',{workId:work.id,otherId:other.id,revision:original,requestKey:crypto.randomUUID()});
   if(result?.protocol!==2||!workRevision(result.revision)||result.revision===original)throw Error();if(live.current)setNotice('Порядок работ сохранён.');
  }catch{if(live.current)setMutationError('Порядок не удалось подтвердить. Свежий список покажет текущее состояние.');}
  finally{lock.current=false;if(live.current){setBusy(false);refresh(true)}}
 }
 return <section className="usd-studio-cabinet-portfolio studio-owner-portfolio-v2" aria-label="Портфолио студии" aria-busy={busy||undefined}>
  <header className="usd-studio-cabinet-section-head"><h4>Портфолио</h4>{card.canComposeStudioWork===true&&page&&!uncertain&&<Link className="u-btn u-primary" to={writerLink('new')} aria-disabled={editingBlocked||undefined} onClick={(event:MouseEvent<HTMLAnchorElement>)=>{if(editingBlocked)event.preventDefault();else guardWriterLink(event)}}>Добавить работу</Link>}</header>
  <div className="studio-owner-portfolio-tabs" role="group" aria-label="Состояние работ"><button type="button" className="u-btn u-quiet" aria-pressed={view.membership==='LISTED'} disabled={editingBlocked||!!uncertain} onClick={()=>select('LISTED')}>В портфолио</button><button type="button" className="u-btn u-quiet" aria-pressed={view.membership==='ARCHIVED'} disabled={editingBlocked||!!uncertain} onClick={()=>select('ARCHIVED')}>Архив</button></div>
  {!page&&!error&&<p role="status">Загружаем работы…</p>}{error&&<div role="alert"><p>Не удалось загрузить портфолио.</p><button className="u-btn u-quiet" type="button" disabled={editingBlocked} onClick={()=>refresh()}>Повторить</button>{view.cursors.length>0&&<button type="button" className="u-btn u-quiet" disabled={editingBlocked} onClick={()=>refresh(true)}>На первую страницу</button>}</div>}
  {notice&&<p role="status">{notice}</p>}{mutationError&&<p role="alert">{mutationError}</p>}{uncertain&&<button type="button" className="u-btn u-quiet" disabled={editingBlocked} onClick={()=>void verifyUncertain()}>Проверить состояние работы</button>}
  {page&&<>{!page.items.length&&<p>{view.membership==='LISTED'?'Опубликованных работ пока нет.':'Архив пока пуст.'}</p>}
    <ol className="usd-studio-cabinet-works studio-owner-work-list" aria-label={view.membership==='LISTED'?'Опубликованные работы':'Архивные работы'}>{page.items.map((work,index)=>{const target=studioPreviewPath(card.id,work.id),listed=work.membership==='LISTED';return work.unsupported?<li key={work.id}><div className="studio-owner-work-title"><strong>{work.title}</strong><small>Требует проверки</small></div><p>Работа сохранена в архиве. Вернуть или открыть её можно после проверки и исправления данных.</p></li>:<li key={work.id}>
     <div className="studio-owner-work-title"><Link className="u-text-link usd-studio-cabinet-preview" to={target} aria-label={'Предпросмотр: '+work.title} onNavigate={()=>onPreview(work.id,target)} onClick={(event:MouseEvent<HTMLAnchorElement>)=>{if(editingBlocked||uncertain)event.preventDefault()}}><span>{work.title}</span><small>Предпросмотр</small></Link></div>
     <div className="studio-owner-work-actions">{listed&&card.canComposeStudioWork===true&&<Link className="u-text-link" to={writerLink(work.id)} aria-label={'Редактировать: '+work.title} aria-disabled={editingBlocked||!!uncertain||undefined} onClick={(event:MouseEvent<HTMLAnchorElement>)=>{if(editingBlocked||uncertain)event.preventDefault();else guardWriterLink(event)}}>Редактировать</Link>}
      {listed&&card.canOrderStudioWorks===true&&<><button type="button" className="u-btn u-quiet" aria-label={'Поднять: '+work.title} disabled={editingBlocked||!!uncertain||index===0&&!view.cursors.length} onClick={()=>void reorder(work,index,-1)}><ArrowUp size={17} aria-hidden/></button><button type="button" className="u-btn u-quiet" aria-label={'Опустить: '+work.title} disabled={editingBlocked||!!uncertain||index===page.items.length-1&&!page.nextCursor} onClick={()=>void reorder(work,index,1)}><ArrowDown size={17} aria-hidden/></button></>}
      {card.canComposeStudioWork===true&&(confirm?.id===work.id?<><button type="button" className="u-btn u-quiet" disabled={editingBlocked||!!uncertain} onClick={()=>void move(work)}>{listed?'Подтвердить архив':'Подтвердить возврат'}</button><button type="button" className="u-btn u-quiet" disabled={editingBlocked} onClick={()=>setConfirm(null)}>Отмена</button></>:<button type="button" className="u-btn u-quiet" disabled={editingBlocked||!!uncertain} onClick={()=>setConfirm(work)}>{listed?'В архив':'Вернуть в портфолио'}</button>)}
     </div></li>})}</ol>
    {(view.cursors.length>0||page.nextCursor)&&<nav className="studio-catalogue-pagination" aria-label="Страницы портфолио кабинета"><button type="button" className="u-btn u-quiet" disabled={editingBlocked||!!uncertain||!view.cursors.length} onClick={()=>setView(previous=>({...previous,cursors:previous.cursors.slice(0,-1)}))}>Назад</button><span>Страница {view.cursors.length+1}</span><button type="button" className="u-btn u-quiet" disabled={editingBlocked||!!uncertain||!page.nextCursor} onClick={()=>{const next=page.nextCursor;if(next&&!view.cursors.includes(next))setView(previous=>({...previous,cursors:[...previous.cursors,next]}))}}>Дальше</button></nav>}</>}
 </section>;
}
