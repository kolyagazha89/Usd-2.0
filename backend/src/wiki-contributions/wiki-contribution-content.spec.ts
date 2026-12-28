import {normalizeWikiContribution,wikiDraftSearch} from './wiki-contribution-content';
const asset='bca94023-dbe4-433f-82cb-40a02cb367a1';
const content={title:'Ёмкость',excerpt:'Схема',topic:'BASICS',blocks:[{kind:'paragraph',text:'Полезный текст'},{kind:'image',assetId:asset,alt:'Схема',caption:'Фото'}],sources:[{label:'Руководство',href:'https://example.test/guide'}]};
describe('Wiki contribution content policy',()=>{
 it('requires owned images, nonempty text and confirmed sources for submission',()=>{
  expect(normalizeWikiContribution(content,new Set([asset]),true)).toMatchObject({title:'Ёмкость'});
  expect(()=>normalizeWikiContribution(content,new Set(),true)).toThrow();
  expect(()=>normalizeWikiContribution({...content,sources:[]},new Set([asset]),true)).toThrow();
  expect(()=>normalizeWikiContribution({...content,blocks:[content.blocks[1]]},new Set([asset]),true)).toThrow();
  expect(normalizeWikiContribution({...content,sources:[]},new Set([asset]),false).sources).toEqual([]);
 });
 it('rejects spoofed authors, duplicate/insecure links and unknown formatting',()=>{
  for(const raw of [{...content,author:'fake'},{...content,sources:[{label:'bad',href:'http://example.test'}]},{...content,sources:[content.sources[0],content.sources[0]]},{...content,sources:[{label:'bad',href:'https://user:pass@example.test'}]},{...content,blocks:[{kind:'paragraph',text:'x',html:'<script/>'}]}])
   expect(()=>normalizeWikiContribution(raw,new Set([asset]),true)).toThrow();
 });
 it('normalizes search using published text and Russian spelling',()=>{
  expect(wikiDraftSearch(normalizeWikiContribution(content,new Set([asset]),true))).toContain('емкость');
 });
});
