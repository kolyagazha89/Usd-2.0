import {writerPayload} from '../garage-journal/unified-journal-writer-model.ts';
import type {DocumentBlock,RichRun} from '../garage-journal/document-engine/model.ts';
import {validateDocument} from '../garage-journal/unified-editor-recovery.ts';
import type {StudioCabinetCard} from './StudioCabinet';
import {studioContact} from './studio-model.ts';
import {syncStudioProjectLink,type StudioDraft} from './studio-document-draft.ts';

const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const cleanText=(s:string)=>s.replace(/\r\n?/g,'\n').trim();
function stable(v:unknown):string|undefined {
 return JSON.stringify(v,(_key,value)=>record(value)?Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]])):value);
}
function canonicalBlock(block:DocumentBlock):DocumentBlock {
 const runs=(value:RichRun[])=>{
  const result:RichRun[]=[];
  for(const item of value){
   const next={...item,text:item.text.replace(/\r\n?/g,'\n'),...(item.href?{href:studioContact(item.href)}:{})},prior=result.at(-1);
   if(prior&&prior.bold===next.bold&&prior.italic===next.italic&&prior.href===next.href)prior.text+=next.text;
   else result.push(next);
  }
  return result;
 };
 switch(block.kind){
  case 'image':return {...block,alt:cleanText(block.alt),caption:cleanText(block.caption),...(block.galleryId?{galleryId:block.galleryId.toLowerCase()}:{})};
  case 'link':return {...block,text:cleanText(block.text),href:studioContact(block.href)};
  case 'list':return {...block,items:block.items.map(cleanText),...(block.itemRuns?{itemRuns:block.itemRuns.map(runs)}:{})};
  default:return {...block,text:cleanText(block.text),...(block.runs?{runs:runs(block.runs)}:{})};
 }
}
const string=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0;
const unique=(ids:string[])=>new Set(ids).size===ids.length;
const identity=(v:unknown):v is {id:string;title:string}=>record(v)&&string(v.id)&&string(v.title);
function readableWork(v:unknown){
 if(!record(v)||!identity(v))return false;
 const work=v as Record<string,unknown>,photos=work.photos===undefined?[]:work.photos;
 if(typeof work.description!=='string'||work.url!==undefined&&(!string(work.url)||!studioContact(work.url))||
    !Array.isArray(photos)||photos.length>6||!photos.every(p=>record(p)&&string(p.id)&&(p.caption===undefined||typeof p.caption==='string'))||
    !unique(photos.map(p=>p.id))||!work.url&&!photos.length)return false;
 if(work.articleFormat!==undefined&&work.articleFormat!==2)return false;
 if(work.articleBlocks===undefined)return work.articleFormat===undefined;
 const blocks=work.articleBlocks;
 if(!Array.isArray(blocks)||blocks.length===0||blocks.length>40||validateDocument({format:2,blocks},work.articleFormat!==2)!=='ok')return false;
 // validateDocument also accepts a non-published typing draft; the portfolio never stores empty text/list items.
 if(blocks.some(b=>b.kind==='list'?b.items.length<1||b.items.length>12||!b.items.every(string):
    b.kind!=='image'&&(!string(b.text)||b.variant==='divider'&&b.text!=='—')))return false;
 const imageIds=blocks.filter(b=>b.kind==='image').map(b=>b.assetId);
 return unique(imageIds)&&imageIds.length===photos.length&&imageIds.every(id=>photos.some(p=>p.id===id));
}
/** The PATCH may omit the separate archive. An authoritative GET must supply it before offering a comparison. */
export function verifiedStudioCabinet(v:unknown,studioId:string,requireArchive=false):v is StudioCabinetCard {
 if(!record(v)||v.id!==studioId||!string(v.name)||typeof v.description!=='string'||(v.canComposeStudioWork!==true&&!(v.ownerPublicProfile===false&&v.canComposeStudioWork===false))||
    typeof v.ownerHidden!=='boolean'||typeof v.isActive!=='boolean'||typeof v.isPublished!=='boolean'||
    typeof v.revision!=='string'||!/^[a-f0-9]{64}$/.test(v.revision)||!record(v.profile))return false;
 const p=v.profile,works=p.works,archive=v.archivedWorks;
 if(!string(p.city)||!string(p.contactUrl)||!studioContact(p.contactUrl)||!string(p.verifiedOn)||!Array.isArray(p.services)||
   !p.services.length||!p.services.every(string))return false;
 // A protocol-2 cabinet intentionally excludes authoritative works. The old
 // aggregate receipt remains strict; a mixed or unknown mode never passes.
 if(v.portfolioProtocol!==undefined)return v.portfolioProtocol===2&&works===undefined&&(archive===undefined?!requireArchive:Array.isArray(archive)&&archive.length===0);
 if(!Array.isArray(works)||works.length>8||!works.every(readableWork)||!unique(works.map(w=>w.id)))return false;
 return archive===undefined?!requireArchive:Array.isArray(archive)&&archive.length<=40&&archive.every(identity)&&
  unique([...works,...archive].map(w=>w.id));
}
/**
 * The visibility PATCH locks the same catalog revision and changes only the
 * owner visibility fields. Even a structurally valid but shortened portfolio
 * (or an unrelated profile update) cannot be this operation's receipt. A
 * fresh authenticated read, unlike the PATCH receipt, can observe later edits.
 */
export function verifiedStudioVisibilityReceipt(value:unknown,base:unknown,studioId:string,hidden:boolean):boolean {
 if(!verifiedStudioCabinet(value,studioId)||!verifiedStudioCabinet(base,studioId)||
    typeof base.ownerVisibilityVersion!=='number'||!Number.isSafeInteger(base.ownerVisibilityVersion)||
    base.ownerVisibilityVersion<0||base.ownerHidden===hidden||
    !Number.isSafeInteger(value.ownerVisibilityVersion)||value.ownerVisibilityVersion!==base.ownerVisibilityVersion+1||
    value.ownerHidden!==hidden||value.revision===base.revision)return false;
 return value.name===base.name&&value.description===base.description&&
  value.isPublished===base.isPublished&&value.isActive===base.isActive&&
  value.canComposeStudioWork===base.canComposeStudioWork&&value.canOrderStudioWorks===base.canOrderStudioWorks&&
  stable(value.profile)===stable(base.profile)&&
  (value.archivedWorks===undefined||stable(value.archivedWorks)===stable(base.archivedWorks));
}
/** Only the exact immutable manuscript in its own authenticated studio can acknowledge a write. */
export function studioWorkMatchesDraft(work:import('./studio-model').StudioWork|undefined,draft:StudioDraft):boolean{
 if(work?.id===draft.workId&&work.articleFormat===2&&Array.isArray(work.articleBlocks)){
  const body=writerPayload(syncStudioProjectLink(draft));
  const canonical=body.blocks.map(canonicalBlock);
  if(work.title===body.title&&(work.url==null||typeof work.url==='string')&&
     (work.url??'')===studioContact(draft.url.trim())&&stable(work.articleBlocks)===stable(canonical))return true;
 }
 return false;
}
export function studioSaveReceipt(value:unknown,studioId:string,draft:StudioDraft):'confirmed'|'unchanged'|'conflict'|'unknown' {
 if(!verifiedStudioCabinet(value,studioId)||value.portfolioProtocol===2)return 'unknown';
 if(studioWorkMatchesDraft(value.profile.works!.find(w=>w.id===draft.workId),draft))return 'confirmed';
 return value.revision===draft.revision?'unchanged':'conflict';
}

export function isStudioLogoId(value:unknown):value is string {
 return typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
}
/** Logo writes may change only the logo binding and revision, never manuscript,
 * order, visibility, owner rights or the separately administered fallback. */
export function verifiedStudioLogoReceipt(value:unknown,base:StudioCabinetCard,desired:string|null):value is StudioCabinetCard{
 if(!verifiedStudioCabinet(value,base.id)||value.canManageStudioLogo!==true||
   !isStudioLogoId(desired)&&desired!==null||(value.profile.logoPhotoId??null)!==desired||
   value.revision===base.revision||value.ownerHidden!==base.ownerHidden||value.ownerVisibilityVersion!==base.ownerVisibilityVersion||
   value.name!==base.name||value.description!==base.description||value.isActive!==base.isActive||value.isPublished!==base.isPublished||
   value.canOrderStudioWorks!==base.canOrderStudioWorks||value.canManageStudioVisibility!==base.canManageStudioVisibility||
   (value.photoUrl??null)!==(base.photoUrl??null))return false;
 const withoutLogo=({logoPhotoId:_,...profile}:StudioCabinetCard['profile'])=>profile;
 return stable(withoutLogo(value.profile))===stable(withoutLogo(base.profile))&&
  (value.archivedWorks===undefined||stable(value.archivedWorks)===stable(base.archivedWorks));
}


export type StudioProfileIntent={description:string;services:string[]};
export function studioProfileMatches(value:StudioCabinetCard,intent:StudioProfileIntent):boolean{
 return value.description===intent.description&&stable(value.profile.services)===stable(intent.services);
}
export type StudioProfileAttempt={intent:StudioProfileIntent;editDescription:boolean;editServices:boolean};
export function studioProfileAttempt(base:StudioCabinetCard,intent:StudioProfileIntent):StudioProfileAttempt{
 return {intent,editDescription:base.description!==intent.description,editServices:stable(base.profile.services)!==stable(intent.services)};
}
/** An independent edit after a lost response may legitimately change a field
 * the author never edited. Confirm the author's own outcome, not the old
 * untouched value of that field, from the fresh complete cabinet. */
export function studioProfileEditsMatch(value:StudioCabinetCard,attempt:StudioProfileAttempt):boolean{
 return (!attempt.editDescription||value.description===attempt.intent.description)&&
  (!attempt.editServices||stable(value.profile.services)===stable(attempt.intent.services));
}

/** Editing the description/services must not replace any other part of the
 * cabinet. A separately authenticated GET may, unlike this PATCH, observe
 * later changes to the archive, visibility, logo or portfolio. */
export function verifiedStudioProfileReceipt(value:unknown,base:StudioCabinetCard,intent:StudioProfileIntent):value is StudioCabinetCard{
 if(!verifiedStudioCabinet(value,base.id)||!studioProfileMatches(value,intent)||
   value.revision===base.revision&&!studioProfileMatches(base,intent)||
   value.ownerHidden!==base.ownerHidden||value.ownerVisibilityVersion!==base.ownerVisibilityVersion||
   value.name!==base.name||value.isActive!==base.isActive||value.isPublished!==base.isPublished||
   value.canOrderStudioWorks!==base.canOrderStudioWorks||value.canManageStudioVisibility!==base.canManageStudioVisibility||
   value.canManageStudioLogo!==base.canManageStudioLogo||(value.photoUrl??null)!==(base.photoUrl??null))return false;
 const withoutServices=({services:_,...profile}:StudioCabinetCard['profile'])=>profile;
 return stable(withoutServices(value.profile))===stable(withoutServices(base.profile))&&
  (value.archivedWorks===undefined||stable(value.archivedWorks)===stable(base.archivedWorks));
}
