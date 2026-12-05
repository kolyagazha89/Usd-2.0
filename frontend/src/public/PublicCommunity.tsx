import {PageSkeleton} from '../ui/PageSkeleton';
import {useEffect,useState} from 'react';
import {AthleteCatalog,AthletePassport} from './AthletePassport';
import {GarageCarDetail} from './AthleteGarage';
import {ArrowUpRight,FileText} from 'lucide-react';
import {apiGet,listData} from '../api';
import {publicResultUnit,publicResultValue} from '../public-result-utils';
import {Button,EmptyState,Link,NewsCard,Photo,Eyebrow} from './PremiumUI';
import {carName,personName,publishedNews,safeHref,stageDate} from './premium-model';
import PartnerShowcase from './PartnerShowcase';
import PublicTeamsPage from './PublicTeamsPage';
import {visiblePartners} from './partner-model';
import {publicContactLinks} from './public-contacts-model';
import PublicDocumentReader from './PublicDocumentReader';
import {publicDocumentListState} from './public-document-links';

function PublicEntry({entry:r}:{entry:any}){
 const [open,O]=useState(false),[rows,S]=useState<any[]|null>(null),[loading,L]=useState(false),[error,E]=useState('');
 const stage=r.stage??{},stageId=stage.id,regionId='entry-results-'+r.id;
 const load=async()=>{L(true);E('');try{S(listData(await apiGet('/results/registration/'+encodeURIComponent(r.id))))}catch(e){E(e instanceof Error?e.message:'Не удалось загрузить результаты')}finally{L(false)}};
 return <article className="p-history-entry"><div className="p-history-row"><time>{stageDate(stage.date)}</time><div><h3>{stageId?<Link to={'/stages/'+encodeURIComponent(stageId)}>{stage.name||'Этап USD'} ↗</Link>:stage.name||'Этап USD'}</h3><p>{r.car?carName(r.car):'Автомобиль не опубликован'} · {(r.classes??[]).map((c:any)=>c.class?.name).filter(Boolean).join(', ')}</p></div><button className="u-btn u-quiet" aria-expanded={open} aria-controls={regionId} onClick={()=>{O(!open);if(!open&&rows===null&&!loading)void load()}}>{open?'Скрыть результаты':'Показать результаты'}</button></div>{open&&<div className="p-entry-results" id={regionId} aria-label="Опубликованные результаты">{loading?<PageSkeleton layout="results" compact label="Загружаем результаты"/>:error?<div role="status"><p>{/не опубликованы|пока не опубликованы/i.test(error)?'Результаты этого этапа пока не опубликованы.':'Не удалось загрузить результаты.'}</p><button className="u-btn u-quiet" onClick={()=>void load()}>Попробовать ещё раз</button></div>:rows?.length?<ul>{rows.map((row:any)=>{const cls=row.registrationClass?.class??row.class??{};return <li key={row.id}><span>{cls.direction?.name}{cls.direction?.name?' · ':''}{cls.name||'Класс USD'}</span><strong>{publicResultValue(row.value)} <small>{publicResultUnit(row.unit??cls.unit,cls)}</small></strong><span>{row.place?row.place+' место':'Место не присвоено'}</span></li>})}</ul>:<p>Опубликованных результатов пока нет.</p>}{stageId&&<Link className="u-text-link" to={'/results?stageId='+encodeURIComponent(stageId)}>Все результаты этапа ↗</Link>}</div>}</article>;
}

export const communityRoutes=['participants','teams','cars','news','partners','documents','contacts','about'];
export function communityTitle(route:string){return ({participants:'Участники USD',teams:'Команды USD',cars:'Автомобили участников',news:'В ритме чемпионата.',partners:'Сильнее вместе.',documents:'Всё важное — под рукой.',contacts:'На связи со звуком.',about:'Громче, чем просто звук.'} as Record<string,string>)[route]||'Страница не найдена'}
export default function PublicCommunity({path,settings,loadingSettings=false}:{path:string;settings:any;loadingSettings?:boolean}){
 const segments=path.split('?')[0].split('/').filter(Boolean),kind=segments[0];let id='';try{id=decodeURIComponent(segments[1]??'')}catch{/* invalid share link */}
 const [people,P]=useState<any[]>([]),[entity,E]=useState<any>(null),[loading,L]=useState(()=>kind==='participants'||kind==='cars'&&Boolean(id)),[error,F]=useState(''),[retry,R]=useState(0);
 useEffect(()=>{E(null);P([]);F('');if(!['participants','cars'].includes(kind)||kind==='cars'&&!id){L(false);return;}let active=true;L(true);const url=kind==='cars'&&id?'/cars/'+encodeURIComponent(id):kind==='participants'&&id?'/participants/'+encodeURIComponent(id):'/participants';apiGet<any>(url).then(r=>{if(!active)return;if((kind==='participants'||kind==='cars')&&id)E(r?.data??r);else P(listData(r))}).catch(e=>{if(active&&!(id&&['participants','cars'].includes(kind)&&(e as {status?:number})?.status===404))F('Проверьте соединение и попробуйте ещё раз.')}).finally(()=>{if(active)L(false)});return()=>{active=false}},[kind,id,retry]);
 const news=publishedNews(settings.news),post=id?news.find(n=>String(n.id)===id):null;
 if(loadingSettings&&['news','partners','contacts'].includes(kind))return <PageSkeleton layout={kind==='news'&&id?'document':'cards'} label="Загружаем страницу"/>;
 if(loading)return <PageSkeleton layout={id?'profile':'cards'} label="Загружаем страницу"/>;
 if(error)return <div className="p-error" role="alert"><h2>Не удалось открыть страницу</h2><p>{error}</p><button className="u-btn u-quiet" onClick={()=>R(retry+1)}>Попробовать ещё раз</button></div>;
 if(kind==='participants'&&id){if(!entity)return <><EmptyState title="Участник не найден">Профиль может быть закрыт владельцем или недоступен по этой ссылке.</EmptyState><Button to="/participants" quiet>Все участники</Button></>;return <AthletePassport key={entity.id} entity={entity} requestedCar={new URLSearchParams(path.split('?')[1]??'').get('garage')??''} history={<section className="p-section"><h2>Достижения и история участия</h2><div className="p-entry-list">{entity.registrations?.length?entity.registrations.map((r:any)=><PublicEntry key={r.id} entry={r}/>):<EmptyState title="История ещё впереди"/>}</div></section>}/>;}
 if(kind==='participants')return <AthleteCatalog people={people}/>;
 if(kind==='teams')return <PublicTeamsPage path={path}/>;
 if(kind==='cars'&&!id)return <><EmptyState title="Автомобили в профилях участников">Гараж и паспорт каждого автомобиля доступны в спортивном профиле владельца.</EmptyState><Button to="/participants">Перейти к участникам</Button></>;
 if(kind==='cars'){if(!entity)return <><EmptyState title="Автомобиль не найден"/><Button to="/participants" quiet>Все участники</Button></>;return <>{entity.participant?.id&&<Link className="u-back" to={'/participants/'+encodeURIComponent(entity.participant.id)+'?garage='+encodeURIComponent(entity.id)}>← В гараж участника</Link>}<GarageCarDetail car={entity} person={entity.participant}/></>}
 if(kind==='news'){if(id)return post?<article className="p-article"><Link className="u-back" to="/news">← Все новости</Link><time>{post.publishedAt?stageDate(post.publishedAt):'USD / Новости'}</time><h2>{post.title}</h2>{post.excerpt&&<p className="p-lead">{post.excerpt}</p>}<Photo src={post.photoUrl} alt={post.title} className="p-article-cover" fallback={<span>USD / Новости</span>}/><div className="p-prose">{String(post.body??'').split(/\n{2,}/).filter(Boolean).map((text,i)=><p key={i}>{text}</p>)}</div>{safeHref(post.url)&&<a className="u-btn u-quiet" href={safeHref(post.url)} target="_blank" rel="noopener noreferrer">Открыть источник ↗</a>}</article>:<EmptyState title="Материал не найден">Новость могла быть снята с публикации.</EmptyState>;return news.length?<div className="u-grid u-grid-3">{news.map(n=><NewsCard key={n.id} post={n}/>)}</div>:<EmptyState title="Новые истории уже на подходе">Опубликованные новости чемпионата появятся здесь.</EmptyState>}
 if(kind==='partners'){const partners=visiblePartners(settings.partners);return <>{partners.length?<PartnerShowcase partners={partners}/>:<EmptyState title="Открыты к сотрудничеству">Информация о партнёрах появится после публикации организаторами.</EmptyState>}<div className="p-section"><Button to="/contacts">Обсудить партнёрство</Button></div></>}
 if(kind==='documents'&&id)return <PublicDocumentReader documentKey={id} document={settings.legal?.documents?.[id]}/>;
 if(kind==='documents'){
  const {status,files}=publicDocumentListState(settings?.legal,settings?.registration,loadingSettings);
  return <>
    <div className="p-document-intro u-panel"><FileText size={40} strokeWidth={1}/><div><h2>Правила перед стартом</h2><p>Читай документы прямо на сайте. Исходники Word доступны для скачивания.</p></div><Button to="/rules" quiet>Читать регламент</Button></div>
    {status==='loading'?<PageSkeleton layout="table" label="Загружаем список документов"/>
      :status==='error'?<div className="p-error" role="alert"><p>Не удалось получить список документов. Проверьте соединение и повторите попытку.</p><a className="u-btn u-quiet" href="/documents">Повторить</a></div>
      :status==='published'?<div className="u-document-list">{files.map(document=>
      <Link key={document.key} to={document.openPath} className="u-document">
        <FileText size={28}/><div><h3>{document.label}</h3><p>{document.description}</p><small>Читать на сайте</small></div><ArrowUpRight size={22}/>
      </Link>)}</div>
      :<EmptyState title="Файлы пока не опубликованы">Официальные документы появятся здесь после публикации организатором.</EmptyState>}
    <div className="p-legal-links"><Button quiet to="/privacy">Конфиденциальность</Button><Button quiet to="/terms">Условия использования</Button><Button quiet to="/consent">Обработка данных</Button></div>
  </>;
 }
 if(kind==='contacts'){const contacts=settings.contacts??{},links=publicContactLinks(contacts,settings.social);const email=String(contacts.email??'').trim(),phone=String(contacts.phone??'').trim(),address=String(contacts.address??'').trim();const emailHref=email?safeHref('mailto:'+email):'',phoneHref=phone?safeHref('tel:'+phone.replace(/[^+\d]/g,'')):'';return <div className="u-grid u-grid-2 usd-contact-approved"><div className="p-contacts u-panel">{emailHref&&<a href={emailHref}><small>EMAIL</small><strong>{email}</strong><ArrowUpRight/></a>}{phoneHref&&<a href={phoneHref}><small>ТЕЛЕФОН</small><strong>{phone}</strong><ArrowUpRight/></a>}{address&&<div><small>АДРЕС</small><strong>{address}</strong></div>}{links.map(x=><a key={x.key} href={x.url} target="_blank" rel="noopener noreferrer"><small>{x.label}</small><strong>{x.key==='whatsapp'||x.key==='telegram'?'Написать организатору':'Открыть страницу'}</strong><ArrowUpRight/></a>)}{!emailHref&&!phoneHref&&!address&&!links.length&&<EmptyState title="Скоро на связи">Организатор ещё не опубликовал контактные данные.</EmptyState>}</div><div className="p-contact-story u-panel"><Eyebrow>ДИАЛОГ НАЧИНАЕТСЯ ЗДЕСЬ</Eyebrow><h2>Общая частота.<br/>Прямой контакт.</h2><p>Участие в соревнованиях, партнёрство и вопросы о чемпионате.</p><div className="p-contact-signal" aria-hidden>{Array.from({length:30},(_,i)=><i key={i} style={{height:20+Math.abs(Math.sin(i*.5))*80}}/>)}</div></div></div>}
 if(kind==='about')return <><div className="p-about-hero u-panel"><img src="/usd/usd-original.png" alt="USD — Ultimate Sound Destruction" width="529" height="474"/><div><Eyebrow>ULTIMATE SOUND DESTRUCTION</Eyebrow><h2>Твой звук.<br/>Твоя история.</h2><p>USD объединяет людей, для которых автозвук — инженерия, спорт и сообщество. Встречаемся на этапах, измеряем результат, открываем новые пределы.</p><Button to="/stages">Найти свой этап</Button></div></div><div className="p-section u-grid u-grid-3">{[['01','Соревнования','Календарь, условия участия и информация о каждом этапе.','/stages'],['02','Результаты','Опубликованные измерения и спортивная история чемпионата.','/results'],['03','Сообщество','Участники, их автомобили и команды.','/participants']].map(([n,t,p,url])=><Link className="p-about-card u-panel" to={url} key={n}><small>{n}</small><h3>{t}</h3><p>{p}</p><ArrowUpRight/></Link>)}</div></>;
 return <EmptyState title="Страница не найдена"><Link to="/">Вернуться на главную ↗</Link></EmptyState>;
}
