import {toSavedArticleBlocks,fromArticleBlocks,type DocumentBlock} from './document-engine/model.ts';
import {countJournalCharacters,hasJournalText} from './journal-editing.ts';

export type JournalRemoteVersion={id:string;draftRevision:number;legacyVersion:number};
export type JournalAuthorDraft=JournalRemoteVersion&{
 format:2;title:string;document:{format:2;blocks:DocumentBlock[]};published:boolean;hasDraft?:boolean;conflict:boolean;
 current?:{title:string;document:{format:2;blocks:DocumentBlock[]}};
};
export type JournalManuscript={title:string;blocks:DocumentBlock[]};
export type JournalPublishRequest=JournalRemoteVersion&{requestKey:string};
export type JournalTabDraft=JournalManuscript&{requestKey:string;remote?:JournalRemoteVersion;pendingPublication?:JournalPublishRequest;photos?:{id:string;at:number;name:string;size:number|null}[]};
export type JournalWriterIdentity={accountId:string;carId:string;entryId:string};
const key=({accountId,carId,entryId}:JournalWriterIdentity)=>'usd-unified-journal-tab:'+JSON.stringify([accountId,carId,entryId]);
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const validRevision=(value:unknown,min:number)=>Number.isSafeInteger(value)&&Number(value)>=min;
function validVersion(value:unknown){
 const v=value as JournalRemoteVersion|undefined;
 return !!v&&uuid.test(v.id)&&validRevision(v.draftRevision,0)&&validRevision(v.legacyVersion,1);
}
export function readTabDraft(scope:JournalWriterIdentity):JournalTabDraft|null{
 try{
  const raw=window.sessionStorage.getItem(key(scope));
  if(!raw||raw.length>524288)return null;
  const item=JSON.parse(raw) as JournalTabDraft;
  if(!item||typeof item.title!=='string'||!uuid.test(item.requestKey)||!Array.isArray(item.blocks)||item.blocks.length>256||
     item.remote!==undefined&&!validVersion(item.remote)||scope.entryId&&item.remote?.id!==scope.entryId||
     item.pendingPublication!==undefined&&(!validVersion(item.pendingPublication)||!uuid.test(item.pendingPublication.requestKey)||
      item.pendingPublication.id!==item.remote?.id||item.pendingPublication.legacyVersion!==item.remote?.legacyVersion||
      item.pendingPublication.draftRevision!==item.remote?.draftRevision)||
     item.photos!==undefined&&(!Array.isArray(item.photos)||item.photos.length>8||item.photos.some(p=>!p||
      !/^[a-z0-9._-]{1,250}$/i.test(p.id)||!validRevision(p.at,0)||p.at>item.blocks.length||typeof p.name!=='string'||p.name.length>255||
      p.size!==null&&!validRevision(p.size,1))))return null;
  fromArticleBlocks(item.blocks);
  return item;
 }catch{return null}
}
export function writeTabDraft(scope:JournalWriterIdentity,draft:JournalTabDraft){
 try{
  const raw=JSON.stringify(draft);
  if(raw.length>524288)return false;
  window.sessionStorage.setItem(key(scope),raw);return true;
 }catch{return false}
}
export function clearTabDraft(scope:JournalWriterIdentity){
 try{window.sessionStorage.removeItem(key(scope))}catch{/* Browser storage is optional. */}
}
export function writerPayload(draft:JournalManuscript){
 const groups=new Set<string>();
 let previous:string|undefined,active:string|undefined;
 const blocks=toSavedArticleBlocks(fromArticleBlocks(draft.blocks)).map(block=>{
  if(block.kind!=='image'||!block.galleryId){previous=active=undefined;return block}
  const group=block.galleryId;
  if(group!==previous){active=groups.has(group)?undefined:group;groups.add(group)}
  previous=group;
  if(active)return block;
  // Moving a photo outside its gallery makes that photo a standalone image.
  const {galleryId,...single}=block;void galleryId;return single;
 });
 return {title:draft.title.trim(),blocks};
}
export function writerLengthProblem({title,blocks}:JournalManuscript){
 if(title.length>120)return 'Сократите заголовок до 120 символов.';
 if(blocks.length>40)return 'В статье может быть не больше 40 блоков.';
 if(blocks.filter(b=>b.kind==='image').length>8)return 'В статье может быть не больше 8 фотографий.';
 let extra=0;
 for(const block of blocks){
  if(block.kind==='image'){
   if(block.alt.trim().length>180||block.caption.trim().length>240)return 'Описание фото: до 180 символов. Подпись: до 240.';
   continue;
  }
  if(block.kind==='link'){if(!hasJournalText(block.text)||block.text.length>140)return 'Укажите текст ссылки, не длиннее 140 символов.';continue}
  const limit=block.kind==='heading'?120:block.kind==='quote'?1000:block.kind==='paragraph'?2500:240;
  const rows=block.kind==='list'?block.items:[block.text];
  if(block.kind==='list'&&rows.length>12)return 'В одном списке может быть до 12 пунктов.';
  if(rows.some(row=>row.length>limit))return block.kind==='paragraph'?'Разделите длинный абзац: в одном абзаце до 2 500 символов.':'Сократите текст в длинном фрагменте.';
  const marked=block.kind==='list'?block.itemRuns:block.runs?[block.runs]:undefined;
  marked?.forEach((runs,i)=>{
   const overflow=runs.reduce((n,r)=>n+r.text.length,0)-rows[i].length;
   if(runs.length>Math.min(rows[i].length+16,512)||overflow>16)extra=12001;
   else extra+=overflow+runs.reduce((n,r)=>n+(r.href?.length??0),0);
  });
 }
 const count=countJournalCharacters(blocks)+extra;
 return count>12000?'В статье может быть до 12 000 знаков. Текст остаётся в редакторе.':'';
}
export function writerPublicationProblem(draft:JournalManuscript,canSubmit:boolean,canPublishPhotos:boolean){
 if(!canSubmit)return 'Для публикации откройте профиль и автомобиль в настройках доступа.';
 if(!hasJournalText(draft.title))return 'Добавьте заголовок статьи.';
 const photos=draft.blocks.filter(b=>b.kind==='image');
 if(photos.length&&!canPublishPhotos)return 'Для публикации разрешите показ фотографий автомобиля.';
 if(photos.some(photo=>!hasJournalText(photo.alt)))return 'Добавьте описание каждой фотографии через её настройки.';
 if(!draft.blocks.some(b=>b.kind==='image'||b.kind==='list'&&b.items.some(hasJournalText)||
    (b.kind==='paragraph'&&b.variant!=='divider'||b.kind==='quote'||b.kind==='link')&&hasJournalText(b.text))){
  return 'Добавьте в статью текст или фото.';
 }
 return '';
}
export function sameJournalRevision(a:JournalRemoteVersion|undefined,b:JournalRemoteVersion|undefined){
 return a?.id===b?.id&&a?.draftRevision===b?.draftRevision&&a?.legacyVersion===b?.legacyVersion;
}
