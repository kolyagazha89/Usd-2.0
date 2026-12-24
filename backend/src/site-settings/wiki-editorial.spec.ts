import {readWikiEditorial,visibleWikiArticle} from './wiki-editorial';

const now=Date.parse('2026-12-13T21:00:00Z');
const metadata={topic:'MEASUREMENTS',author:'Редакция USD',reviewedOn:'2026-12-12',sources:[
 {label:'Первичный источник',href:'https://example.invalid/reference',privateDraft:'never publish'},
]};
test('wiki metadata is bounded, projects only public values and requires a real calendar date and HTTPS references',()=>{
 expect(readWikiEditorial(metadata,now)).toEqual({topic:'MEASUREMENTS',author:'Редакция USD',reviewedOn:'2026-12-12',
  sources:[{label:'Первичный источник',href:'https://example.invalid/reference'}]});
 for(const wiki of [{...metadata,reviewedOn:'2026-02-31'},{...metadata,reviewedOn:'2026-12-14'},
  {...metadata,author:''},{...metadata,sources:[]},{...metadata,sources:[{label:'URL',href:'https://name:password@example.invalid/'}]}]){
  expect(readWikiEditorial(wiki,now)).toBeNull();
 }
});
test('publishing a Wiki entry requires explicit publication, checked text and a non-future date',()=>{
 const post={isPublished:true,publishedAt:'2026-12-13T19:00:00Z',body:'Проверенный материал.',wiki:metadata};
 expect(visibleWikiArticle(post,now)).toBe(true);
 expect(visibleWikiArticle({...post,isPublished:undefined},now)).toBe(false);
 expect(visibleWikiArticle({...post,publishedAt:'2026-12-14T19:00:00Z'},now)).toBe(false);
 expect(visibleWikiArticle({...post,body:'  '},now)).toBe(false);
});
