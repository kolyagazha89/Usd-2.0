import {studioCabinetPath} from './studio-model.ts';

const route='/participant/studio/preview';
export const studioPreviewPath=(author:string,work:string)=>route+'?'+new URLSearchParams({author,work});
export function studioPreviewSource(path:string){
 const [page,query]=path.split('?'),params=new URLSearchParams(query);
 if(params.get('cabinet')!=='1'||params.has('studio')||params.has('apply'))return studioCabinetPath;
 if(page==='/usd-pro'&&(!params.has('view')||params.get('view')==='studios'))return path;
 return page==='/partners'&&params.get('view')==='studios'?path:studioCabinetPath;
}

export type StudioProfileDraft={description:string;services:string;revision?:string};
type Visit={account:string;author:string;source:string;target:string;scroll:number;drafts:Map<string,StudioProfileDraft>};
let visit:Visit|undefined;
let canReturn=false;
export function beginStudioPreview(value:Visit){visit={...value,drafts:new Map(value.drafts)};canReturn=true;}
export function readStudioPreview(account:string){
 if(visit?.account!==account){visit=undefined;canReturn=false;}
 return canReturn?visit:undefined;
}
export function finishStudioPreview(account:string,author:string,path:string){
 if(visit?.account!==account||visit.source!==path)return;
 const draft=visit.drafts.get(author);
 const selected=author===visit.author&&canReturn;
 visit.drafts.delete(author);
 if(selected)canReturn=false;
 const result=selected||draft?{target:visit.target,scroll:selected?visit.scroll:undefined,draft}:undefined;
 if(!canReturn&&!visit.drafts.size)visit=undefined;
 return result;
}
