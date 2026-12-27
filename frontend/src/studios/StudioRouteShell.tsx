import {studioPath,studioWorkRoute} from './studio-model';
import {Link} from '../public/PremiumUI';
import routeStyles from './studio-route-shell.css?url&no-inline';

// React hoists and deduplicates this resource and waits for it before revealing
// a studio route. Unrelated pages never request the studio-only stylesheet.
export function StudioRouteStyles(){
 return <link rel="stylesheet" href={routeStyles} precedence="usd-studio"/>;
}

export type StudioRouteView='catalogue'|'profile'|'reader'|'cabinet'|'application';

export function studioRouteView(route:string,params:URLSearchParams):StudioRouteView|undefined{
 if(studioWorkRoute(route))return 'reader';
 if(route!=='/usd-pro'&&(route!=='/partners'||params.get('view')!=='studios'))return;
 if(params.get('cabinet')==='1')return 'cabinet';
 if(params.get('apply')==='1')return 'application';
 return params.get('studio')?'profile':'catalogue';
}

const Line=({size='wide'}:{size?:'wide'|'medium'|'short'})=><span className={'studio-load-line studio-load-'+size}/>;
const Block=({kind}:{kind:'heading'|'button'|'photo'|'field'})=><span className={'studio-load-block studio-load-'+kind}/>;

// Reserve one responsive row, not a fictional count of published studios.
function CatalogueCardSkeleton(){
 return <div className="studio-load-catalogue-card">
  <div className="studio-load-mast"><span className="studio-load-logo"/><div><Line/><Line size="medium"/></div></div>
  <div className="studio-load-caption"><Line size="medium"/><Line size="short"/></div>
  <div className="studio-load-footer"><Line size="short"/><span className="studio-load-go"/></div>
 </div>;
}

/** No names, photos or actions from an earlier response enter the loading shell. */
export function StudioRouteShell({view,retry}:{view:StudioRouteView;retry?:()=>void}){
 const catalogue=view==='catalogue';
 const label=view==='application'?'Загружаем заявку':view==='cabinet'?'Загружаем кабинет студии':'Проверяем публикацию студий';
 return <section className={'studio-route-shell studio-route-shell--'+view}>
  {catalogue&&<div className="studio-load-tabs" aria-hidden="true"><Line size="short"/><Line size="medium"/></div>}
  {retry?<div className="studio-load-error" role="alert">
   {!catalogue&&<h2 className="studio-load-error-context">Студии автозвука</h2>}
   {catalogue?<h2>Не удалось проверить публикацию студий.</h2>:<h3>Не удалось проверить публикацию студий.</h3>}
   <p>Проверьте соединение и попробуйте ещё раз.</p>
   <div className="studio-load-error-actions"><button className="u-btn u-quiet" type="button" onClick={retry}>Повторить загрузку</button>{!catalogue&&<Link className="u-text-link" to={studioPath}>К каталогу студий</Link>}</div>
  </div>:<div role="status" aria-label={label}>
   <span className="studio-load-status">{label}</span>
   <div aria-hidden="true" className="studio-load-content">
    {catalogue?<>
     <div className="studio-load-search"><Line/><Line size="medium"/><Block kind="button"/></div>
     <div className="studio-load-summary"><Line size="short"/></div>
     <div className="studio-load-catalogue-grid"><CatalogueCardSkeleton/><CatalogueCardSkeleton/><CatalogueCardSkeleton/></div>
    </>:view==='profile'?<><Line size="short"/><Line size="short"/><Block kind="heading"/><Line/><Block kind="button"/><Line size="medium"/><div className="studio-load-divider"/><Block kind="heading"/><Block kind="photo"/></>:
      view==='reader'?<><Line size="short"/><Block kind="heading"/><Line size="medium"/><Block kind="photo"/><Line/><Line/></>:
      <><Line size="short"/><Block kind="heading"/><Line/><Block kind="field"/><Block kind="field"/><Block kind="field"/><Block kind="button"/></>}
   </div>
  </div>}
 </section>;
}

/** Placeholder for protected writer/preview before the cabinet has resolved. */
export function StudioAuthorStatus({preview=false,retry,unavailable=false}:{preview?:boolean;retry?:()=>void;unavailable?:boolean}){
 const label=preview?'Загружаем работу…':'Открываем редактор…';
 if(retry)return <section className="studio-author-status"><p role="alert">{preview?'Не удалось загрузить работу.':'Не удалось загрузить кабинет.'}</p><button className="u-btn u-quiet" type="button" onClick={retry}>Повторить</button></section>;
 if(unavailable)return <p className="studio-author-status">Работа недоступна для {preview?'предпросмотра':'редактирования'}.</p>;
 return <div className="studio-author-status" role="status" aria-label={label}><span className="studio-load-status">{label}</span><div aria-hidden="true" className="studio-load-content">
    <Line size="short"/><Block kind="heading"/>{preview?<Block kind="photo"/>:<Block kind="field"/>}<Line/><Line size="medium"/><Line/>
 </div></div>;
}
