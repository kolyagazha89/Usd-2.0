import {createContext,useContext,useState,type ReactNode} from 'react';
import {ArrowUpRight} from 'lucide-react';
import InternalLink from '../navigation/InternalLink';
import {initials,stageDate} from './premium-model';
import {isPrivateMediaUrl} from '../private-media-urls';
import {safePhotoSource} from './photo-source';
export const PremiumNavigation=createContext<(path:string)=>void>(()=>{});
export function Link({to,children,className='',...rest}:{to:string;children:ReactNode;className?:string;[key:string]:any}){const go=useContext(PremiumNavigation);return <InternalLink href={to} go={go} className={className} {...rest}>{children}</InternalLink>}
export function Button({to,children,quiet=false,...rest}:{to:string;children:ReactNode;quiet?:boolean;[key:string]:any}){return <Link to={to} className={'u-btn '+(quiet?'u-quiet':'')} {...rest}>{children}<ArrowUpRight size={16} aria-hidden/></Link>}
export function Eyebrow({children}:{children:ReactNode}){return <div className="u-eyebrow"><i aria-hidden/>{children}</div>}
export function EmptyState({title='Пока нет публикаций',children,action}:{title?:string;children?:ReactNode;action?:ReactNode}){return <div className="p-empty"><h2>{title}</h2><p>{children||'Новые материалы появятся после публикации организаторами.'}</p>{action}</div>}
export type PhotoPlaceholders={participant?:string|null;car?:string|null;stage?:string|null};
export const PremiumPlaceholders=createContext<PhotoPlaceholders>({});
export function Photo({src,alt,className='',fallback,kind,placeholderSrc,loading='lazy'}:{src?:string;loading?:'lazy'|'eager';alt:string;className?:string;fallback?:ReactNode;kind?:keyof PhotoPlaceholders;placeholderSrc?:string|null}){
 const placeholders=useContext(PremiumPlaceholders);
 const original=safePhotoSource(src,isPrivateMediaUrl);
 const substitute=safePhotoSource(placeholderSrc??(kind?placeholders[kind]??undefined:undefined),isPrivateMediaUrl);
 // A replaced S3 object has a new reference even when its public proxy URL is
 // stable. Reset failed-image tracking when that reference changes.
 const sourceKey=[src??'',placeholderSrc??'',substitute].join('\\0');
 const [failure,F]=useState<{key:string;urls:string[]}>({key:'',urls:[]});
 const failed=failure.key===sourceKey?failure.urls:[];
 const url=[original,substitute].find(candidate=>candidate&&!failed.includes(candidate));
 return url?<img className={className} src={url} alt={alt} loading={loading} decoding="async" onError={()=>F(previous=>{const urls=previous.key===sourceKey?previous.urls:[];return {key:sourceKey,urls:urls.includes(url)?urls:[...urls,url]};})}/>:<div className={className+' p-photo-fallback'} role="img" aria-label={alt}>{fallback||initials(alt)}</div>;
}
export function NewsCard({post,eager=false}:{post:any;eager?:boolean}){return <Link to={'/news/'+encodeURIComponent(post.id)} className="p-news-card"><div className="p-news-media"><Photo src={post.photoUrl} loading={eager?'eager':'lazy'} alt={post.title} className="p-news-cover" fallback={<><span>USD / Новости</span><b>ГРОМЧЕ<br/>КАЖДЫЙ ДЕНЬ.</b><i aria-hidden/></>}/></div><div className="p-news-copy"><small>{post.publishedAt?stageDate(post.publishedAt):'USD / ЖУРНАЛ'}</small><h3>{post.title}</h3>{post.excerpt&&<p>{post.excerpt}</p>}<span className="p-news-read">Читать материал <ArrowUpRight size={16} aria-hidden/></span></div></Link>}

export function PublicReadError({children, retry, stale = false, retryLabel = 'Повторить загрузку'}: {
  children: ReactNode;
  retry: () => void;
  stale?: boolean;
  retryLabel?: string;
}) {
  return <div className="p-error" role={stale ? 'status' : 'alert'}>
    <p>{children}</p>
    {stale && <p>Показаны данные последней успешной загрузки.</p>}
    <button className="u-btn u-quiet" type="button" onClick={retry}>{retryLabel}</button>
  </div>;
}

export function LiveFreshness({updatedAt, failed, retry}: {
  updatedAt?: number;
  failed: boolean;
  retry: () => void;
}) {
  return <div className="public-live-freshness">
    {failed && <PublicReadError stale={Boolean(updatedAt)} retry={retry}>Не удалось обновить результаты.</PublicReadError>}
    {updatedAt && <p>Последняя проверка <time dateTime={new Date(updatedAt).toISOString()}>{new Date(updatedAt).toLocaleTimeString('ru-RU')}</time></p>}
  </div>;
}
