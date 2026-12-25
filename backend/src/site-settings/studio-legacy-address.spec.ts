import {readStudioWorks} from './studio-profile';
import {publicPartner} from './studio-placement';
import {retainStoredStudioWorks} from './studio-owner-reader-floor';
import {retainStudioArticlesInPartnerPatch} from './studio-admin-article-floor';

const uuid=(n:number)=>'da000000-0000-4000-8000-'+String(n).padStart(12,'0');
const first={title:'Архив',description:'Старая работа',url:'https://example.test/one'};
const second={id:uuid(2),title:'Статья',description:'Результат',url:'https://example.test/two',
 articleBlocks:[{kind:'paragraph',text:'Результат'}]};
const card=(works:unknown[])=>({tier:'STUDIO',studioPlacement:'USD_PRO',id:'studio-'+uuid(1),isPublished:true,
 studioProfile:{verifiedOn:'2025-01-01',contactUrl:'https://example.test/',city:'Тюмень',services:['DSP'],works}});
const save=(old:unknown[],input:unknown[])=>retainStoredStudioWorks(old,readStudioWorks(input)!,input).works;
const paths=(works:unknown[])=>publicPartner(card(works),true)!.studioProfile!.works!.map((w,i)=>w.id??'project-'+(i+1));

test('old cabinet can reorder and rename a pre-UUID gallery without breaking a bookmarked project-1',()=>{
 const edit={...first,id:uuid(3),title:'Новая обложка'};
 const moved=save([first,second],[second,edit]);
 expect(paths(moved)).toEqual([second.id,'project-1']);
 expect(moved[0]).toBe(second);
 const again=save(moved,[{...edit,url:'https://example.test/new'},second]);
 expect(paths(again)).toEqual(['project-1',second.id]);
 const refresh=card(again);
 expect(publicPartner({...refresh,isPublished:false},true)).toBeNull();
 expect(publicPartner(refresh,true)!.studioProfile!.works![0].id).toBe('project-1');
});

test('two older works crossing positions keep their own old URL, never another project',()=>{
 const other={title:'С фото',description:'',photos:[{id:uuid(10),caption:'Фото'}]};
 const moved=save([first,other],[{...other,id:uuid(4)},{...first,id:uuid(5)}]);
 expect(paths(moved)).toEqual(['project-2','project-1']);
 expect(paths(save(moved,[{...first,id:uuid(5)}]))).toEqual(['project-1']);
});

test('new work cannot claim a historical address via the public form or generic CMS',()=>{
 const fake={...first,id:uuid(5),legacyKey:'project-1'};
 expect(paths(save([],[fake]))).toEqual([uuid(5)]);
 expect(()=>retainStudioArticlesInPartnerPatch([card([fake])],[card([])])).toThrow();
});

test('editing or withdrawing an old gallery preserves its existing public alias, not its current position',async()=>{
 const {writeStudioDocument,moveStudioDocument}=await import('./studio-work-document');
 const {cabinetWorkId}=await import('./studio-owner-reader-floor');
 const old={...first,legacyKey:'project-6'},before=[old,{...second,articleFormat:2}];
 const key=cabinetWorkId(readStudioWorks(before)![0],0);
 expect(paths(before)).toEqual(['project-6',second.id]);
 const edited=writeStudioDocument(before,key,{mode:'edit',title:'Новая версия',url:first.url,blocks:[{kind:'paragraph',text:'После настройки'}]},new Set());
 expect(paths(edited)).toEqual(['project-6',second.id]);
 const moved=moveStudioDocument(before,[],second.id,'withdraw');
 expect(paths(moved.works)).toEqual(['project-6']);
 const renamed=save(before,[{...old,id:key,title:'Работа после настройки'},before[1]]);
 expect(paths(renamed)).toEqual(['project-6',second.id]);
});
