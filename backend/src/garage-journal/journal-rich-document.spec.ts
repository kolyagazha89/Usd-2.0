import {normalizeRichArticle} from './journal-rich-document';
import {normalizeArticleBlocks, readArticleBlocks} from './journal-content';

const article='ed1882ca-fc8e-41eb-960a-2db582917f88';
const galleryId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const photo=(suffix:string)=>({kind:'image',assetId:'garage-journal-'+article+'-5f5797cc-9b5b-44dd-9b0a-'+suffix,
 alt:'Монтаж системы',caption:'Подпись',galleryId});
const plain={kind:'paragraph',text:'До установки'};
const rich=[
 {...plain,runs:[{text:'До ',bold:true},{text:'установки',href:'https://example.invalid/part'}]},
 {kind:'heading',text:'Компоненты',level:3},
 {kind:'list',ordered:true,items:['Крепёж'],itemRuns:[[{text:'Крепёж',italic:true}]]},
 {kind:'paragraph',text:'—',variant:'divider'},
 photo('3cedee5496a0'),photo('3cedee5496a1'),
 {kind:'paragraph',text:'После\nзамера',runs:[{text:'После\nзамера',italic:true}]},
];

test('round-trips formatting without changing the existing text, links, or media projection',()=>{
 const first=normalizeRichArticle(rich,article);
 const second=normalizeRichArticle(first.blocks,article);
 expect(first).toEqual(second);
 expect(first.blocks).toEqual(rich);
 expect(first.legacyBlocks).toEqual(normalizeArticleBlocks(rich,article));
 expect(readArticleBlocks(first.legacyBlocks,article,'')).toEqual(first.legacyBlocks);
 expect(readArticleBlocks(first.legacyBlocks,article,'',false).some(row=>row.kind==='image')).toBe(false);
 expect(normalizeRichArticle([{...plain,text:'После установки'}],article).legacyHash).not.toEqual(normalizeRichArticle([plain],article).legacyHash);
 expect(normalizeRichArticle([{...plain,runs:[{text:'До установки',italic:true}]}],article).legacyHash)
   .toEqual(normalizeRichArticle([plain],article).legacyHash);
});

test.each([
 [{...plain,runs:[{text:'Другой текст'}]}],
 [{...plain,runs:[{text:'До установки',href:'http://example.invalid/'}]}],
 [{...plain,runs:[{text:'До установки',html:'not a supported field'}]}],
 [{...plain,runs:[{text:'До установки',bold:false}]}],
 [{kind:'heading',text:'Заголовок',level:1}],
 [{kind:'list',items:['Один'],itemRuns:[]}],
 [{...plain,variant:'divider'}],
 [photo('3cedee5496a0'),plain,photo('3cedee5496a1')],
 [photo('3cedee5496a0'),photo('3cedee5496a0')],
])('rejects invalid authored input without dropping adjacent content: %#', (...rows: unknown[])=>{
 // Jest expands each one-row case as arguments, so wrap only the given records.
 expect(()=>normalizeRichArticle(rows,article)).toThrow();
});

test('rejects a document above the shared limit after inline destinations are normalized',()=>{
 const value=Array.from({length:5},()=>({kind:'paragraph',text:'а'.repeat(2330),
  runs:[{text:'а'.repeat(2330),href:'https://example.invalid/'+ 'b'.repeat(100)}]}));
 expect(()=>normalizeArticleBlocks(value,article)).not.toThrow();
 expect(()=>normalizeRichArticle(value,article)).toThrow();
});

test('keeps an explicit cover on the selected article photo in both document formats',()=>{
 const next=[photo('3cedee5496a0'),{...photo('3cedee5496a1'),cover:true}];
 const result=normalizeRichArticle(next,article);
 expect(result.blocks).toEqual(next);
 expect(readArticleBlocks(result.legacyBlocks,article,'').map(block=>block.kind==='image'?block.cover:undefined)).toEqual([undefined,true]);
 expect(readArticleBlocks(result.legacyBlocks,article,'',false)).toEqual([]);
 expect(()=>normalizeRichArticle(next.map(block=>({...block,cover:true})),article)).toThrow();
 expect(()=>normalizeRichArticle([{...next[1],cover:'true'}],article)).toThrow();
});
