import {createContext,useContext,type ReactNode,type ComponentType} from 'react';
import {BookOpenText,ClipboardCheck,MessageCircle} from 'lucide-react';
import NewsPage from './NewsPage';
import {WikiModeration} from '../wiki/WikiModeration';
import WikiForumAdmin from '../wiki-forum/WikiForumAdmin';
import InternalLink from '../navigation/InternalLink';
import {wikiAdminPath,type WikiAdminTab} from './wiki-admin-route';
import './wiki-admin-workspace.css';

type FrameProps={title:string;subtitle:string;action?:ReactNode;children:ReactNode;showHelp?:boolean;className?:string};
type Props={
 tab:WikiAdminTab;accountId:string;go:(path:string)=>void;
 PageFrame:ComponentType<any>;PanelTitle:ComponentType<any>;LoadingPage:ComponentType<any>;Empty:ComponentType<any>;formatDate:(value:string)=>string;
};
const tabs=[
 {id:'articles',label:'Статьи редакции',detail:'Материалы, черновики, публикации',icon:BookOpenText},
 {id:'moderation',label:'Заявки и редакция',detail:'Проверка материалов участников',icon:ClipboardCheck},
 {id:'forum',label:'Форум',detail:'Жалобы, обсуждения, категории',icon:MessageCircle},
] as const;
const frameContext=createContext<Pick<Props,'tab'|'go'|'PageFrame'>|null>(null);
function WikiFrame({children,action,className}:FrameProps){
 const ctx=useContext(frameContext);
 if(!ctx)return null;
 const {tab,go,PageFrame}=ctx;
 const subtitle=tabs.find(item=>item.id===tab)?.detail??'Управление базой знаний';
 return <PageFrame title="База знаний USD" subtitle={subtitle} action={action} showHelp={false}
  className={['wiki-admin-workspace',className].filter(Boolean).join(' ')}>
  <nav className="wiki-admin-tabs" aria-label="Разделы базы знаний">
   {tabs.map(({id,label,detail,icon:Icon})=><InternalLink key={id} href={wikiAdminPath(id)} go={go}
    className="wiki-admin-tab" aria-current={tab===id?'page':undefined}
    onClick={event=>{if(tab===id&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey)event.preventDefault()}}>
    <Icon size={20} aria-hidden="true"/><span><strong>{label}</strong><small>{detail}</small></span>
   </InternalLink>)}
  </nav>
  {children}
 </PageFrame>;
}
export default function WikiAdminWorkspace({tab,accountId,go,PageFrame,PanelTitle,LoadingPage,Empty,formatDate}:Props){
 return <frameContext.Provider value={{tab,go,PageFrame}}>
  {tab==='articles'?<NewsPage key={'wiki:'+accountId} accountId={accountId} go={go} fixedScope="wiki" initialScope="wiki"
    PageFrame={WikiFrame} PanelTitle={PanelTitle} LoadingPage={LoadingPage} Empty={Empty} formatDate={formatDate}/>:
   tab==='moderation'?<WikiFrame title="Заявки и редакция" subtitle="Статьи участников"><WikiModeration key={accountId}/></WikiFrame>:
   <WikiForumAdmin key={accountId} PageFrame={WikiFrame}/>}
 </frameContext.Provider>;
}
