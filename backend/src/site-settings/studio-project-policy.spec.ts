import {readStudioWorks} from './studio-profile';

const id='bca94023-dbe4-433f-82cb-40a02cb367a1';
const other='d9c3d8d1-cfa5-4081-a4e3-6cddea8823fc';
const work={id,title:'Музыка в автомобиле',description:'Установка.\r\n\r\nНастройка DSP.',url:'https://example.test/work'};

test('studio work keeps stable ID and article paragraphs',()=>{
 expect(readStudioWorks([work])).toEqual([{...work,description:'Установка.\n\nНастройка DSP.'}]);
 expect(readStudioWorks([{...work,title:'Новый заголовок'}])?.[0].id).toBe(id);
 expect(readStudioWorks([{...work,id:other,url:'https://example.test/other'},work])?.[1].id).toBe(id);
});

test('rejects duplicate or invalid project identifiers and oversized copy',()=>{
 expect(readStudioWorks([work,{...work,url:'https://example.test/other'}])).toBeNull();
 expect(readStudioWorks([{...work,id:'bad/project'}])).toBeNull();
 expect(readStudioWorks([{...work,description:'а'.repeat(4001)}])).toBeNull();
 expect(readStudioWorks([{...work,id:undefined}])?.[0].id).toBeUndefined();
});
