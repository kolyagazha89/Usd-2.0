import {retainStudioArticlesInPartnerPatch} from './studio-admin-article-floor';

const legacy={id:'legacy',title:'Галерея',url:'https://example.test/legacy'};
const article={id:'rich',title:'Статья',description:'Старый текст.',articleBlocks:[{kind:'heading',text:'Заголовок'}]};
const row={id:'studio-id',tier:'STUDIO',name:'Студия',studioProfile:{city:'Тюмень',works:[legacy,article]}};
const old=[row];
const fail=(incoming:any[])=>expect(()=>retainStudioArticlesInPartnerPatch(incoming,old)).toThrow('не меняет опубликованные статьи');

test('existing rich work JSON survives missing profile, partial metadata and legacy-safe round trip',()=>{
 const patch=retainStudioArticlesInPartnerPatch([{id:row.id,tier:'STUDIO',name:'Новое имя'}],old)!;
 expect(patch[0].studioProfile).toEqual(row.studioProfile);
 const {articleBlocks:_,...flat}=article;
 const staleShape={...row,isPublished:false,studioProfile:{city:'Москва',works:[legacy,flat]}};
 expect(retainStudioArticlesInPartnerPatch([staleShape],old)).toEqual([
  {...staleShape,studioProfile:{city:'Москва',works:[legacy,article]}},
 ]);
 expect(row.studioProfile.city).toBe('Тюмень');
 expect(retainStudioArticlesInPartnerPatch(undefined,old)).toBeUndefined();
});

test('rejects deleting a row or work, changing a rich article, or reordering via generic partners API',()=>{
 fail([]);
 fail([{...row,studioProfile:null}]);
 fail([{...row,studioProfile:{...row.studioProfile,works:[legacy]}}]);
 fail([{...row,studioProfile:{...row.studioProfile,works:[article,legacy]}}]);
 fail([{...row,studioProfile:{...row.studioProfile,works:[legacy,{...article,articleBlocks:[]}]}}]);
 fail([{...row,studioProfile:{...row.studioProfile,works:[legacy,{...article,title:'Изменено'}]}}]);
});

test('legacy-only partner galleries remain editable; they cannot introduce articleBlocks through admin metadata',()=>{
 const legacyOnly={...row,studioProfile:{...row.studioProfile,works:[legacy]}};
 expect(retainStudioArticlesInPartnerPatch([legacyOnly],[legacyOnly])).toEqual([legacyOnly]);
 expect(()=>retainStudioArticlesInPartnerPatch([row],[legacyOnly])).toThrow('не меняет опубликованные статьи');
 expect(()=>retainStudioArticlesInPartnerPatch([{...row,id:'another-studio'}],[])).toThrow('не меняет опубликованные статьи');
});
