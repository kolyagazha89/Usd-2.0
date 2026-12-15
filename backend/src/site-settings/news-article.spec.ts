import {createHash} from 'node:crypto';
import {newsPhotoIsPublic,newsPhotoReferences,readNewsBlocks} from './news-article';

const digest=(id:string)=>createHash('sha256').update(id).digest('hex').slice(0,32);
const asset=(id:string)=>'rules-draft-editorial-'+digest(id)+'-11111111-2222-4333-8444-555555555555';
const id='notice';
const photo=asset(id);
const draft={id,title:'Example',body:'Intro\n\nPicture',isPublished:false,publishedAt:null,
 blocks:[{kind:'paragraph',text:'Intro',privateNote:'ignore'},
  {kind:'image',assetId:photo,alt:'View',caption:'Picture',uploadToken:'never public'}]};
const live={...draft,isPublished:true,publishedAt:'2026-01-01T10:00:00Z'};

describe('editorial article structured publication',()=>{
 it('exposes only the typed projection and keeps its fallback body readable',()=>{
  expect(readNewsBlocks(live)).toEqual([{kind:'paragraph',text:'Intro'},{kind:'image',assetId:photo,alt:'View',caption:'Picture'}]);
  expect(readNewsBlocks({...live,body:'Changed by the old editor'})).toBeNull();
  expect(newsPhotoIsPublic([{...live,body:'Changed by the old editor'}],photo,true)).toBe(false);
 });
 it('serves images only while attached to a published story and respects the Wiki switch',()=>{
  expect(newsPhotoIsPublic([draft],photo,true)).toBe(false);
  expect(newsPhotoIsPublic([live],photo,true)).toBe(true);
  expect(newsPhotoIsPublic([{...live,blocks:[{kind:'paragraph',text:'Intro'}],body:'Intro'}],photo,true)).toBe(false);
  const wiki={...live,wiki:{topic:'BASICS',author:'Editorial board',reviewedOn:'2026-01-01',
   sources:[{label:'Manual',href:'https://example.test/guide'}]}};
  expect(newsPhotoIsPublic([wiki],photo,false)).toBe(false);
  expect(newsPhotoIsPublic([wiki],photo,true)).toBe(true);
  expect(newsPhotoIsPublic([{...wiki,wiki:{...wiki.wiki,sources:[]}}],photo,true)).toBe(false);
  expect(newsPhotoIsPublic([{...live,blocks:[],body:'',photoUrl:'/media/public-file/SITE_ASSET/'+photo}],photo,true)).toBe(true);
 });
 it('preserves old covers only while their original news is visible',()=>{
  const legacy={id:'old',photoUrl:'https://api.example.test/media/public-file/SITE_ASSET/news-old?version=1'};
  expect(newsPhotoIsPublic([legacy],'news-old',true)).toBe(true);
  expect(newsPhotoIsPublic([{...legacy,isPublished:false}],'news-old',true)).toBe(false);
  expect(newsPhotoIsPublic([],'news-old',true)).toBe(false);
 });
 it('requires safe typed blocks and article-scoped uploads including cover',()=>{
  expect(()=>newsPhotoReferences({...live,id:'another'},true)).toThrow('Фотография должна быть загружена в эту статью');
  expect(()=>newsPhotoReferences({...live,photoUrl:'/media/public-file/SITE_ASSET/'+asset('other')},true)).toThrow('Обложка');
  expect(()=>newsPhotoReferences({...live,blocks:[{kind:'html',text:'<img onerror=alert()>'}]},true)).toThrow();
  expect(()=>newsPhotoReferences({...live,blocks:[{kind:'link',text:'Click',href:'javascript:alert(1)'}]},true)).toThrow('HTTPS');
  expect(()=>newsPhotoReferences({...live,body:'Mismatched'},true)).toThrow('не совпадает');
 });
});
