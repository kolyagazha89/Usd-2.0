import {useEffect,useState} from 'react';
import {apiReadStudioCatalog} from '../api';
import {Link} from '../public/PremiumUI';
import {StudioPortfolio} from './StudioPortfolio';
import {parsePublicPortfolio,publicPortfolioEndpoint,type PublicPortfolioPage} from './studio-portfolio-protocol';

function pagePath(path:string,page:number){const params=new URLSearchParams(path.split('?')[1]??'');if(page)params.set('portfolioPage',String(page));else params.delete('portfolioPage');return path.split('?')[0]+'?'+params;}
export function StudioPublicPortfolioPage({studioId,page,path,onOpen}:{studioId:string;page:number;path:string;onOpen:(href:string)=>void}){
 const [snapshot,setSnapshot]=useState<PublicPortfolioPage>(),[error,setError]=useState(false),[revision,retry]=useState(0);
 useEffect(()=>{
  let alive=true;setSnapshot(undefined);setError(false);
  apiReadStudioCatalog<unknown>(publicPortfolioEndpoint(studioId,page)).then(value=>{if(alive){const parsed=parsePublicPortfolio(value,page);setSnapshot(parsed??undefined);setError(!parsed);}},()=>{if(alive)setError(true)});
  return()=>{alive=false};
 },[studioId,page,revision]);
 useEffect(()=>{const restored=(event:PageTransitionEvent)=>{if(event.persisted){setSnapshot(undefined);retry(n=>n+1)}};const foreground=()=>{if(document.visibilityState==='visible'){setSnapshot(undefined);retry(n=>n+1)}};window.addEventListener('pageshow',restored);document.addEventListener('visibilitychange',foreground);window.addEventListener('usd:participant-publication-changed',foreground);return()=>{window.removeEventListener('pageshow',restored);document.removeEventListener('visibilitychange',foreground);window.removeEventListener('usd:participant-publication-changed',foreground)}},[]);
 // The authoritative profile advertised relational portfolio. Never fall back to a frozen JSON array.
 if(!snapshot||!snapshot.enabled||!snapshot.relational)return <section className="usd-studio-portfolio" id="studio-portfolio" aria-label="Примеры работ" tabIndex={-1}><h3>Примеры работ</h3>{error?<p role="alert">Не удалось загрузить портфолио. <button className="u-btn u-quiet" type="button" onClick={()=>retry(n=>n+1)}>Повторить</button></p>:snapshot?<p>Портфолио недоступно.</p>:<p role="status">Загружаем работы…</p>}</section>;
 const {items,total,previousPage,nextPage}=snapshot;
 return <>{items.length?<StudioPortfolio studioId={studioId} works={items} onOpen={onOpen}/>:<section className="usd-studio-portfolio" id="studio-portfolio" aria-label="Примеры работ" tabIndex={-1}><h3>Примеры работ</h3><p>{total?'На этой странице работ нет.':'Опубликованных работ пока нет.'}</p></section>}
 {(previousPage!==null||nextPage!==null)&&<nav className="studio-catalogue-pagination" aria-label="Страницы портфолио">{previousPage!==null?<Link to={pagePath(path,previousPage)} className="u-btn u-quiet">Назад</Link>:<span/>}<span role="status">{items.length?`${page*24+1}–${page*24+items.length} из ${total}`:'Страница недоступна'}</span>{nextPage!==null?<Link className="u-btn u-quiet" to={pagePath(path,nextPage)}>Дальше</Link>:<span/>}</nav>}</>;
}
