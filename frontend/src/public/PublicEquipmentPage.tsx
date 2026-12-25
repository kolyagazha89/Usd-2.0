import {PublicEquipmentReviews} from '../equipment/EquipmentReviews';
import {useEffect,useState,type FormEvent} from 'react';
import {ArrowUpRight,AudioLines,Calculator,CarFront,Filter,Search} from 'lucide-react';
import {Button,EmptyState,Link,PublicReadError} from './PremiumUI';
import {usePublicResource} from './use-public-resource';
import {PageSkeleton} from '../ui/PageSkeleton';
import {stageDate} from './premium-model';
import {toolLink} from '../audio-tools/audio-tool-model';
import {equipmentCalculation} from '../audio-tools/equipment-calculation';
import './public-equipment.css';
import './equipment-toolkit-actions.css';

const categories={HEAD_UNIT:'Головные устройства',AMPLIFIER:'Усилители',SUBWOOFER:'Сабвуферы',AUDIO_COMPONENT:'Акустика',DSP:'Процессоры / DSP',BATTERY:'Аккумуляторы',GENERATOR:'Генераторы',WIRING:'Проводка',ACCESSORY:'Аксессуары'};
type Category=keyof typeof categories;
type Model={id:string;brand:string;model:string;category:Category;evidence:{url:string;checkedOn:string}|null;specs:{name:string;value:string}[]};
type Install={id:string;brand:string;model:string};
type Measurement={id:string;stageId:string;stageName:string;date:string;classId:string;className:string;direction:string;
 unit:'DB'|'MPS';value:string;carId:string;brand:string;model:string};
type Listing={enabled:boolean;items:Model[];total:number;hasMore:boolean};
type Detail={model:Model;evidenceScope?:'CATALOG_ONLY';installations:Install[];results:Measurement[];moreInstallations:boolean;moreResults:boolean};
const uid=(value:string)=>encodeURIComponent(value);
const decimal=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:3});
const unit=(key:Measurement['unit'])=>key==='MPS'?'м/с':'дБ';

function withParams(base:string,current:URLSearchParams,changes:Record<string,string|null>){
 const next=new URLSearchParams(current);
 for(const [key,value] of Object.entries(changes)){
  if(value!==null)next.set(key,value);
  else next.delete(key);
 }
 const query=next.toString();
 return query?base+'?'+query:base;
}
function page(value:string|null){return value&&/^(0|[1-9]\d?)$/.test(value)?Number(value):0;}
function queryOf(path:string){return new URLSearchParams(path.split('?')[1]??'');}
// A nonempty match set can still have an empty slice after deletion or a stale deep link.
const missingPage=(current:number,data:{enabled:boolean;total:number;items:unknown[]})=>data.enabled&&current>0&&data.total>0&&!data.items.length;
function pages(base:string,params:URLSearchParams,key:string,hasMore:boolean,label:string){
 const current=page(params.get(key));
 if(!current&&!hasMore)return null;
 return <nav className="u-actions public-equipment-pages" aria-label={label}>
  {current>0&&<Link className="u-btn u-quiet" to={withParams(base,params,{[key]:current===1?null:String(current-1)})}>Назад</Link>}
  {hasMore&&<Link className="u-btn u-quiet" to={withParams(base,params,{[key]:String(current+1)})}>Дальше</Link>}
 </nav>;
}

type Brand={name:string;models:number;categories:(keyof typeof categories)[]};
function EquipmentDirectoryTabs({brands}:{brands:boolean}){
 return <nav className="equipment-toolkit-switcher" aria-label="Разделы оборудования">
  <Link aria-current={!brands?'page':undefined} to="/equipment">Модели</Link>
  <Link aria-current={brands?'page':undefined} to="/equipment?view=brands">Производители</Link>
  <Link to="/usd-pro?view=studios">Студии автозвука</Link>
 </nav>;
}

function CatalogUnavailable(){
 return <EmptyState title="Каталог пока недоступен" action={<Button to="/participants?garage=1" quiet>Смотреть гаражи</Button>}>Пока справочник закрыт, оборудование участников можно посмотреть в их гаражах.</EmptyState>;
}

function Brands({path,go}:{path:string;go:(path:string)=>void}){
 const params=queryOf(path),q=params.get('q')??'',current=page(params.get('page'));
 const query=new URLSearchParams();if(q)query.set('q',q);if(current)query.set('page',String(current));
 const resource=usePublicResource<{enabled:boolean;items:Brand[];total:number;hasMore:boolean}>('/equipment/brands?'+query.toString());
 const [search,setSearch]=useState(q);
 const pageMissing=!!resource.data&&missingPage(current,resource.data);
 useEffect(()=>setSearch(q),[q]);
 function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();go(withParams('/equipment',new URLSearchParams(),{view:'brands',q:search.trim()||null}));}
 if(resource.data?.enabled===false)return <CatalogUnavailable/>;
 return <section className="p-section public-equipment public-equipment-directory" aria-label="Производители оборудования">
  <EquipmentDirectoryTabs brands/>
  <p className="p-lead">Производители из общего справочника USD. Откройте модели, чтобы увидеть проверенные характеристики и публичные установки.</p>
  <form role="search" className="public-equipment-search" onSubmit={submit} aria-label="Поиск производителей">
   <label>Название производителя<input type="search" maxLength={100} value={search} onChange={event=>setSearch(event.target.value)} placeholder="Например, Alphard"/></label>
   <button type="submit" className="u-btn u-primary"><Search size={16} aria-hidden/>Найти производителя</button>
   {q&&<Link className="equipment-reset" to="/equipment?view=brands">Сбросить</Link>}
  </form>
  {resource.loading&&!resource.data&&<PageSkeleton layout="cards" compact label="Загружаем производителей"/>}
  {resource.failed&&<PublicReadError retry={resource.retry} stale={Boolean(resource.data)}>Не удалось загрузить производителей.</PublicReadError>}
  {resource.data&&<><p role="status" className="equipment-result-count">Найдено производителей: {resource.data.total}</p>
   {!resource.data.items.length&&(pageMissing?<EmptyState title="На этой странице производителей нет" action={<Button quiet to={withParams('/equipment',params,{page:null})}>К первой странице</Button>}>Результаты есть на предыдущих страницах. Вернитесь к началу списка.</EmptyState>:<EmptyState title={resource.data.enabled?'По запросу ничего не нашли':'Справочник пока недоступен'}/>)}
   <div className="public-equipment-grid">{resource.data.items.map(brand=><article className="u-panel public-equipment-card" key={brand.name}>
    <small>Моделей: {brand.models}</small><h2><Link to={'/equipment?brand='+uid(brand.name)}>{brand.name}</Link></h2>
    <p>{brand.categories.map(key=>categories[key]).join(' · ')}</p>
    <Link className="u-text-link" to={'/equipment?brand='+uid(brand.name)}>Смотреть модели <ArrowUpRight size={16} aria-hidden/></Link>
   </article>)}</div>
   {!pageMissing&&pages('/equipment',params,'page',resource.data.hasMore,'Страницы производителей')}
  </>}
 </section>;
}

function Catalog({path,go}:{path:string;go:(path:string)=>void}){
 const params=queryOf(path),q=params.get('q')??'',brand=params.get('brand')??'',category=params.get('category')??'',current=page(params.get('page'));
 const safeCategory=Object.hasOwn(categories,category)?category:'';
 const [search,setSearch]=useState(q),[selected,setSelected]=useState(safeCategory);
 useEffect(()=>{setSearch(q);setSelected(safeCategory)},[q,safeCategory]);
 const filter=new URLSearchParams();
 if(q)filter.set('q',q);
 if(brand)filter.set('brand',brand);
 if(safeCategory)filter.set('category',safeCategory);
 if(current)filter.set('page',String(current));
 const resource=usePublicResource<Listing>('/equipment?'+filter.toString());
 function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  go(withParams('/equipment',new URLSearchParams(),{q:search.trim()||null,category:selected||null,brand:brand||null}));
 }
 if(resource.loading&&!resource.data)return <PageSkeleton layout="cards" label="Загружаем каталог оборудования"/>;
 if(resource.failed&&!resource.data)return <PublicReadError retry={resource.retry}>Не удалось загрузить каталог оборудования.</PublicReadError>;
 if(!resource.data?.enabled)return <CatalogUnavailable/>;
 const data=resource.data,pageMissing=missingPage(current,data);
 const detailPath=(id:string)=>'/equipment/'+uid(id)+(filter.size?'?'+filter:'');
 return <section className="p-section public-equipment public-equipment-directory" aria-label="Каталог оборудования">
  <EquipmentDirectoryTabs brands={false}/>
  {brand&&<div className="u-actions"><span>Производитель: <strong>{brand}</strong></span><Link className="u-btn u-quiet" to="/equipment?view=brands">Все производители</Link></div>}
  <p className="p-lead">Справочник USD с моделями, которые можно встретить в сборках участников.</p>
  <form role="search" className="public-equipment-search" onSubmit={submit} aria-label="Поиск оборудования">
   <label>Модель или марка<input type="search" maxLength={100} value={search} onChange={event=>setSearch(event.target.value)} placeholder="Например, сабвуфер"/></label>
   <label>Категория<select value={selected} onChange={event=>setSelected(event.target.value)}>
    <option value="">Все категории</option>{Object.entries(categories).map(([id,title])=><option key={id} value={id}>{title}</option>)}
   </select></label>
   <button type="submit" className="u-btn u-primary"><Search size={16} aria-hidden/>Найти</button>
   {(q||safeCategory)&&<Link className="equipment-reset" to={brand?'/equipment?brand='+uid(brand):'/equipment'}>Сбросить</Link>}
  </form>
  {resource.failed&&<PublicReadError retry={resource.retry} stale>Не удалось обновить каталог.</PublicReadError>}
  <p role="status" className="equipment-result-count">Найдено моделей: {data.total}</p>
  {!data.items.length&&(pageMissing?<EmptyState title="На этой странице моделей нет" action={<Button quiet to={withParams('/equipment',filter,{page:null})}>К первой странице</Button>}>Результаты есть на предыдущих страницах. Вернитесь к началу списка.</EmptyState>:<EmptyState title={q||safeCategory?'Моделей по запросу нет':brand?'У производителя пока нет моделей':'В каталоге пока нет моделей'}>
   {q||safeCategory?'Попробуйте другую часть названия или оставьте все категории.':brand?'Другого производителя можно выбрать выше.':'Здесь появятся опубликованные модели оборудования.'}
  </EmptyState>)}
  <div className="public-equipment-grid">{data.items.map(model=><article className="u-panel public-equipment-card" key={model.id}>
   <small>{categories[model.category]}</small><h2><Link to={detailPath(model.id)}>{model.brand} {model.model}</Link></h2>
   <Link className="u-text-link" to={detailPath(model.id)}>Карточка модели <ArrowUpRight size={16} aria-hidden/></Link>
  </article>)}</div>
  {!pageMissing&&pages('/equipment',filter,'page',data.hasMore,'Страницы каталога')}
 </section>;
}

function ModelDetail({id,path,accountId,toolsEnabled}:{id:string;path:string;accountId?:string;toolsEnabled:boolean}){
 const selected=queryOf(path),base='/equipment/'+uid(id);
 const params=new URLSearchParams();
 for(const key of ['installs','results'])if(page(selected.get(key)))params.set(key,String(page(selected.get(key))));
 if(['DB','MPS'].includes(selected.get('unit')??''))params.set('unit',selected.get('unit')!);
 if(/^[a-z0-9_-]{1,128}$/i.test(selected.get('class')??''))params.set('class',selected.get('class')!);
 const resource=usePublicResource<Detail>('/equipment/'+uid(id)+'?'+params.toString());
 if(resource.loading&&!resource.data)return <PageSkeleton layout="cards" label="Загружаем карточку модели"/>;
 if(resource.failed&&!resource.data)return <PublicReadError retry={resource.retry}>
  Модель недоступна или её не удалось загрузить. <Link className="u-text-link" to="/equipment">В каталог</Link>
 </PublicReadError>;
 if(!resource.data)return null;
 const {model,installations,results,moreInstallations,moreResults,evidenceScope}=resource.data;
 const source=model.evidence?.url.startsWith('https://')?model.evidence:null;
 const units=['DB','MPS'] as const;
 const sourceFilters=new URLSearchParams();
 for(const key of ['q','brand','category','page']){const value=selected.get(key);if(value)sourceFilters.set(key,value)}
 const back=withParams('/equipment',sourceFilters,{});
 const detailParams=new URLSearchParams([...sourceFilters,...params]);
 const calculation=toolsEnabled?equipmentCalculation(model.category):null;
 return <div className="public-equipment public-equipment-detail">
  <Link className="u-back" to={back}>К каталогу оборудования</Link>
  <section className="u-panel public-equipment-hero"><small>{categories[model.category]}</small>
   <h1>{model.brand} {model.model}</h1>
   <Link className="u-text-link" to={'/equipment?brand='+uid(model.brand)}>Другие модели {model.brand}</Link>
   <div className="equipment-detail-actions">
    {evidenceScope!=='CATALOG_ONLY'&&<><a className="equipment-local-link" href="#equipment-installs">Установки</a>
     <a className="equipment-local-link" href="#equipment-results">Замеры</a></>}
    <a className="equipment-local-link" href="#equipment-reviews">Отзывы</a>
    {calculation&&<Link className="u-btn u-primary" to={toolLink(calculation.kind)}><Calculator size={16} aria-hidden/>{calculation.action}</Link>}</div>
  </section>
  {resource.failed&&<PublicReadError retry={resource.retry} stale>Не удалось обновить карточку.</PublicReadError>}
  <section className="u-panel public-equipment-card" aria-label="Характеристики">
   <h2><AudioLines size={22} aria-hidden/> Характеристики</h2>
   {source&&model.specs.length>0?<dl className="public-equipment-specs">{model.specs.map(spec=><div key={spec.name}><dt>{spec.name}</dt><dd>{spec.value}</dd></div>)}</dl>:
    <p>Проверенные характеристики пока не добавлены.</p>}
   {source&&<p><a className="u-text-link" href={source.url} target="_blank" rel="noopener noreferrer">Источник <ArrowUpRight size={16} aria-hidden/></a> · Сверено {stageDate(source.checkedOn)}</p>}
  </section>
  {evidenceScope==='CATALOG_ONLY'?<section className="u-panel public-equipment-card" aria-label="Данные об установках">
   <h2>Пока только характеристики</h2><p>Для этой категории версии систем ещё не привязаны к моделям из справочника. Совпадение названий не подтверждает установку или результат.</p>
  </section>:<>
  <section className="u-panel public-equipment-card" id="equipment-installs" aria-label="Установки">
   <h2><CarFront size={22} aria-hidden/> В гаражах USD</h2>
   <p>Здесь только текущие открытые системы, где модель выбрана из каталога.</p>
   {!installations.length&&<p>Подтверждённых открытых установок пока нет.</p>}
   <ul className="public-equipment-items">{installations.map(car=><li key={car.id}><Link to={'/cars/'+uid(car.id)} className="u-text-link">{car.brand} {car.model}</Link></li>)}</ul>
   {pages(base,detailParams,'installs',moreInstallations,'Страницы установок')}
  </section>
  <section className="u-panel public-equipment-card" id="equipment-results" aria-label="Официальные замеры">
   <h2>Официальные замеры</h2><p>Модель указана в составе системы на день этапа. Замер относится ко всей сборке, а не к отдельному компоненту.</p>
   <nav className="u-actions public-equipment-pages" aria-label="Единицы измерения">
    <Filter size={16} aria-hidden/>
    <Link className="u-btn u-quiet" aria-current={!params.has('unit')?'page':undefined} to={withParams(base,detailParams,{unit:null,results:null})}>Все единицы</Link>
    {units.map(key=><Link className="u-btn u-quiet" key={key} aria-current={params.get('unit')===key?'page':undefined}
     to={withParams(base,detailParams,{unit:key,results:null})}>{unit(key)}</Link>)}
    {params.has('class')&&<Link className="u-btn u-quiet" to={withParams(base,detailParams,{class:null,results:null})}>Все классы</Link>}
   </nav>
   {!results.length&&<p>Для выбранных условий опубликованных замеров нет.</p>}
   {units.map(key=>{
    const group=results.filter(item=>item.unit===key);
    return group.length>0&&<div className="public-equipment-measurements" key={key}>
     <h3>{unit(key)}</h3>
     <ul className="public-equipment-items">{group.map(result=><li key={result.id}>
      <div><strong>{decimal.format(Number(result.value))} {unit(result.unit)}</strong>
       <small><Link className="u-text-link" to={withParams(base,detailParams,{class:result.classId,results:null})}>{result.direction} · {result.className}</Link></small></div>
      <div><Link className="u-text-link" to={'/cars/'+uid(result.carId)}>{result.brand} {result.model}</Link>
       <small><Link className="u-text-link" to={'/results?stageId='+uid(result.stageId)}>{result.stageName} · {stageDate(result.date)}</Link></small></div>
     </li>)}</ul>
    </div>;
   })}
   {pages(base,detailParams,'results',moreResults,'Страницы официальных замеров')}
  </section>
  </>}
  <PublicEquipmentReviews key={accountId??'guest'} id={model.id} accountId={accountId}/>
 </div>;
}

export default function PublicEquipmentPage({path,go,accountId,enabled,toolsEnabled=false}:{path:string;enabled:boolean;go:(path:string)=>void;accountId?:string;toolsEnabled?:boolean}){
 if(!enabled)return <CatalogUnavailable/>;
 const id=path.split('?')[0].split('/')[2];
 if(!id)return queryOf(path).get('view')==='brands'?<Brands path={path} go={go}/>:<Catalog path={path} go={go}/>;
 return /^[a-z0-9_-]{1,128}$/i.test(id)?<ModelDetail key={id} id={id} path={path} accountId={accountId} toolsEnabled={toolsEnabled}/>:<EmptyState title="Модель не найдена" action={<Button to="/equipment" quiet>В каталог</Button>}/>;
}
