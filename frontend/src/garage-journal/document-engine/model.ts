import {Schema, type Mark, type MarkSpec, type Node as DocNode, type NodeSpec} from 'prosemirror-model';

/** The wire format always retains a complete legacy projection. A v1 writer is
 * not safe for documents with extensions; negotiate version on save, not here. */
export type RichRun = {text:string;bold?:true;italic?:true;href?:string};
export type DocumentBlock =
  | {kind:'paragraph';text:string;runs?:RichRun[];variant?:'divider'}
  | {kind:'heading';text:string;runs?:RichRun[];level?:2|3}
  | {kind:'quote';text:string;runs?:RichRun[]}
  | {kind:'link';text:string;href:string}
  | {kind:'list';items:string[];ordered?:true;itemRuns?:RichRun[][]}
  | {kind:'image';assetId:string;alt:string;caption:string;galleryId?:string;cover?:true};

export function safeDocumentLink(raw:unknown):string|null {
  if(typeof raw!=='string'||raw.length>1000||/[\s\\\u0000-\u001f\u007f]/u.test(raw))return null;
  try {const u=new URL(raw);return u.protocol==='https:'&&u.hostname&&!u.username&&!u.password?u.href:null}
  catch{return null}
}
const nodes:Record<string, NodeSpec>={
  doc:{content:'block+'},
  paragraph:{content:'inline*',group:'block',parseDOM:[{tag:'p'}],toDOM:()=>['p',0]},
  heading:{content:'inline*',group:'block',defining:true,attrs:{level:{default:2}},
    parseDOM:[{tag:'h1',attrs:{level:2}},{tag:'h2',attrs:{level:2}},{tag:'h3',attrs:{level:3}}],
    toDOM:n=>[n.attrs.level===3?'h3':'h2',0]},
  quote:{content:'inline*',group:'block',defining:true,parseDOM:[{tag:'blockquote'}],toDOM:()=>['blockquote',0]},
  ordered_list:{content:'list_item+',group:'block',parseDOM:[{tag:'ol'}],toDOM:()=>['ol',0]},
  bullet_list:{content:'list_item+',group:'block',parseDOM:[{tag:'ul'}],toDOM:()=>['ul',0]},
  list_item:{content:'paragraph',defining:true,parseDOM:[{tag:'li'}],toDOM:()=>['li',0]},
  // A v1 standalone link is distinct from an inline link inside a paragraph.
  // Never deserialize a custom standalone-link or photo node from untrusted HTML.
  legacy_link:{content:'text*',marks:'',group:'block',attrs:{href:{}},toDOM:()=>['p',{'data-usd-standalone-link':''},0]},
  divider:{group:'block',atom:true,parseDOM:[{tag:'hr'}],toDOM:()=>['hr']},
  // The caption is real editable content, not a second textbox. The node view
  // resolves only the authorized media ID. Pasted HTML does not create media.
  photo:{group:'block',content:'text*',marks:'',isolating:true,defining:true,draggable:true,
    attrs:{assetId:{},alt:{default:''},galleryId:{default:null},cover:{default:false}},toDOM:()=>['figure',['figcaption',0]]},
  text:{group:'inline'},
  hard_break:{inline:true,group:'inline',selectable:false,parseDOM:[{tag:'br'}],toDOM:()=>['br']},
};
const marks:Record<string,MarkSpec>={
  strong:{parseDOM:[{tag:'strong'},{tag:'b'}],toDOM:()=>['strong',0]},
  em:{parseDOM:[{tag:'em'},{tag:'i'}],toDOM:()=>['em',0]},
  link:{attrs:{href:{}},inclusive:false,parseDOM:[{tag:'a[href]',getAttrs:dom=>{
    const href=safeDocumentLink(dom.getAttribute('href'));return href?{href}:false;
  }}],toDOM:m=>['a',{href:safeDocumentLink(m.attrs.href)??undefined,rel:'noopener noreferrer'},0]},
};
export const documentSchema=new Schema({nodes,marks});
const n=documentSchema.nodes,m=documentSchema.marks;
function inline(text:string,runs?:RichRun[]):DocNode[]{
  const markedText=runs?.map(r=>r.text).join('');
  if(markedText!==undefined&&markedText!==text&&markedText.trim()!==text){
    throw Error('Formatted text does not match the legacy projection.');
  }
  const result:DocNode[]=[];
  for(const r of runs??[{text}]){
    const marks:Mark[]=[];
    if(r.bold)marks.push(m.strong.create());
    if(r.italic)marks.push(m.em.create());
    if(r.href){if(!safeDocumentLink(r.href))throw Error('Invalid article link');marks.push(m.link.create({href:r.href}))}
    const lines=r.text.split('\n');
    lines.forEach((s,i)=>{if(i)result.push(n.hard_break.create(null,null,marks));if(s)result.push(documentSchema.text(s,marks))});
  }return result;
}
const textNodes=(text:string)=>text?[documentSchema.text(text)]:[];
export function fromArticleBlocks(blocks:readonly DocumentBlock[]):DocNode{
  const rows=blocks.map(b=>{
    switch(b.kind){
      case 'paragraph':return b.variant==='divider'?n.divider.create():n.paragraph.create(null,inline(b.text,b.runs));
      case 'heading':return n.heading.create({level:b.level??2},inline(b.text,b.runs));
      case 'quote':return n.quote.create(null,inline(b.text,b.runs));
      case 'link':if(!safeDocumentLink(b.href))throw Error('Invalid article link');return n.legacy_link.create({href:b.href},textNodes(b.text));
      case 'list':return (b.ordered?n.ordered_list:n.bullet_list).create(null,b.items.map((s,i)=>n.list_item.create(null,n.paragraph.create(null,inline(s,b.itemRuns?.[i])))));
      case 'image':return n.photo.create({assetId:b.assetId,alt:b.alt,galleryId:b.galleryId??null,cover:b.cover===true},textNodes(b.caption));
    }
  });
  const doc=n.doc.create(null,rows.length?rows:[n.paragraph.create()]);doc.check();return doc;
}
function inlineRuns(node:DocNode):RichRun[]{
  const runs:RichRun[]=[];
  node.forEach(child=>{
    const text=child.type===n.hard_break?'\n':child.text??'';
    const value:RichRun={text};
    for(const mark of child.marks){
      if(mark.type===m.strong)value.bold=true;
      if(mark.type===m.em)value.italic=true;
      if(mark.type===m.link)value.href=mark.attrs.href;
    }
    const last=runs.at(-1);
    if(last&&last.bold===value.bold&&last.italic===value.italic&&last.href===value.href)last.text+=text;
    else if(text)runs.push(value);
  });
  return runs;
}
const marked=(r:RichRun)=>Boolean(r.bold||r.italic||r.href);
function inlineText(node:DocNode){const runs=inlineRuns(node);return {text:runs.map(r=>r.text).join(''),...(runs.some(marked)?{runs}:{})}}
export function toArticleBlocks(doc:DocNode):DocumentBlock[]{
  const blocks:DocumentBlock[]=[];
  doc.forEach(b=>{
    if(b.type===n.paragraph)blocks.push({kind:'paragraph',...inlineText(b)});
    else if(b.type===n.heading)blocks.push({kind:'heading',...inlineText(b),...(b.attrs.level===3?{level:3 as const}:{})});
    else if(b.type===n.quote)blocks.push({kind:'quote',...inlineText(b)});
    else if(b.type===n.legacy_link)blocks.push({kind:'link',text:b.textContent,href:b.attrs.href});
    else if(b.type===n.divider)blocks.push({kind:'paragraph',text:'—',variant:'divider'});
    else if(b.type===n.photo)blocks.push({kind:'image',assetId:b.attrs.assetId,alt:b.attrs.alt,caption:b.textContent,...(b.attrs.cover===true?{cover:true as const}:{}),...(b.attrs.galleryId?{galleryId:b.attrs.galleryId}:{})});
    else if(b.type===n.bullet_list||b.type===n.ordered_list){
      const itemRuns:RichRun[][]=[];b.forEach(item=>itemRuns.push(inlineRuns(item.firstChild!)));
      blocks.push({kind:'list',items:itemRuns.map(r=>r.map(t=>t.text).join('')),...(b.type===n.ordered_list?{ordered:true as const}:{}),...(itemRuns.some(r=>r.some(marked))?{itemRuns}:{})});
    }else throw Error('Unsupported article document node');
  });
  return blocks;
}

/** Payload for the negotiated rich writer only. Never feed this back into a
 * running EditorView: local draft/history includes empty paragraphs and items.
 * Invalid data (lengths, permissions, duplicates) is not truncated to fit. */
export function toSavedArticleBlocks(doc:DocNode):DocumentBlock[]{
  const saved:DocumentBlock[]=[];
  for(const block of toArticleBlocks(doc)){
    if(block.kind==='list'){
      const items:string[]=[];const itemRuns:RichRun[][]=[];
      block.items.forEach((v,i)=>{const text=v.trim();if(!text)return;
        items.push(text);if(block.itemRuns)itemRuns.push(block.itemRuns[i]);});
      if(items.length)saved.push({kind:'list',items,...(block.ordered?{ordered:true as const}:{}),
        ...(block.itemRuns&&itemRuns.some(rs=>rs.some(marked))?{itemRuns}:{})});
    }else if(block.kind==='paragraph'||block.kind==='heading'||block.kind==='quote'){
      const text=block.text.trim();if(text)saved.push({...block,text});
    }else saved.push(block);
  }
  return saved;
}
