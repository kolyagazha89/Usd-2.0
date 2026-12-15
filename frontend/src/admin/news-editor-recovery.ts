import type {ArticleBlock} from '../garage-journal/journal-api';
import type {NewsItem} from './news-content-lifecycle';

export type SavedEditorialDraft={
 editing:NewsItem&{editorialId:string;draftBlocks?:ArticleBlock[]};
 baseline:string;
 chooseFilesAgain:boolean;
 savedAt:number;
};
const prefix='usd-editorial-tab-v1:';
export const editorialDraftKey=(id:string)=>prefix+encodeURIComponent(id);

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
