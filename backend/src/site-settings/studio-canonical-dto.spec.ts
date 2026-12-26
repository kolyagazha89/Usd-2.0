import 'reflect-metadata';
import {plainToInstance} from 'class-transformer';
import {validateSync} from 'class-validator';
import {StudioCanonicalDocumentDto,StudioCanonicalOrderDto,StudioCanonicalVisibilityDto,StudioCabinetDto} from './studio-applications.dto';
const uuid=(suffix:string)=>`00000000-0000-4000-8000-${suffix.padStart(12,'0')}`;
const revision=uuid('11'),requestKey=uuid('12'),workRevision=uuid('13');
const doc={mode:'create',revision,requestKey,title:'Новая работа',url:'https://example.test/work',blocks:[{kind:'paragraph',text:'Описание'}]};
const errors=<T extends object>(dto:new()=>T,input:object)=>validateSync(plainToInstance(dto,input),{whitelist:true,forbidNonWhitelisted:true});

test('canonical DTOs validate UUID revisions, not the unrelated legacy profile digest',()=>{
 expect(errors(StudioCanonicalDocumentDto,doc)).toHaveLength(0);
 expect(errors(StudioCanonicalDocumentDto,{...doc,mode:'edit',workRevision})).toHaveLength(0);
 expect(errors(StudioCanonicalDocumentDto,{...doc,mode:'edit'}).map(e=>e.property)).toContain('workRevision');
 expect(errors(StudioCanonicalDocumentDto,{...doc,revision:'a'.repeat(64)}).map(e=>e.property)).toContain('revision');
 expect(errors(StudioCanonicalVisibilityDto,{action:'withdraw',revision,requestKey,workRevision})).toHaveLength(0);
 expect(errors(StudioCanonicalOrderDto,{workId:uuid('1'),otherId:uuid('2'),revision,requestKey})).toHaveLength(0);
 expect(errors(StudioCanonicalVisibilityDto,{action:'withdraw',revision,workRevision}).map(e=>e.property)).toContain('requestKey');
 expect(errors(StudioCabinetDto,{scope:'profile',description:'Описание',services:['DSP'],revision:'a'.repeat(64)})).toHaveLength(0);
 expect(errors(StudioCabinetDto,{scope:'profile',description:'Описание',services:['DSP'],revision}).map(e=>e.property)).toContain('revision');
});
