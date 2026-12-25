import {useRef} from 'react';
import {PremiumNavigation,Link} from '../public/PremiumUI';
import {usePublicResource} from '../public/use-public-resource';
import {useStudioCabinet} from './StudioCabinet';
import {studioCabinetPath} from './studio-model';
import {readWorkRecovery,studioDraftKey} from './studio-document-draft';
import {verifiedStudioCabinet} from './studio-save-receipt';
import StudioWorkWriter from './StudioWorkWriter';
import {StudioAuthorStatus,StudioRouteStyles} from './StudioRouteShell';

/** Separate protected author workspace: the public header, tabs and mobile dock do not mount. */
export default function StudioWriterRoute({account,path,go}:{account:string;path:string;go:(path:string)=>void}){
 const params=new URLSearchParams(path.split('?')[1]??''),author=params.get('author'),target=params.get('work');
 const isPreview=path.split('?')[0]==='/participant/studio/draft-preview',openedFrom=useRef<string|null>(null);
 const query=new URLSearchParams({author:author??'',work:target??''}).toString();
 const editPath='/participant/studio/write?'+query,previewPath='/participant/studio/draft-preview?'+query;
 function showPreview(){openedFrom.current=editPath;go(previewPath)}
 function resume(){
  if(openedFrom.current===editPath){history.back();return}
  // Direct/reloaded preview has no known previous editor entry. Replace only this private route.
  history.replaceState(history.state,'',editPath);window.dispatchEvent(new PopStateEvent('popstate'));
 }
 const resources=useStudioCabinet(account),settings=usePublicResource<{settings?:{features?:{usdPro?:boolean}}}>('/site-settings/public?view=compact');
 const raw=resources.data?.items.find(c=>c?.id===author);
 const card=typeof author==='string'&&verifiedStudioCabinet(raw,author,true)?raw:undefined,work=card?.profile.works?.find(w=>w.id===target);
 // If an approved owner's work was withdrawn in another tab, do not strand
 // its still-local manuscript behind a 'not found' after a reload.
 const localOnly=!!(card&&target&&target!=='new'&&!work&&readWorkRecovery(studioDraftKey(account,card.id,target),target));
 const waiting=resources.loading||settings.loading,failed=resources.failed||settings.failed||Boolean(raw?.canComposeStudioWork&&!card);
 const ready=!waiting&&!failed&&settings.data?.settings?.features?.usdPro===true&&card?.canComposeStudioWork&&card.revision&&(work||target==='new'||localOnly);
 return <PremiumNavigation.Provider value={go}><StudioRouteStyles/>{ready&&card?
  <StudioWorkWriter previewing={isPreview} showPreview={showPreview} resume={resume} key={[account,author,target].join(':')} card={card} account={account} work={work} requestedId={target==='new'?undefined:target??undefined}/>:
  <main className="studio-author-route"><header><Link to={studioCabinetPath}>В кабинет студии</Link><h1>{isPreview?'Предпросмотр работы':'Редактор работы'}</h1></header>
   <StudioAuthorStatus retry={!waiting&&failed?()=>{resources.retry();settings.retry()}:undefined} unavailable={!waiting&&!failed}/>
  </main>}</PremiumNavigation.Provider>;
}
