import {baseKeymap,chainCommands,exitCode,setBlockType,toggleMark} from 'prosemirror-commands';
import {closeHistory,history,undo,redo} from 'prosemirror-history';
import {keymap} from 'prosemirror-keymap';
import {wrapInList,splitListItem,liftListItem} from 'prosemirror-schema-list';
import {EditorState,Plugin,PluginKey,Selection,TextSelection,type Command,type SelectionBookmark} from 'prosemirror-state';
import {EditorView,type NodeViewConstructor} from 'prosemirror-view';
import {documentSchema as s,fromArticleBlocks,toArticleBlocks,safeDocumentLink,type DocumentBlock} from './model.ts';

type Photo=Extract<DocumentBlock,{kind:'image'}>;
type Pending={id:string;pos:number};
type Bookmarks={selection:SelectionBookmark|null;pending:Pending[]};
const tracked=new PluginKey<Bookmarks>('usd-article-bookmarks');
type Meta={save?:true;clear?:true;add?:Pending;remove?:string};
const bookmarks=new Plugin<Bookmarks>({key:tracked,state:{
  init:()=>({selection:null,pending:[]}),apply(tr,prev,old){
    const meta=tr.getMeta(tracked) as Meta|undefined;
    const pending=prev.pending.flatMap(p=>{
      const at=tr.mapping.mapResult(p.pos,1);
      return at.deletedAcross||p.id===meta?.remove?[]:[{...p,pos:at.pos}];
    });
    if(meta?.add)pending.push(meta.add);
    const selection=meta?.clear?null:meta?.save?old.selection.getBookmark():prev.selection?.map(tr.mapping)??null;
    return {selection,pending};
  },
}});
const enterList:Command=(state,dispatch,view)=>{
  const {$from,empty}=state.selection;
  if(!empty||$from.depth<2||$from.node(-1).type!==s.nodes.list_item)return false;
  return ($from.parent.content.size===0?liftListItem(s.nodes.list_item):splitListItem(s.nodes.list_item))(state,dispatch,view);
};
const hardBreak:Command=(state,dispatch)=>{
  if(!state.selection.$from.parent.type.allowsMarkType(s.marks.strong))return false;
  if(dispatch)dispatch(state.tr.replaceSelectionWith(s.nodes.hard_break.create()).scrollIntoView());
  return true;
};
/** A caption or old standalone link must never turn into a new text block
 * merely because its author pressed Enter or changed the selected heading. */
const protectedBlock=(name:string)=>name==='photo'||name==='legacy_link';
const exitSingleLine:Command=(state,dispatch)=>{
  const {$from,$to,empty}=state.selection;
  if(!$from.sameParent($to)||!protectedBlock($from.parent.type.name))return false;
  if(dispatch){
    const tr=state.tr;
    if(!empty)tr.deleteSelection();
    const after=tr.mapping.map($from.after());
    if(tr.doc.nodeAt(after)?.type!==s.nodes.paragraph)tr.insert(after,s.nodes.paragraph.create());
    tr.setSelection(TextSelection.create(tr.doc,after+1));
    dispatch(tr.scrollIntoView());
  }return true;
};
const textTransform=(cmd:Command):Command=>(state,dispatch,view)=>{
  const {$from,from,to}=state.selection;
  let protectedRange=protectedBlock($from.parent.type.name);
  state.doc.nodesBetween(from,to,node=>{if(protectedBlock(node.type.name))protectedRange=true});
  return !protectedRange&&cmd(state,dispatch,view);
};
export const commands={
  strong:toggleMark(s.marks.strong),emphasis:toggleMark(s.marks.em),undo,redo,
  paragraph:textTransform(setBlockType(s.nodes.paragraph)),heading:textTransform(setBlockType(s.nodes.heading,{level:2})),
  subheading:textTransform(setBlockType(s.nodes.heading,{level:3})),quote:textTransform(setBlockType(s.nodes.quote)),
  bullets:textTransform(wrapInList(s.nodes.bullet_list)),numbering:textTransform(wrapInList(s.nodes.ordered_list)),
  divider:textTransform((state,dispatch)=>{if(dispatch)dispatch(state.tr.replaceSelectionWith(s.nodes.divider.create()).scrollIntoView());return true}),
  clearMarks:((state,dispatch)=>{
    const {from,to,empty}=state.selection;
    if(dispatch){const tr=state.tr;if(empty)tr.setStoredMarks([]);else tr.removeMark(from,to);dispatch(tr)}return true;
  }) as Command,
};
export function applyLink(raw:string):Command{return (state,dispatch)=>{
  const href=safeDocumentLink(raw);if(!href||state.selection.empty)return false;
  if(dispatch){const {from,to}=state.selection;dispatch(state.tr.addMark(from,to,s.marks.link.create({href})))}
  return true;
}}
type PhotoPreview={element:HTMLElement;dispose?:()=>void};
export interface DocumentEngineOptions{
  blocks:readonly DocumentBlock[];
  ariaLabel?:string;editable?:boolean;
  onChange?:(blocks:DocumentBlock[])=>void;
  /** Caller resolves a scoped photo via the already-authorized media API and
   * releases object URLs. Never trust a pasted HTML src for this node. */
  renderPhoto?:(photo:Photo)=>PhotoPreview;
  onFiles?:(files:File[],anchor:string)=>void;
}
const isImage=(f:File)=>f.type.startsWith('image/');
export function mountDocument(parent:HTMLElement,options:DocumentEngineOptions){
  const photoView:NodeViewConstructor=(node)=>{
    const dom=document.createElement('figure'),media=document.createElement('div'),caption=document.createElement('figcaption');
    dom.className='usd-document-figure';media.contentEditable='false';
    const preview=options.renderPhoto?.({kind:'image',assetId:node.attrs.assetId,alt:node.attrs.alt,caption:node.textContent});
    if(preview)media.append(preview.element);
    dom.append(media,caption);
    // Selecting a cover doesn't change the rendered photo; don't reload it or
    // collapse the inline image while the writer is still on the same page.
    return {dom,contentDOM:caption,update:next=>next.type===node.type&&
      next.attrs.assetId===node.attrs.assetId&&next.attrs.alt===node.attrs.alt&&next.attrs.galleryId===node.attrs.galleryId,
      ignoreMutation:mutation=>mutation.target===media||media.contains(mutation.target),
      stopEvent:event=>event.target instanceof Node&&media.contains(event.target)&&
        !(event.type==='dragstart'&&event.target instanceof HTMLImageElement),
      destroy:()=>preview?.dispose?.()};
  };
  const editorKeys=keymap({'Mod-z':undo,'Mod-y':redo,'Shift-Mod-z':redo,'Mod-b':commands.strong,'Mod-i':commands.emphasis,
    'Enter':chainCommands(exitSingleLine,enterList),'Shift-Enter':chainCommands(exitSingleLine,exitCode,hardBreak)});
  const state=EditorState.create({schema:s,doc:fromArticleBlocks(options.blocks),plugins:[bookmarks,history(),editorKeys,keymap(baseKeymap)]});
  const capture=(files:File[],pos:number)=>{
    if(view.isDestroyed||!options.onFiles||!files.length||!view.editable)return false;
    const id=crypto.randomUUID();
    const at=view.state.doc.resolve(pos);
    if(at.depth&&protectedBlock(at.parent.type.name))pos=at.after();
    view.dispatch(view.state.tr.setMeta(tracked,{add:{id,pos}} satisfies Meta));
    options.onFiles(files,id);return true;
  };
  const view=new EditorView(parent,{state,attributes:{'aria-label':options.ariaLabel??'Текст статьи',role:'textbox','aria-multiline':'true',lang:'ru',spellcheck:'true',class:'usd-document-surface'},
    editable:()=>options.editable!==false,nodeViews:{photo:photoView},
    dispatchTransaction(tr){
      const next=view.state.applyTransaction(tr);
      view.updateState(next.state);
      if(next.transactions.some(t=>t.docChanged))options.onChange?.(toArticleBlocks(next.state.doc));
    },
    handlePaste(v,event){
      const files=Array.from(event.clipboardData?.files??[]).filter(isImage);
      return capture(files,v.state.selection.from);
    },
    handleDrop(v,event,_slice,moved){
      if(moved)return false;
      const files=Array.from(event.dataTransfer?.files??[]).filter(isImage);
      const at=v.posAtCoords({left:event.clientX,top:event.clientY});
      return at!==null&&capture(files,at.pos);
    },
  });
  return {view,blocks:()=>toArticleBlocks(view.state.doc),
    run(cmd:Command){if(view.isDestroyed||!view.editable)return false;return cmd(view.state,view.dispatch,view)},
    setCover(id:string|null){
      if(view.isDestroyed||!view.editable)return false;
      const {doc,tr}=view.state;
      let found=id===null;
      doc.forEach(node=>{if(node.type===s.nodes.photo&&node.attrs.assetId===id)found=true});
      if(!found)return false;
      doc.forEach((node,pos)=>{if(node.type===s.nodes.photo){
        const cover=node.attrs.assetId===id;
        if(node.attrs.cover!==cover)tr.setNodeAttribute(pos,'cover',cover);
      }});
      if(tr.docChanged)view.dispatch(closeHistory(tr));
      return true;
    },
    saveSelection(){if(!view.isDestroyed)view.dispatch(view.state.tr.setMeta(tracked,{save:true} satisfies Meta))},
    restoreSelection(focus=true){
      if(view.isDestroyed)return false;
      const mark=tracked.getState(view.state)?.selection;if(!mark)return false;
      const tr=view.state.tr.setSelection(mark.resolve(view.state.doc)).setMeta(tracked,{clear:true} satisfies Meta);
      view.dispatch(tr);if(focus)view.focus();return true;
    },
    startPhotos(files:File[],gap?:number){
      const doc=view.state.doc;
      if(gap===undefined)return capture(files.filter(isImage),view.state.selection.from);
      if(!Number.isInteger(gap)||gap<0||gap>doc.childCount)return false;
      let pos=0;for(let i=0;i<gap;i++)pos+=doc.child(i).nodeSize;
      return capture(files.filter(isImage),pos);
    },
    photoGap(id:string){
      const anchor=tracked.getState(view.state)?.pending.find(a=>a.id===id);
      if(!anchor)return null;
      const at=view.state.doc.resolve(anchor.pos);
      return at.depth?at.index(0)+1:at.index(0);
    },
    cancelPhotos(id:string){if(!view.isDestroyed)view.dispatch(view.state.tr.setMeta(tracked,{remove:id} satisfies Meta))},
    /** Completing photos is one transaction; its caret is the original live
     * post-mapping selection, not the insertion position. Retry retains id. */
    insertPhotos(id:string,photos:Photo[]){
      if(view.isDestroyed)return false;
      const anchor=tracked.getState(view.state)?.pending.find(a=>a.id===id);
      if(!anchor||!photos.length||!view.editable)return false;
      const tr=closeHistory(view.state.tr),initial=view.state.selection.getBookmark();
      const resolved=tr.doc.resolve(anchor.pos);
      const nodes=photos.map(p=>s.nodes.photo.create({assetId:p.assetId,alt:p.alt,galleryId:p.galleryId??null},p.caption?s.text(p.caption):null));
      if(!resolved.depth)tr.insert(anchor.pos,nodes);
      else{
        tr.setSelection(Selection.near(resolved));
        for(const node of nodes)tr.replaceSelectionWith(node,false);
      }
      tr.setSelection(initial.map(tr.mapping).resolve(tr.doc));tr.setMeta(tracked,{remove:id} satisfies Meta);
      view.dispatch(tr);return true;
    },
    /** Exposed for test/document toolbars; a command may not blindly restore a
     * stale absolute DOM range after an upload or another transaction. */
    get textSelection(){return view.state.selection instanceof TextSelection},
    destroy(){view.destroy()},
  };
}
