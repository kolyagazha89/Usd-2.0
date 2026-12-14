import {normalizeArticleBlocks,readArticleBlocks} from './journal-content';

const article='ed1882ca-fc8e-41eb-960a-2db582917f88';
const asset='garage-journal-'+article+'-5f5797cc-9b5b-44dd-9b0a-3cedee5496a0';
const photo={kind:'image',assetId:asset,caption:' Детали ',alt:'Короб в багажнике'};
describe('structured journal articles',()=>{
 it('preserves mixed sequence and strips image blocks when the owner closes photo access',()=>{
  const mixed=[{kind:'heading',text:' До начала '},photo,{kind:'paragraph',text:'Проверили крепление.'}];
  expect(normalizeArticleBlocks(mixed,article).map(b=>b.kind)).toEqual(['heading','image','paragraph']);
  expect(readArticleBlocks(mixed,article,'',false).map(b=>b.kind)).toEqual(['heading','paragraph']);
  expect(normalizeArticleBlocks([photo],article)[0]).toMatchObject({caption:'Детали'});
 });
 it('rejects arbitrary URLs, foreign photos, duplicate slots and malformed blocks',()=>{
  expect(()=>normalizeArticleBlocks([{...photo,assetId:'https://example.invalid/a.png'}],article)).toThrow();
  expect(()=>normalizeArticleBlocks([photo],'4202a66c-9b89-42dc-9e83-ec950d1c945c')).toThrow();
  expect(()=>normalizeArticleBlocks([photo,photo],article)).toThrow();
  expect(()=>normalizeArticleBlocks([{kind:'html',text:'<marquee>'}],article)).toThrow();
 });
 it('keeps older text records without migrating content',()=>{
  expect(readArticleBlocks(null,article,'Старая запись')).toEqual([{kind:'paragraph',text:'Старая запись'}]);
 });
});

test('rich editorial blocks are plain text; active or credential URLs are rejected',()=>{
 const input=[{kind:'quote',text:'  Держит крепко. '},{kind:'list',items:[' Крепление ', 'Разъёмы']},
  {kind:'link',text:'Инструкция',href:'https://example.invalid/manual'}];
 expect(normalizeArticleBlocks(input,article)).toEqual([
  {kind:'quote',text:'Держит крепко.'},{kind:'list',items:['Крепление','Разъёмы']},
  {kind:'link',text:'Инструкция',href:'https://example.invalid/manual'},
 ]);
 for(const href of ['javascript:evil','http://example.invalid','https://user:pass@example.invalid','https://example.invalid/a b']){
  expect(()=>normalizeArticleBlocks([{kind:'link',text:'Перейти',href}],article)).toThrow();
 }
 expect(()=>normalizeArticleBlocks([{kind:'list',items:Array(13).fill('Пункт')}],article)).toThrow();
});
