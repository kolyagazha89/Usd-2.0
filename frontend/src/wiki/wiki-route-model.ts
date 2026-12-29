/** Canonical public Wiki routes; old news URLs remain safe, local aliases. */
export const wikiPath='/wiki';
export function canonicalWikiPath(path:string):string{
 const [route,query='']=path.split('?');
 const params=new URLSearchParams(query);
 if(route==='/news'&&params.get('feed')==='wiki'){
  params.delete('feed');
  return wikiPath+(params.size?'?'+params:'');
 }
 if(/^\/news\/wiki-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(route))return wikiPath+route.slice('/news'.length)+(query?'?'+query:'');
 return path;
}
