import type {ArticleBlock} from './journal-api';

export const ARTICLE_BLOCK_LIMIT=40;
export const PARAGRAPH_LIMIT=2500;
export const paragraph=(text=''):ArticleBlock=>({kind:'paragraph',text});
export const isText=(block:ArticleBlock|undefined):block is Extract<ArticleBlock,{text:string}>&{kind:'paragraph'|'heading'|'quote'}=>
 block?.kind==='paragraph'||block?.kind==='heading'||block?.kind==='quote';

export function replaceArticleBlocks(blocks:ArticleBlock[],index:number,count:number,replacement:ArticleBlock[]){
 return [...blocks.slice(0,index),...replacement,...blocks.slice(index+count)];
}

/** Split plain text only. Clipboard HTML is intentionally neither read nor rendered. */
export function pasteParagraphs(text:string,start:number,end:number,clipboard:string):ArticleBlock[]{
 const lines=clipboard.replace(/\r\n?/g,'\n').split(/\n(?:[ \t]*\n)*/);
 lines[0]=text.slice(0,start)+lines[0];
 lines[lines.length-1]+=text.slice(end);
 return lines.map(paragraph);
}

export function insertArticlePhoto(blocks:ArticleBlock[],index:number,photo:Extract<ArticleBlock,{kind:'image'}>){
 return replaceArticleBlocks(blocks,Math.max(0,Math.min(index,blocks.length)),0,[photo]);
}

/** Pending media occupies a gap, not a document block. Map the gap through each
 * splice (including Enter, paste and paragraph joins); never send it to the API. */
export function shiftPhotoGap(at:number,index:number,removed:number,added:number){
 if(at<=index)return at;
 if(at<=index+removed)return index+added;
 return at+added-removed;
}
