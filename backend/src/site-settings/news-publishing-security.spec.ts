import {createHash} from 'node:crypto';
import {BadRequestException} from '@nestjs/common';
import {jest} from '@jest/globals';
import {PrismaService} from '../prisma/prisma.service';
import {withSettingsTransaction} from './test-transaction';
import {SiteSettingsService} from './site-settings.service';

function cms(initial:any=null){
 let row=initial;
 const prisma={
  siteSettings:{findUnique:jest.fn().mockImplementation(async()=>row),
   upsert:jest.fn().mockImplementation(async(args:any)=>{row={id:'default',...(row?args.update:args.create)};return row})},
  mediaUpload:{findMany:jest.fn().mockResolvedValue([])},
  auditLog:{create:jest.fn().mockResolvedValue({})},
 } as unknown as PrismaService;
 const service=new SiteSettingsService(withSettingsTransaction(prisma));
 return {service,prisma,record:()=>row};
}
const story={id:'story-1',title:'USD news',body:'New article',isPublished:false,publishedAt:null,createdAt:'2026-11-10T08:00:00Z'};
const store=async(service:SiteSettingsService,news:any[])=>{
 const {settings}=await service.getAdmin();
 return service.update({news,_newsRevision:settings._newsRevision} as any,'admin');
};

describe('CMS news publication security',()=>{
 it('round-trips approved inline formatting while preventing old editors from erasing it',async()=>{
  const rich={
   ...story,articleFormat:2,body:'Итоги\n\nПервый\nВторой',blocks:[
    {kind:'heading',text:'Итоги',level:3,runs:[{text:'Итоги',bold:true}]},
    {kind:'list',ordered:true,items:['Первый','Второй'],itemRuns:[
     [{text:'Первый',href:'https://example.test/one'}],[{text:'Второй',italic:true}]]}],
  };
  const {service}=cms();
  const write=async(item:any,version?:number)=>{
   const {settings}=await service.getAdmin();
   return service.update({_newsRevision:settings._newsRevision,_newsWriterVersion:version,news:[item]} as any,'admin');
  };
  expect((await service.getAdmin()).settings._newsArticleFormat).toBe(2);
  await write(rich,2);
  expect((await service.getPublic()).settings.news).toEqual([]);
  const published={...rich,isPublished:true,publishedAt:'2026-12-01T10:00:00Z'};
  await write(published);
  expect((await service.getPublic()).settings.news[0]).toMatchObject({articleFormat:2,blocks:rich.blocks});
  const plain={...published,blocks:[{kind:'paragraph',text:'Другой текст'}],body:'Другой текст'};
  await expect(write(plain)).rejects.toThrow('Обновите редактор');
  await write(plain,2);
  expect((await service.getPublic()).settings.news[0].blocks).toEqual(plain.blocks);
  const mismatch={...plain,blocks:[{...plain.blocks[0],runs:[{text:'Лишний текст',bold:true}]}]};
  await expect(write(mismatch,2)).rejects.toThrow('форматирование');
 });
 it('keeps drafts entirely private and strips arbitrary metadata from public published stories',async()=>{
  const published={...story,id:'public',isPublished:true,publishedAt:'2026-11-10T08:00:00Z',
   photoUrl:'/media/public-file/SITE_ASSET/news-public',excerpt:'Hello',
   url:'https://example.com/usd',internalNote:'never reveal',file:{name:'internal.jpg'},moderatorEmail:'private@example.test'};
  const {service}=cms({news:[story,published]});
  const admin=(await service.getAdmin()).settings.news;
  expect(admin).toHaveLength(2);
  const pub=(await service.getPublic()).settings.news;
  expect(pub).toEqual([{
   id:'public',title:'USD news',body:'New article',isPublished:true,publishedAt:'2026-11-10T08:00:00Z',
   createdAt:'2026-11-10T08:00:00Z',photoUrl:'/media/public-file/SITE_ASSET/news-public',
   excerpt:'Hello',url:'https://example.com/usd',
  }]);
  expect(JSON.stringify(pub)).not.toContain('private@example.test');
  expect(JSON.stringify(pub)).not.toContain('internal.jpg');
 });
 it('requires a deliberate publication flag and valid date for newly created stories',async()=>{
  const {service,prisma}=cms();
  for(const item of [
   {...story,isPublished:undefined},
   {...story,isPublished:'true'},
   {...story,title:' '},
   {...story,title:'X'.repeat(161)},
   {...story,excerpt:'X'.repeat(501)},
   {...story,url:'javascript:alert(1)'},
   {...story,url:'https://u:p@example.org'},
   {...story,url:'//outside.example'},
   {...story,body:'X'.repeat(30001)},
   {...story,publishedAt:'not-a-date',isPublished:true},
   {...story,isPublished:true,publishedAt:null},
  ]){
   await expect(store(service,[item])).rejects.toThrow(BadRequestException);
  }
  expect(prisma.siteSettings.upsert).not.toHaveBeenCalled();
  expect(prisma.auditLog.create).not.toHaveBeenCalled();
 });
 it('saves a private draft, publishes explicit date, and hides again without losing timestamp',async()=>{
  const {service}=cms();
  await store(service,[story]);
  expect((await service.getPublic()).settings.news).toEqual([]);
  const live={...story,isPublished:true,publishedAt:'2026-11-10T09:00:00Z'};
  await store(service,[live]);
  expect((await service.getPublic()).settings.news).toMatchObject([live]);
  await store(service,[{...live,isPublished:false}]);
  expect((await service.getPublic()).settings.news).toEqual([]);
  expect((await service.getAdmin()).settings.news[0].publishedAt).toBe('2026-11-10T09:00:00Z');
 });
 it('keeps Wiki drafts private, requires editorial evidence, and strips private source metadata',async()=>{
  const {service}=cms();
  const wiki={topic:'INSTALLATION',author:'Редакция USD',reviewedOn:'2026-11-09',
   sources:[{label:'Инструкция производителя',href:'https://example.invalid/instructions',internalNote:'not public'}]};
  const article={...story,id:'wiki-instructions',wiki};
  await store(service,[article]);
  expect((await service.getPublic()).settings.news).toEqual([]);
  const published={...article,isPublished:true,publishedAt:'2026-11-10T09:00:00Z'};
  await expect(store(service,[{...published,wiki:{...wiki,sources:[]}}])).rejects.toThrow(BadRequestException);
  await store(service,[published]);
  expect((await service.getPublic()).settings.news[0].wiki).toEqual({...wiki,
   sources:[{label:'Инструкция производителя',href:'https://example.invalid/instructions'}]});
  await store(service,[{...published,isPublished:false}]);
  expect((await service.getPublic()).settings.news).toEqual([]);
 });
 it('legacy unchanged items remain roundtrippable, but new malformed items cannot ride along',async()=>{
  const legacy={title:'Imported historical news',body:'Legacy',photoUrl:'/old.png'};
  const {service}=cms({news:[legacy]});
  await store(service,[legacy]);
  await expect(store(service,[legacy,{...story,id:'unsafe',url:'javascript:alert(1)'}]))
   .rejects.toThrow(BadRequestException);
  expect((await service.getAdmin()).settings.news).toEqual([legacy]);
 });
});

test('turning off Wiki hides even published articles from public payloads without altering editorial state or news',async()=>{
 const wiki={...story,id:'wiki-published',isPublished:true,publishedAt:'2026-11-10T09:00:00Z',
  wiki:{topic:'BASICS',author:'Редакция USD',reviewedOn:'2026-11-09',sources:[{label:'Руководство',href:'https://example.com/guide'}]}};
 const news={...story,id:'news-published',isPublished:true,publishedAt:'2026-11-10T09:00:00Z'};
 const {service}=cms({news:[wiki,news]});
 expect((await service.getPublic('site')).settings.news.map(x=>x.id)).toEqual(['wiki-published','news-published']);
 await service.update({featureControls:{wiki:false}} as any,'admin');
 for(const view of [undefined,'site','documents'])
  expect((await service.getPublic(view)).settings.news.map(x=>x.id)).toEqual(['news-published']);
 expect((await service.getAdmin()).settings.news).toMatchObject([wiki,news]);
 await service.update({featureControls:{wiki:true}} as any,'admin');
 expect((await service.getPublic('site')).settings.news.map(x=>x.id)).toEqual(['wiki-published','news-published']);
});

it('does not save or publish incomplete photos and returns normalized blocks only for a public article',async()=>{
 const {service,prisma}=cms();
 const assetId='rules-draft-editorial-'+createHash('sha256').update(story.id).digest('hex').slice(0,32)+'-11111111-2222-4333-8444-555555555555';
 const draft={...story,blocks:[{kind:'paragraph',text:story.body},{kind:'image',assetId,alt:'View',caption:'',internalNote:'private'}]};
 await expect(store(service,[draft])).rejects.toThrow('должны быть загружены');
 expect((await service.getAdmin()).settings.news).toEqual([]);
 (prisma.mediaUpload.findMany as any).mockResolvedValue([{targetId:assetId}]);
 await store(service,[draft]);
 expect((await service.getPublic()).settings.news).toEqual([]);
 await store(service,[{...draft,isPublished:true,publishedAt:'2026-11-10T09:00:00Z'}]);
 expect((await service.getPublic()).settings.news[0].blocks).toEqual([
  {kind:'paragraph',text:story.body},{kind:'image',assetId,alt:'View',caption:''},
 ]);
 await store(service,[draft]);
 expect((await service.getPublic()).settings.news).toEqual([]);
});
