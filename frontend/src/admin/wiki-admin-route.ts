/** Staff-only knowledge workspace. Legacy bookmarks remain aliases, never
 * user-directed redirects. The public /news?feed=wiki contract is unchanged. */
export type WikiAdminTab='articles'|'moderation'|'forum';
export const wikiAdminPath=(tab:WikiAdminTab='articles')=>tab==='articles'?'/admin/wiki':'/admin/wiki?tab='+tab;
export function wikiAdminTab(value:string):WikiAdminTab|null{
 const [raw,query='']=value.split('#',1)[0].split('?');
 const path=raw.replace(/\/$/,'');
 if(path==='/admin/wiki'){
  const tabs=new URLSearchParams(query).getAll('tab');
  return tabs.length===1&&(tabs[0]==='moderation'||tabs[0]==='forum')?tabs[0]:'articles';
 }
 if(path==='/admin/news'){
  const sections=new URLSearchParams(query).getAll('section');
  return sections.length===1&&sections[0]==='wiki'?'articles':null;
 }
 if(path==='/admin/wiki-forum')return 'forum';
 return null;
}
export function legacyWikiNotificationPath(kind:unknown,path:unknown):string|null{
 if(kind==='WIKI_REVIEW'&&(path==='/admin/news?section=wiki'||path===wikiAdminPath('moderation')))return wikiAdminPath('moderation');
 if(kind==='WIKI_FORUM_REPORT'&&(path==='/admin/wiki-forum'||path===wikiAdminPath('forum')))return wikiAdminPath('forum');
 return null;
}
