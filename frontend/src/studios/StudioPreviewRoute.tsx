import {useEffect,useRef} from 'react';
import {PremiumNavigation,Link} from '../public/PremiumUI';
import {usePublicResource} from '../public/use-public-resource';
import {PhotoPreview,useStudioCabinet} from './StudioCabinet';
import {StudioWorkArticle} from './StudioPortfolio';
import {studioCabinetPath} from './studio-model';
import {readStudioPreview} from './studio-preview-navigation';
import './studio-preview.css';
import {useOwnerPortfolioWork} from './use-owner-portfolio-work';
import {StudioAuthorStatus,StudioRouteStyles} from './StudioRouteShell';

export default function StudioPreviewRoute({account,path,go}:{account:string;path:string;go:(path:string)=>void}){
 const params=new URLSearchParams(path.split('?')[1]),author=params.get('author'),id=params.get('work');
 const cabinet=useStudioCabinet(account),settings=usePublicResource<{settings?:{features?:{usdPro?:boolean}}}>('/site-settings/public?view=compact');
 const card=cabinet.data?.items.find(c=>c.id===author);
 const canonical=useOwnerPortfolioWork(!cabinet.loading&&!cabinet.failed&&card?.portfolioProtocol===2?card.id:undefined,id??undefined);
 const work=card?.portfolioProtocol===2?canonical.data?.detail?.item.work:card?.profile.works?.find(w=>w.id===id);
 const waiting=cabinet.loading||settings.loading||canonical.loading,failed=cabinet.failed||settings.failed||canonical.failed;
 const title=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{title.current?.focus({preventScroll:true});},[]);
 function back(){
  const visit=readStudioPreview(account);
  if(visit?.target===path&&visit.author===author){history.back();return;}
  go(studioCabinetPath);
 }
 return <PremiumNavigation.Provider value={go}><StudioRouteStyles/><main className="usd usd-studio-private-preview">
  <header><button type="button" className="u-text-link" onClick={back}>← В кабинет студии</button>
   <h1 tabIndex={-1} ref={title}>Предпросмотр работы</h1></header>
  {waiting?<StudioAuthorStatus preview/>:failed?<StudioAuthorStatus preview retry={()=>{cabinet.retry();settings.retry();canonical.retry();}}/>:
   settings.data?.settings?.features?.usdPro===true&&card&&work?
   <StudioWorkArticle studioId={card.id} studioName={card.name} work={work} previewPhoto={({id,alt,caption,hero})=>
    <figure className={'usd-studio-work-figure'+(hero?' usd-studio-work-hero':'')}>
     <PhotoPreview studioId={card.id} photo={{id,caption:alt}}/>{caption&&<figcaption>{caption}</figcaption>}
    </figure>}/>:<p>Работа недоступна для предпросмотра. <Link className="u-text-link" to={studioCabinetPath}>Открыть кабинет</Link></p>}
 </main></PremiumNavigation.Provider>;
}
