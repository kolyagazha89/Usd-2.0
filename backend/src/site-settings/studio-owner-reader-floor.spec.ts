import {readStudioWorks} from './studio-profile';
import {retainStoredStudioWorks} from './studio-owner-reader-floor';

const uuid=(n:number)=>`a0000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const rich={title:'Архив',description:'Старое описание.',photos:[{id:uuid(1),caption:'Фото'}],articleBlocks:[
 {kind:'heading',text:'Заголовок'},{kind:'image',assetId:uuid(1),alt:'Фото',caption:'Фото'},
]};
const legacy={id:uuid(2),title:'Галерея',url:'https://example.test/legacy',description:''};
const {articleBlocks:_,...flat}=rich;
const browser={...flat,id:uuid(3)};
const apply=(stored:unknown,submitted:unknown[])=>retainStoredStudioWorks(stored,readStudioWorks(submitted)!,submitted);

test('legacy UI generated ID and missing articleBlocks do not rewrite positional work or make published photos writable',()=>{
 expect(apply([rich,legacy],[browser,legacy])).toEqual({works:[rich,legacy],forValidation:[legacy]});
 const other={...legacy,title:'Изменённая старая галерея'};
 expect(apply([rich,legacy],[browser,other])).toEqual({works:[rich,other],forValidation:[other]});
});

test('same snapshot accepts exact rich echo but new, replaced, removed or malformed richer data is denied',()=>{
 expect(apply([rich,legacy],[rich,legacy]).works[0]).toBe(rich);
 for(const payload of [[legacy],[{...browser,title:'Подмена'},legacy],[{...rich,articleBlocks:[]},legacy],[legacy,rich]]){
  expect(()=>apply([rich,legacy],payload)).toThrow('Новый редактор пока выключен');
 }
 expect(()=>apply([legacy],[legacy,rich])).toThrow('Новый редактор пока выключен');
 expect(()=>apply([{...rich,title:'',articleBlocks:[{kind:'heading',text:'Сохранить raw'}]}],[legacy])).toThrow('Новый редактор пока выключен');
});

test('unchanged legacy positional work keeps its original ID-less public route',()=>{
 const positional={title:'Старая галерея',description:'',url:'https://example.test/old'};
 expect(apply([positional],[{...positional,id:uuid(4)}])).toEqual({works:[positional],forValidation:[]});
});

test('foreign inline asset falls back to gallery; safe stored inline stays ordered',()=>{
 expect(readStudioWorks([rich])?.[0].articleBlocks).toEqual(rich.articleBlocks);
 const foreign={...rich,articleBlocks:[rich.articleBlocks[0],{...rich.articleBlocks[1],assetId:uuid(9)}]};
 expect(readStudioWorks([foreign])?.[0].articleBlocks).toBeUndefined();
 expect(readStudioWorks([foreign])?.[0].photos).toEqual(rich.photos);
});
