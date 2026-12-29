import {renderSitemapXml} from './seo-sitemap';

describe('SEO sitemap',()=>{
 it('publishes static routes and only published or completed stages',()=>{
  const xml=renderSitemapXml('https://app.usd-russia.ru',[
   {id:'published-id',status:'PUBLISHED',isDeleted:false,updatedAt:new Date('2026-11-01T12:00:00Z')},
   {id:'completed-id',status:'COMPLETED',isDeleted:false,updatedAt:new Date('2026-11-02T12:00:00Z')},
   {id:'draft-id',status:'DRAFT',isDeleted:false,updatedAt:new Date('2026-11-03T12:00:00Z')},
   {id:'deleted-id',status:'PUBLISHED',isDeleted:true,updatedAt:new Date('2026-11-04T12:00:00Z')},
  ]);
  expect(xml).toContain('<loc>https://app.usd-russia.ru/</loc>');
  expect(xml).toContain('<loc>https://app.usd-russia.ru/stages/published-id</loc>');
  expect(xml).toContain('<loc>https://app.usd-russia.ru/stages/completed-id</loc>');
  expect(xml).not.toContain('draft-id');
  expect(xml).not.toContain('deleted-id');
  expect(xml).not.toContain('/admin');
  expect(xml).not.toContain('/participant/');
  expect(xml).not.toContain('/login');
 });
 it('escapes XML fields and rejects unsafe site origin',()=>{
  const xml=renderSitemapXml('https://app.usd-russia.ru/unwanted/path',[
   {id:'id-a&b',status:'PUBLISHED',isDeleted:false,updatedAt:new Date('2026-11-05T12:00:00Z')},
  ]);
  expect(xml).toContain('https://app.usd-russia.ru/stages/id-a%26b');
  expect(xml).not.toContain('unwanted/path');
  expect(()=>renderSitemapXml('javascript:alert(1)',[])).toThrow();
 });

 it('includes the consent policy and discoverable published news only',()=>{
  const xml=renderSitemapXml('https://usd-russia.ru',[],[
   {id:'public-news',isPublished:true,publishedAt:'2026-01-01T12:00:00Z'},
   {id:'legacy-news',createdAt:'2025-01-01T12:00:00Z'},
   {id:'draft-news',isPublished:false},
   {id:'scheduled-news',isPublished:true,publishedAt:'2999-01-01T12:00:00Z'},
   {id:'invalid-date',isPublished:true,publishedAt:'not-a-date'},
   {id:'bad/route',isPublished:true},
   {id:'',isPublished:true},
   null,
  ]);
  expect(xml).toContain('<loc>https://usd-russia.ru/consent</loc>');
  expect(xml).toContain('<loc>https://usd-russia.ru/news/public-news</loc><lastmod>2026-01-01</lastmod>');
  expect(xml).toContain('<loc>https://usd-russia.ru/news/legacy-news</loc><lastmod>2025-01-01</lastmod>');
  for(const id of ['draft-news','scheduled-news','invalid-date','bad%2Froute']){
   expect(xml).not.toContain('/news/'+id);
  }
  expect(xml).not.toContain('<loc>https://usd-russia.ru/news/</loc>');
 });
 it('exposes only canonical published editorial Wiki paths while the feature is enabled',()=>{
  const wiki={id:'wiki-editorial-fixture',isPublished:true,publishedAt:'2026-01-01T00:00:00Z',body:'Проверенный материал.',wiki:{topic:'BASICS',author:'Редакция',reviewedOn:'2026-01-01',sources:[{label:'Источник',href:'https://example.test/guide'}]}};
  const rows=[wiki,{...wiki,id:'wiki-draft',isPublished:false},{...wiki,id:'wiki-invalid',wiki:{}}];
  const off=renderSitemapXml('https://usd-russia.ru',[],rows,false);expect(off).not.toContain('/wiki');expect(off).not.toContain('wiki-editorial-fixture');
  const on=renderSitemapXml('https://usd-russia.ru',[],rows,true);expect(on).toContain('https://usd-russia.ru/wiki</loc>');expect(on).toContain('/wiki/wiki-editorial-fixture</loc>');expect(on).not.toContain('/news/wiki-editorial-fixture');expect(on).not.toContain('wiki-draft');expect(on).not.toContain('wiki-invalid');
 });

});
