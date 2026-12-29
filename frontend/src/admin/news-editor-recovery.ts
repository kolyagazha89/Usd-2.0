import type {ArticleBlock} from '../garage-journal/journal-api';
import type {NewsItem} from './news-content-lifecycle';

export type SavedEditorialDraft={
 editing:NewsItem&{editorialId:string;draftBlocks?:ArticleBlock[]};
 baseline:string;
 chooseFilesAgain:boolean;
 savedAt:number;
};
const prefix='usd-editorial-tab-v1:';
export type EditorialDraftScope='news'|'wiki';
export const editorialDraftKey=(id:string,scope?:EditorialDraftScope)=>prefix+encodeURIComponent(id)+(scope?':'+scope:'');

export function readEditorialDraft(key:string):SavedEditorialDraft|null{
 try{
  const raw=sessionStorage.getItem(key);
  if(!raw||raw.length>300000)return null;
  const draft=JSON.parse(raw);
  if(!draft||typeof draft.baseline!=='string'||typeof draft.chooseFilesAgain!=='boolean'||!Number.isFinite(draft.savedAt)||
    Date.now()-draft.savedAt>86400000||typeof draft.editing?.editorialId!=='string'||
    typeof draft.editing?.title!=='string'||(draft.editing.id!==undefined&&typeof draft.editing.id!=='string')||
    (draft.editing.draftBlocks!==undefined&&(!Array.isArray(draft.editing.draftBlocks)||draft.editing.draftBlocks.length>40)))return null;
  return draft;
 }catch{return null;}
}

export function storeEditorialDraft(key:string,editing:SavedEditorialDraft['editing'],baseline:string,chooseFilesAgain:boolean){
 try{
  const {file,...storable}=editing;
  const data:SavedEditorialDraft={editing:storable,baseline,chooseFilesAgain,savedAt:Date.now()};
  const raw=JSON.stringify(data);
  if(raw.length>300000)return false;
  sessionStorage.setItem(key,raw);return true;
 }catch{return false;}
}

export function clearEditorialDraft(key:string){
 try{sessionStorage.removeItem(key);}catch{/* Browser storage is optional. */}
}

/** Migrate only the matching old tab-local draft; never overwrite another
 * scoped copy or discard a legacy draft if local storage is unavailable. */
const matchesScope=(draft:SavedEditorialDraft,scope:EditorialDraftScope)=>Boolean(draft.editing.wiki)===(scope==='wiki');
export function readEditorialScopeDraft(id:string,scope:EditorialDraftScope):SavedEditorialDraft|null{
 const target=editorialDraftKey(id,scope),scoped=readEditorialDraft(target);
 if(scoped)return matchesScope(scoped,scope)?scoped:null;
 const old=editorialDraftKey(id),legacy=readEditorialDraft(old);
 if(!legacy||!matchesScope(legacy,scope))return null;
 try{
  const raw=sessionStorage.getItem(old);
  if(raw){sessionStorage.setItem(target,raw);if(sessionStorage.getItem(target)===raw)sessionStorage.removeItem(old)}
 }catch{/* Leave the original available until an intentional save/discard. */}
 return legacy;
}
export function clearEditorialScopeDraft(id:string,scope:EditorialDraftScope){
 const target=editorialDraftKey(id,scope),scoped=readEditorialDraft(target);
 if(!scoped||matchesScope(scoped,scope))clearEditorialDraft(target);
 const old=editorialDraftKey(id),legacy=readEditorialDraft(old);
 if(legacy&&matchesScope(legacy,scope))clearEditorialDraft(old);
}
