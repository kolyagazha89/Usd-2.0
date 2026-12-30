import {stageScheduleView,type StageScheduleFields} from './stage-schedule-view.ts';
import {canonicalWikiPath} from '../wiki/wiki-route-model.ts';
import {isPublicEquipmentEntry} from './equipment-entry.ts';
import {visiblePartners} from './partner-model.ts';
import {studioContact,studioWorkKey,studioWorkRoute} from '../studios/studio-model.ts';

/**
 * Public SEO policy: never advertise private IDs, unpublished stages or arbitrary
 * SPA fallback paths to search engines. CMS overrides are homepage-only.
 */
export type SeoStage=StageScheduleFields&{
 id:string;
 name:string;
 city?:string|null;
 date:string|Date;
 venue?:string|null;
 address?:string|null;
 status?:string;
};
type SeoMetadata={title:string;description:string;indexable:boolean};
const sections:Record<string,{title:string;description:string}>={
 '/':{title:'USD — соревнования по автозвуку в России',description:'USD — Ultimate Sound Destruction. Календарь соревнований по автозвуку, регистрация на этапы, результаты, рекорды и новости чемпионата.'},
 '/stages':{title:'Этапы соревнований по автозвуку — календарь USD',description:'Календарь этапов USD по автозвуку: даты, города, площадки, регистрация и информация о соревнованиях.'},
 '/results':{title:'Результаты соревнований по автозвуку — USD',description:'Официальные результаты этапов USD: измерения, классы участников и протоколы соревнований по автозвуку.'},
 '/records':{title:'Рекорды по автозвуку — USD',description:'Рекорды USD по SPL, BFSPL и BDW SPL: лучшие опубликованные результаты участников соревнований по автозвуку.'},
 '/hall-of-fame':{title:'Зал славы USD',description:'Победители этапов, призёры и рекордсмены соревнований USD по автозвуку.'},
 '/rules':{title:'Регламент и правила соревнований USD',description:'Актуальные правила соревнований USD по автозвуку: направления, классы, инспекция и допуск к участию.'},
 '/participants':{title:'Участники соревнований по автозвуку — USD',description:'Публичные профили участников чемпионата USD: автомобили, достижения и история выступлений.'},
 '/teams':{title:'Команды чемпионата по автозвуку — USD',description:'Команды USD, их опубликованные результаты и выступления на этапах чемпионата по автозвуку.'},
 '/cars':{title:'Автомобили участников соревнований USD',description:'Автомобили и опубликованные аудиосистемы участников соревнований USD по автозвуку.'},
 '/news':{title:'Новости соревнований по автозвуку — USD',description:'Новости чемпионата USD по автозвуку: этапы, участники, анонсы и события сообщества.'},
 '/partners':{title:'Партнёры чемпионата по автозвуку — USD',description:'Партнёры USD: бренды и студии автозвука, поддерживающие соревнования и сообщество.'},
 '/documents':{title:'Официальные документы соревнований — USD',description:'Документы USD: регламент, правила участия и опубликованные документы чемпионата по автозвуку.'},
 '/contacts':{title:'Контакты организаторов чемпионата USD',description:'Связаться с организаторами USD по вопросам участия, проведения этапов соревнований и партнёрства.'},
 '/about':{title:'О чемпионате по автозвуку USD',description:'Ultimate Sound Destruction — соревнования по автозвуку, результаты, рекорды и сообщество участников.'},
 '/privacy':{title:'Политика обработки персональных данных — USD',description:'Информация о порядке обработки и защите персональных данных на сайте USD.'},
 '/terms':{title:'Пользовательское соглашение — USD',description:'Условия использования официального сайта и сервисов чемпионата USD.'},
 '/consent':{title:'Согласие на обработку персональных данных — USD',description:'Условия согласия на обработку персональных данных пользователей USD.'},
};
const legalDocumentTitles:Record<string,string>={
 privacyPolicy:'Политика обработки персональных данных',
 personalDataConsent:'Согласие на обработку персональных данных',
 termsOfUse:'Пользовательское соглашение',
 cookiePolicy:'Политика cookie',
 newsletterConsent:'Согласие на рассылку',
 photoProfileConsent:'Согласие на публикацию профиля',
 officialProtocolConsent:'Согласие на публикацию ФИО и спортивных результатов',
};
const detailSections=new Set(['/participants','/teams','/cars','/news','/wiki']);
export function isIndexablePublicRoute(path:string):boolean{
 const route=canonicalWikiPath(path).split(/[?#]/,1)[0]||'/';
 if(route==='/wiki')return true;
 if(Object.hasOwn(sections,route))return true;
 if(Object.hasOwn(legalDocumentTitles,route.startsWith('/documents/')&&route.split('/').length===3?route.slice('/documents/'.length):''))return true;
 if(/^\/stages\/[a-z0-9-]+$/i.test(route))return true;
 const parts=route.split('/').filter(Boolean);
 if(parts.length!==2||!detailSections.has('/'+parts[0]))return false;
 // Team slugs can contain encoded spaces or Cyrillic, while malformed paths
 // and encoded separators must not become crawlable duplicates.
 try{
  const value=decodeURIComponent(parts[1]);
  return value.length>0&&value.length<=150&&!value.includes('/')&&!value.includes('\\')&&!/[?#]/.test(value);
 }catch{return false}
}
type SeoStudioSettings={partners?:unknown;news?:unknown;features?:{usdPro?:boolean;wiki?:boolean}};
export function publicSeoMetadata(path:string,stage?:SeoStage|null,settings?:SeoStudioSettings):SeoMetadata{
 const canonical=canonicalWikiPath(path),route=canonical.split(/[?#]/,1)[0]||'/';
 const query=new URLSearchParams(canonical.split('?')[1]?.split('#')[0]??'');
 const wikiIndex=Boolean(settings?.features?.wiki===true&&query.get('view')!=='write'&&query.get('new')!=='1'&&isIndexablePublicRoute(route));
 if(route==='/wiki')return query.get('view')==='forum'
  ?{title:'Форум автозвука — База знаний USD',description:'Вопросы, обсуждения и проверенные решения участников сообщества USD.',indexable:wikiIndex&&!query.has('thread')}
  :{title:'База знаний USD — статьи и инструкции по автозвуку',description:'Статьи, практические инструкции и опыт участников с проверяемыми источниками.',indexable:wikiIndex};
 if(route.startsWith('/wiki/')){const publishedEditorial=Array.isArray(settings?.news)&&settings.news.some(row=>row?.wiki&&row.isPublished===true&&'/wiki/'+encodeURIComponent(String(row.id))===route);return {title:'Статья — База знаний USD',description:'Материалы базы знаний по автозвуку: авторы, источники и редакционная проверка.',indexable:wikiIndex&&publishedEditorial};}
 const project=studioWorkRoute(path);
 if(route==='/usd-pro'||project){
  const fallback={title:'Студии автозвука',description:'Каталог студий автозвука: услуги, контакты и примеры работ.',indexable:false};
  const query=new URLSearchParams(path.split('?')[1]);
  if(!project||settings?.features?.usdPro===false||query.get('apply')==='1'||query.get('cabinet')==='1')return fallback;
  const studio=visiblePartners(settings?.partners,'USD_PRO').find(row=>row.id===project.studioId&&studioContact(row.studioProfile?.contactUrl));
  const work=studio?.studioProfile?.works?.find((item,index)=>studioWorkKey(item,index)===project.workId);
  if(!work?.title)return fallback;
  return {...fallback,title:[work.title,studio?.name].filter(Boolean).join(' · ')+' — Студии автозвука'};
 }
 if(/^\/tools\/?$/.test(route))return {title:'Калькуляторы автозвука — USD',description:'Расчёты для автомобильных аудиосистем.',indexable:false};
 if(isPublicEquipmentEntry(route))return {title:'Справочник оборудования — USD',description:'Каталог оборудования для автомобильных аудиосистем.',indexable:false};
 if(route==='/market/desk')return {title:'Тестовая выдача — USD Market',description:'Рабочее место сотрудника выдачи.',indexable:false};
 if(route==='/login')return {title:'Вход — USD Market',description:'Вход для оформления и просмотра заказов.',indexable:false};
 if(route==='/market/cart')return {title:'Корзина — USD Market',description:'Корзина магазина USD Market.',indexable:false};
 if(/^\/market\/orders(?:\/[^/]+)?$/.test(route))return {title:'Мои заказы — USD Market',description:'История заказов магазина USD Market.',indexable:false};
 if(route==='/market'||route.startsWith('/market/product/'))return {title:'USD Market',description:'Официальный магазин мерча USD.',indexable:false};
 if(route.startsWith('/stages/')&&!isIndexablePublicRoute(route)){
  return {title:'Страница не найдена — USD',description:'Указанная страница недоступна.',indexable:false};
 }
 if(route.startsWith('/stages/')&&route!=='/stages/'){
  if(stage&&(stage.status==='PUBLISHED'||stage.status==='COMPLETED')){
   const city=stage.city?(' в '+stage.city):'';
   const projected=stageScheduleView(stage);
   const date=projected.kind==='absent'?new Date(stage.date):projected.calendarDate?new Date(projected.calendarDate+'T00:00:00.000Z'):new Date(NaN);
   const when=Number.isNaN(date.valueOf())?'':(' — '+new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(date));
   return {title:stage.name+city+' | USD',description:stage.name+when+city+'. Этап соревнований по автозвуку USD: место проведения, правила и регистрация.',indexable:true};
  }
  return {title:'Этап соревнований — USD',description:'Опубликованные этапы соревнований по автозвуку USD.',indexable:false};
 }
 const legalKey=route.startsWith('/documents/')&&route.split('/').length===3?route.slice('/documents/'.length):'';
 if(Object.hasOwn(legalDocumentTitles,legalKey)){
  return {title:legalDocumentTitles[legalKey]+' — USD',description:'Официальный юридический документ USD: '+legalDocumentTitles[legalKey]+'.',indexable:true};
 }
 const item=sections[route]??(isIndexablePublicRoute(route)?sections['/'+route.split('/')[1]]:null);
 return {title:item?.title??'Страница не найдена — USD',description:item?.description??'Официальный сайт соревнований по автозвуку USD.',indexable:isIndexablePublicRoute(route)};
}
export function structuredDataForPage(path:string,stage:SeoStage|null|undefined,origin:string):Record<string,unknown>|null{
 const route=path.split(/[?#]/,1)[0]||'/';
 const base=new URL(origin);
 if(!['https:','http:'].includes(base.protocol))return null;
 const homepage=base.origin+'/';
 const org={'@type':'Organization',name:'USD — Ultimate Sound Destruction',url:homepage};
 if(route==='/')return {'@context':'https://schema.org',...org};
 if(/^\/stages\/[^/]+$/.test(route)&&stage&&(stage.status==='PUBLISHED'||stage.status==='COMPLETED')){
  const city=stage.city?.trim()||'';
  const projected=stageScheduleView(stage);
  if(projected.kind==='unavailable')return null;
  return {
   '@context':'https://schema.org','@type':'SportsEvent',name:stage.name,
   url:base.origin+route,description:stage.name+' — соревнования по автозвуку USD',
   startDate:projected.kind==='absent'?(stage.date instanceof Date?stage.date.toISOString():stage.date):projected.startsAt,
   sport:'Автозвук',organizer:org,
   location:{'@type':'Place',name:stage.venue||city||'USD',
    address:{'@type':'PostalAddress',addressLocality:city,streetAddress:stage.address||''}},
  };
 }
 return null;
}
