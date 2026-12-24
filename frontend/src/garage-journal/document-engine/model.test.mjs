import test from 'node:test';
import assert from 'node:assert/strict';
import {fromArticleBlocks,toArticleBlocks,toSavedArticleBlocks,safeDocumentLink} from './model.ts';
const cycle=blocks=>toArticleBlocks(fromArticleBlocks(blocks));
test('round trip does not reinterpret any of the six old kinds or private photo IDs',()=>{
 const old=[{kind:'heading',text:'Звук'},{kind:'paragraph',text:'Сначала\nсцена'},
 {kind:'list',items:['Один','Два']},{kind:'quote',text:'Замер'},
 {kind:'link',text:'Протокол',href:'https://example.test'},
 {kind:'image',assetId:'fixture-id',alt:'Система в багажнике',caption:'После сборки'}];
 assert.deepEqual(cycle(old),old);
});
test('all supported rich extensions retain the same legacy text, item, photo projection',()=>{
 const group='b2843a4e-7dc7-45dc-8fa9-e4025cc0ae49';
 const rich=[{kind:'paragraph',text:'Работа\nи тест',runs:[{text:'Работа\n',bold:true},{text:'и тест',italic:true,href:'https://example.test/r'}]},
 {kind:'heading',level:3,text:'Сцена'}, {kind:'list',ordered:true,items:['Замер','Итог'],itemRuns:[[{text:'Замер',bold:true}],[{text:'Итог'}]]},
 {kind:'paragraph',text:'—',variant:'divider'},
 {kind:'image',assetId:'first',alt:'Фронт',caption:'Спереди',galleryId:group},
 {kind:'image',assetId:'second',alt:'Тыл',caption:'Сзади',galleryId:group}];
 assert.deepEqual(cycle(rich),rich);
});
test('standalone links, dangling selection text and formatting errors never silently rewrite an existing article',()=>{
 assert.equal(safeDocumentLink('/relative'),null);assert.equal(safeDocumentLink('https://user@example.com/'),null);
 assert.throws(()=>fromArticleBlocks([{kind:'paragraph',text:'Старый текст',runs:[{text:'Другой'}]}]));
 assert.deepEqual(cycle([{kind:'paragraph',text:''}]),[{kind:'paragraph',text:''}]);
});
test('persisted legacy trims outer spaces; the rich editing projection keeps them',()=>{
 const p={kind:'paragraph',text:'Звук',runs:[{text:' Звук ',bold:true}]};
 const li={kind:'list',items:['Один'],itemRuns:[[{text:' Один ',italic:true}]]};
 assert.deepEqual(cycle([p,li]),[{...p,text:' Звук '},{...li,items:[' Один ']}]);
 assert.throws(()=>fromArticleBlocks([{...p,text:' Звук  не тот'}]));
});
test('local editing keeps the empty tail, only payload projection omits unfilled text/items',async()=>{
 const {toSavedArticleBlocks}=await import('./model.ts');
 const draft=[{kind:'list',ordered:true,items:['Один ',''],itemRuns:[[{text:'Один ',bold:true}],[]]},{kind:'paragraph',text:''}];
 const doc=fromArticleBlocks(draft);
 assert.deepEqual(toArticleBlocks(doc),draft);
 const saved=toSavedArticleBlocks(doc);
 assert.deepEqual(saved,[{kind:'list',ordered:true,items:['Один'],itemRuns:[[{text:'Один ',bold:true}]]}]);
 assert.deepEqual(toSavedArticleBlocks(fromArticleBlocks(saved)),saved);
 assert.deepEqual(toArticleBlocks(doc),draft);
});

test('preserves the cover mark independently of gallery and position',()=>{
 const chosen={kind:'image',assetId:'chosen',alt:'Второе фото',caption:'Подпись',cover:true};
 const rows=[{kind:'image',assetId:'first',alt:'Первое фото',caption:''},chosen];
 assert.deepEqual(toArticleBlocks(fromArticleBlocks(rows)),rows);
 assert.deepEqual(toSavedArticleBlocks(fromArticleBlocks(rows)),rows);
});
