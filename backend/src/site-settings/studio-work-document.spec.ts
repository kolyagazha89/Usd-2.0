import {jest} from '@jest/globals';
import {readStudioWorks} from './studio-profile';
import {cabinetWorkId,retainStoredStudioWorks} from './studio-owner-reader-floor';
import {retainStudioArticlesInPartnerPatch} from './studio-admin-article-floor';
import {writeStudioDocument,type StudioDocumentInput} from './studio-work-document';
import {StudioApplicationsService} from './studio-applications.service';
import {publicPartner} from './studio-placement';
import {catalogRevision} from './catalog-concurrency';

const ownerLegal={legalApproved:true,legalVersion:'fixture-v1',documents:{photoProfileConsent:{url:'https://example.test/consent',targetId:'legal-document-photoProfileConsent-fixture'}}};
const publicOwner={isActive:true,participant:{id:'fixture-participant',firstName:'Иван',lastName:'Тестов',middleName:null,photoUrl:null,mergeAsSource:null,isPublic:true,publicationConsent:{identity:true},publicationConsentAt:new Date('2025-01-01'),publicationConsentVersion:'publication-vfixture-v1@legal-document-photoProfileConsent-fixture',publicationRestrictions:null}};
const ownerLock=async(strings:TemplateStringsArray)=>/FROM "User"|FROM "Participant"/.test(strings.join(''))?[{id:'fixture-owner'}]:[];

const id='bad2b66a-f448-4210-a88f-63a1fe4dcb40',img='c99eddd0-677b-4072-98db-ac3ee7688e75';
const studio='studio-'+id;
const doc:StudioDocumentInput={title:'Референсный фронт',mode:'create',blocks:[
 {kind:'heading',text:'Задача',level:3},{kind:'paragraph',text:'Точно',runs:[{text:'Точно',bold:true}]},
 {kind:'image',assetId:img,caption:'Фронт',alt:'',cover:true},
]};
const set=new Set([img]);
const profile={city:'Тюмень',verifiedOn:'2025-01-01',contactUrl:'https://example.test/',services:['Настройка']};
const card={id:studio,isPublished:true,isActive:true,name:'Тестовая студия',tier:'STUDIO',studioProfile:profile};
test('v2 document round trips formatting, cover and captions, legacy generic editors cannot remove or change it',()=>{
 const rows=writeStudioDocument([],id,doc,set);
 const normalized=readStudioWorks(rows)!;
 expect(normalized[0]).toMatchObject({articleFormat:2,articleBlocks:doc.blocks,photos:[{id:img,caption:'Фронт'}]});
 const {articleFormat:_,articleBlocks:_b,...flat}=normalized[0];
 expect(retainStoredStudioWorks(rows,[flat],[flat]).works).toEqual(rows);
 const before={...card,studioProfile:{...profile,works:rows}},echo={...card,studioProfile:{...profile,works:[flat]}};
 expect(retainStudioArticlesInPartnerPatch([echo],[before])?.[0]).toEqual(before);
 expect(()=>retainStoredStudioWorks(rows,[],[])).toThrow();
 expect(publicPartner(before,true)?.studioProfile?.works?.[0].articleFormat).toBe(2);
 expect(publicPartner({...before,isPublished:false},true)).toBeNull();
});
test('editing one legacy work keeps its original public project address; neighbouring raw attributes survive',()=>{
 const old={title:'Первая галерея',url:'https://example.test/a'},other={title:'Сосед',url:'https://example.test/b',ownerField:'unchanged'};
 const key=cabinetWorkId(readStudioWorks([old])![0],0);
 const updated=writeStudioDocument([old,other],key,{...doc,mode:'edit',url:old.url},set);
 expect(updated[1]).toBe(other);
 expect(publicPartner({...card,studioProfile:{...profile,works:updated}},true)?.studioProfile?.works?.[0].id).toBe('project-1');
});
test('rejects unknown authoring formats, unrelated assets, duplicate creates, impossible edits and over-limit portfolios',()=>{
 expect(()=>writeStudioDocument([],id,doc,new Set())).toThrow();
 const rows=writeStudioDocument([],id,doc,set);
 expect(()=>writeStudioDocument(rows,id,doc,set)).toThrow();
 expect(()=>writeStudioDocument([],id,{...doc,mode:'edit'},set)).toThrow();
 expect(()=>writeStudioDocument([{...rows[0] as object,articleFormat:undefined,articleBlocks:[{kind:'heading',text:'Заголовок',futureMark:'unknown'},{kind:'image',assetId:img,caption:'Фронт',alt:'Фронт'}]}],id,{...doc,mode:'edit'},set)).toThrow();
 expect(()=>writeStudioDocument([{...rows[0] as object,articleFormat:3}],id,{...doc,mode:'edit'},set)).toThrow();
 expect(()=>writeStudioDocument(Array.from({length:8},(_,i)=>({title:'Архив',url:'https://example.test/'+i})),id,doc,set)).toThrow();
});
test('before replacing anything, service locks the catalogue and checks accepted ownership and exact revision',async()=>{
 const update=jest.fn();const findFirst=jest.fn<any>();const query=jest.fn<any>().mockImplementation(ownerLock);
 let catalogEnabled=true;
 const tx={user:{findUnique:async()=>publicOwner},studioRegistry:{findUnique:async()=>null},studioApplication:{findFirst},siteSettings:{findUnique:async()=>({partners:[card],legal:ownerLegal,navigation:{featureControls:{usdPro:catalogEnabled}}}),update},$queryRaw:query,$executeRaw:query};
 const db={$transaction:(fn:(t:typeof tx)=>unknown)=>fn(tx)},svc=new StudioApplicationsService(db as never);
 const user={sub:'fixture',role:'PARTICIPANT'} as never;
 const input={...doc,revision:catalogRevision(card)};
 findFirst.mockResolvedValueOnce(null);await expect(svc.saveDocument(user,studio,id,input)).rejects.toThrow('Студия не найдена');
 expect(findFirst.mock.calls[0][0].where).toMatchObject({userId:'fixture',state:'ACCEPTED',partnerId:studio});
 findFirst.mockResolvedValue({profile:{}});
 await expect(svc.saveDocument(user,studio,id,{...input,revision:'0'.repeat(64)})).rejects.toThrow('Кабинет изменился');
 catalogEnabled=false;
 await expect(svc.saveDocument(user,studio,id,input)).rejects.toThrow('Редактор работ студии сейчас недоступен');
 await expect(svc.saveDocument(user,studio,id,{action:'restore',revision:input.revision})).rejects.toThrow('Редактор работ студии сейчас недоступен');
 expect(update).not.toHaveBeenCalled();
});
test('withdraw is reversible and does not change neighbouring positional URLs or leak photos in the public view',async()=>{
 const {moveStudioDocument}=await import('./studio-work-document');
 const neighbour={title:'Архивная галерея',url:'https://example.test/other'};
 const created=writeStudioDocument([],id,doc,set);
 const moved=moveStudioDocument([...created,neighbour],[],id,'withdraw');
 const publicWorks=publicPartner({...card,studioProfile:{...profile,works:moved.works}},true)?.studioProfile?.works??[];
 expect(publicWorks.map(w=>w.id)).toEqual(['project-2']);expect(publicWorks.flatMap(w=>w.photos??[])).toHaveLength(0);
 expect(moved.archive).toEqual(created);
 const restored=moveStudioDocument(moved.works,moved.archive,id,'restore');
 expect(restored.archive).toEqual([]);expect(restored.works[1]).toEqual(created[0]);
});
