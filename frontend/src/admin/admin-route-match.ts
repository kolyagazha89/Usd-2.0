/** Match a known admin route or a descendant, not similarly named routes. */
export function adminRouteMatches(path:string,root:string){
 const pathname=path.split(/[?#]/,1)[0].replace(/\/$/,'');
 return pathname===root||pathname.startsWith(root+'/');
}
const stageTools=new Set(['new','edit','classes','poster']);
export function adminStageDetailId(path:string):string|null{
 const match=/^\/admin\/stages\/([^/]+)\/?$/.exec(path.split(/[?#]/,1)[0]);
 if(!match||stageTools.has(match[1]))return null;
 try{
  const id=decodeURIComponent(match[1]);
  return !id||/[\\/]/.test(id)?null:id;
 }catch{return null}
}
