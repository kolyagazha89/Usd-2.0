import {ordinaryCmsNews,mergeDelegatedCmsNews,delegatedFeaturePatch} from './wiki-cms-authority';
import {isWikiCmsRow} from './wiki-editorial';
import {newsPhotoIsPublic} from './news-article';

describe('delegated CMS news scope',()=>{
 const ordinary={id:'ordinary',title:'News',wiki:null,isPublished:false};
 const cover='/media/public-file/SITE_ASSET/news-private';
 const secret={id:'hidden',wiki:{author:'private'},title:'Private',isPublished:false,photoUrl:cover};
 const invalid={id:'broken',wiki:false};
 const alias={id:'legacy',type:'WiKi'};
 const duplicate={id:'HIDDEN',title:'Ambiguous'};
 const current=[secret,ordinary,invalid,alias,duplicate];
 it('filters malformed Wiki markers, legacy type and ambiguous aliases before revision creation',()=>{
  expect(ordinaryCmsNews(current)).toEqual([ordinary]);
  expect(isWikiCmsRow({wiki:null})).toBe(false);
  expect(isWikiCmsRow({wiki:0})).toBe(true);
 });
 it('keeps exact hidden records across ordinary edits, additions and deletion',()=>{
  const edited={...ordinary,title:'Edited'},newRow={id:'new',title:'New'};
  expect(mergeDelegatedCmsNews(current,[edited,newRow])).toEqual([secret,edited,invalid,alias,duplicate,newRow]);
  expect(mergeDelegatedCmsNews(current,[])).toEqual([secret,invalid,alias,duplicate]);
  expect(current).toEqual([secret,ordinary,invalid,alias,duplicate]);
 });
 it.each([
  {id:'hidden'},{id:'HIDDEN',wiki:null},{id:'new',wiki:false},{id:'new',wiki:{}},{id:'new',type:'WIKI'},
  {id:'new',photoUrl:'https://example.test'+cover,isPublished:true},
 ])('rejects protected article identity or marker/cover alias',row=>{
  expect(()=>mergeDelegatedCmsNews(current,[row])).toThrow('только ADMIN');
 });
 it('allows unchanged echo of feature flag but cannot change or materialise Wiki authority',()=>{
  expect(delegatedFeaturePatch({wiki:false,sportShowcase:true},false)).toEqual({sportShowcase:true});
  expect(()=>delegatedFeaturePatch({wiki:true},false)).toThrow('только ADMIN');
  expect(()=>delegatedFeaturePatch({wiki:null},false)).toThrow('только ADMIN');
 });
 it('does not expose a private Wiki photo through a shared ordinary public legacy cover',()=>{
  const publicOrdinary={...ordinary,isPublished:true,photoUrl:cover};
  expect(newsPhotoIsPublic([publicOrdinary],'news-private',true)).toBe(true);
  expect(newsPhotoIsPublic([secret,publicOrdinary],'news-private',true)).toBe(false);
  expect(newsPhotoIsPublic([{...secret,wiki:null,type:'WIKI'},publicOrdinary],'news-private',true)).toBe(false);
 });
});
