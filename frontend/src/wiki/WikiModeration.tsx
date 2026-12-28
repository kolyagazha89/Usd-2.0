import {useState} from 'react';
import {apiPatch,apiPost} from '../api';
import {AdminEntityLink} from '../admin/AdminEntityLink';
import {safeHref} from '../public/premium-model';
import ArticleBody from '../garage-journal/ArticleBody';
import {useWikiRead} from './use-wiki-read';
import {WikiPhoto} from './WikiPhoto';
import {wikiArticlePath,wikiStates,type WikiManuscript,type WikiPage} from './wiki-contribution-model';
import {wikiTopics} from './wiki-model';
import './wiki.css';

type Author={name:string;participantId:string};
type Pending=WikiManuscript&{author:Author|null};
type Published={id:string;revision:number;title:string;publishedAt:string;state:WikiManuscript['state'];author:Author|null};
const message=(error:unknown)=>error instanceof Error?error.message:'Не удалось сохранить решение.';
function ReviewAuthor({author}:{author:Author|null}){
 return <p className="usd-wiki-muted">Автор: {author?<AdminEntityLink kind="participant" id={author.participantId}>{author.name}</AdminEntityLink>:'Профиль автора недоступен'}</p>;
}
export function WikiModeration(){
 const [tab,T]=useState<'queue'|'published'>('queue'),[page,P]=useState(0),[chosen,S]=useState(''),[reason,R]=useState(''),[checked,C]=useState(false),[busy,B]=useState(false),[error,E]=useState(''),[notice,N]=useState(''),[confirmed,W]=useState<'ACCEPT'|'RETURN'|'REJECT'|'WITHDRAW'|null>(null);
 const read=useWikiRead<WikiPage<Pending|Published>>('/wiki/admin'+(tab==='published'?'/published':'')+'?page='+page,'admin');
 const items=Array.isArray(read.data?.items)?read.data.items:[],selected=items.find(r=>r.id===chosen);
 const choose=(id:string)=>{S(id);R('');C(false);W(null);E('');N('')};
 const transition=(next:'queue'|'published')=>{T(next);P(0);choose('')};
 const decide=async()=>{
  if(!selected||!confirmed||busy||confirmed==='ACCEPT'&&!checked||confirmed!=='ACCEPT'&&!reason.trim())return;
  B(true);E('');N('');
  try{
   if(confirmed==='WITHDRAW')await apiPost('/wiki/admin/'+encodeURIComponent(selected.id)+'/withdraw',{revision:selected.revision,reason});
   else await apiPatch('/wiki/admin/'+encodeURIComponent(selected.id),{revision:selected.revision,action:confirmed,reason,...(confirmed==='ACCEPT'?{sourcesChecked:true}:{})});
   const outcome=confirmed;choose('');read.retry();N(outcome==='ACCEPT'?'Версия проверена и опубликована.':outcome==='RETURN'?'Статья возвращена автору с комментарием.':outcome==='REJECT'?'Статья отклонена.':'Статья снята с публикации.');
  }catch(e){E(message(e));W(null)}finally{B(false)}
 };
 const current=selected&&'draft' in selected?selected:null;
 return <section className="panel usd-wiki-moderation" aria-label="Модерация статей участников">
  <h2>Статьи участников</h2><p className="usd-wiki-muted">Проверяйте реальный профиль автора, текст и HTTPS-источники. Новая версия не заменяет принятую статью до решения.</p>
  <div className="usd-wiki-main-tabs" role="group" aria-label="Состояние редакции"><button type="button" className={tab==='queue'?'active':''} aria-pressed={tab==='queue'} disabled={busy} onClick={()=>transition('queue')}>На проверке</button><button type="button" className={tab==='published'?'active':''} aria-pressed={tab==='published'} disabled={busy} onClick={()=>transition('published')}>Опубликованы</button></div>
  {read.data?.enabled===false&&<p role="status">USD Wiki отключена. Черновики сохранены; публикация недоступна.</p>}
  {read.loading&&<p role="status">Загружаем статьи…</p>}{read.failed&&<p role="alert">Не удалось загрузить очередь. <button className="secondary-button" onClick={read.retry}>Повторить</button></p>}
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert" className="form-error">{error}<button type="button" className="secondary-button compact" onClick={()=>{choose('');read.retry()}}>Обновить список</button></p>}
  {!read.loading&&!read.failed&&!items.length&&<p>{tab==='queue'?'Нет заявок на проверку.':'Нет опубликованных статей участников.'}</p>}
  {!selected&&<div className="usd-wiki-list">{items.map(row=><article className="usd-wiki-card" key={row.id}><small>{wikiStates[row.state]}{'draft' in row?' · '+wikiTopics[row.draft.topic]:''}</small>
   <h3>{'draft' in row?row.draft.title:row.title}</h3><ReviewAuthor author={row.author}/>{'draft' in row&&row.hasPublished&&<p>Предыдущая версия доступна читателям</p>}
   <button type="button" className="secondary-button" disabled={busy} onClick={()=>choose(row.id)}>{tab==='queue'?'Проверить статью':'Управление публикацией'}</button></article>)}</div>}
  {selected&&<section className="usd-wiki-review" aria-label="Решение по статье"><button type="button" className="secondary-button" disabled={busy} onClick={()=>choose('')}>К списку</button>
   <h2>{current?current.draft.title:(selected as Published).title}</h2><ReviewAuthor author={selected.author}/>
   {current?<>
    {current.draft.excerpt&&<p className="usd-wiki-muted">{current.draft.excerpt}</p>}
    <ArticleBody blocks={current.draft.blocks} headingLevel={2} articleFormat={2} renderPhoto={photo=><WikiPhoto id={current.id} scope="admin" photo={photo}/>}/>
    <h3>Источники</h3><ol>{current.draft.sources.map(source=><li key={source.href}>{safeHref(source.href)?<a href={safeHref(source.href)} target="_blank" rel="noopener noreferrer">{source.label}</a>:source.label}</li>)}</ol>
    <label className="usd-wiki-check"><input type="checkbox" checked={checked} disabled={busy} onChange={event=>C(event.target.checked)}/> Источники проверены, содержание готово к публикации</label>
   </>:<p><a className="admin-entity-link" href={wikiArticlePath(selected.id)} target="_blank" rel="noopener noreferrer">Открыть принятую статью</a></p>}
   <label className="usd-wiki-reason">Комментарий для автора<textarea maxLength={1000} value={reason} disabled={busy} onChange={e=>R(e.target.value)}/></label>
   {!confirmed?<div className="page-actions">{current?<><button className="primary-button" disabled={busy||!checked||read.data?.enabled===false} onClick={()=>W('ACCEPT')}>Принять и опубликовать</button><button className="secondary-button" disabled={busy||!reason.trim()||read.data?.enabled===false} onClick={()=>W('RETURN')}>Вернуть на доработку</button><button className="danger-button" disabled={busy||!reason.trim()||read.data?.enabled===false} onClick={()=>W('REJECT')}>Отклонить</button></>:<button className="danger-button" disabled={busy||!reason.trim()} onClick={()=>W('WITHDRAW')}>Снять с публикации</button>}</div>:
    <div className="page-actions"><p>{confirmed==='ACCEPT'?'Принятая проверенная версия станет публичной.':confirmed==='WITHDRAW'?'Статья исчезнет из публичного каталога. Текст и история сохранятся.':'Решение и комментарий будут доступны автору.'}</p><button className="primary-button" disabled={busy} onClick={()=>void decide()}>{busy?'Сохраняем…':'Подтвердить решение'}</button><button className="secondary-button" disabled={busy} onClick={()=>W(null)}>Отмена</button></div>}
  </section>}
  {!selected&&(page>0||read.data?.hasMore)&&<div className="page-actions">{page>0&&<button className="secondary-button" onClick={()=>P(p=>p-1)}>Назад</button>}{read.data?.hasMore&&<button className="secondary-button" onClick={()=>P(p=>p+1)}>Дальше</button>}</div>}
 </section>;
}
