import test from 'node:test';
import assert from 'node:assert/strict';
import {wikiDraftPayload,wikiSubmissionReadiness} from '../src/wiki/wiki-contribution-model.ts';
import {wikiCatalogPath,wikiCatalogReturnPath,wikiReaderPath} from '../src/wiki/wiki-model.ts';
const draft={title:'Настройка усилителя',excerpt:'',topic:'INSTALLATION',blocks:[{kind:'paragraph',text:'Проверьте питание'}],sources:[{label:'Руководство',href:'https://example.test/guide'}]};
test('author draft readiness reflects actual title, meaningful text and checked source requirements',()=>{
 assert.deepEqual(wikiSubmissionReadiness(draft),{title:true,text:true,source:true,ready:true});
 assert.equal(wikiSubmissionReadiness({...draft,title:' '}).ready,false);
 assert.equal(wikiSubmissionReadiness({...draft,blocks:[{kind:'link',text:'Ссылка',href:'https://example.test'}]}).text,false);
 for(const source of [[{label:'Руководство',href:''}],[{label:'',href:'https://example.test'}],[{label:'Ссылка',href:'http://example.test'}],[{label:'Ссылка',href:'https://user:pass@example.test'}],[draft.sources[0],{label:'Другая',href:'https://example.test/guide'}]])assert.equal(wikiSubmissionReadiness({...draft,sources:source}).source,false);
 assert.equal(wikiSubmissionReadiness({...draft,sources:[...draft.sources,{label:'',href:''}]}).ready,true);
});
test('draft payload retains incomplete citations and trims empty rich list rows alongside matching formatting',()=>{
 const payload=wikiDraftPayload({...draft,blocks:[{kind:'list',items:['Первый','','Второй'],itemRuns:[[{text:'Первый'}],[{text:''}],[{text:'Второй',bold:true}]]}],sources:[{label:'Пока без ссылки',href:''}]});
 assert.deepEqual(payload.blocks,[{kind:'list',items:['Первый','Второй'],itemRuns:[[{text:'Первый'}],[{text:'Второй',bold:true}]]}]);
 assert.deepEqual(payload.sources,[{label:'Пока без ссылки',href:''}]);
});
test('reader return retains only bounded catalog filters and cannot redirect',()=>{
 const path=wikiReaderPath('/news/wiki-article','INSTALLATION','короба',2);
 assert.equal(wikiCatalogReturnPath(path),wikiCatalogPath('INSTALLATION','короба',2));
 assert.equal(wikiCatalogReturnPath('/news/wiki-article?topic=https://evil.test&next=https://evil.test&wikiPage=10001'),'/news?feed=wiki');
});
