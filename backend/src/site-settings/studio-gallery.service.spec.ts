import {jest} from '@jest/globals';
import {StudioGalleryService} from './studio-gallery.service';
import {readStudioWorks} from './studio-profile';

const ownerLegal={legalApproved:true,legalVersion:'fixture-v1',documents:{photoProfileConsent:{url:'https://example.test/consent',targetId:'legal-document-photoProfileConsent-fixture'}}};
const publicOwner={isActive:true,participant:{id:'fixture-participant',firstName:'Иван',lastName:'Тестов',middleName:null,photoUrl:null,mergeAsSource:null,isPublic:true,publicationConsent:{identity:true},publicationConsentAt:new Date('2025-01-01'),publicationConsentVersion:'publication-vfixture-v1@legal-document-photoProfileConsent-fixture',publicationRestrictions:null}};


const applicationId='a0000000-0000-0000-0000-000000000001';
const studioId='studio-'+applicationId;
const photoId='b0000000-0000-0000-0000-000000000002';
const photo={id:photoId,caption:'Установка'};
function fixture(){
 const profile:any={city:'Тюмень',verifiedOn:'2025-01-01',services:['Настройка'],contactUrl:'https://example.test/contact'};
 const app:any={id:applicationId,user:structuredClone(publicOwner),profile:{studioWorkUploads:[{id:photoId,contentType:'image/png'}]}};
 const card={id:studioId,name:'Студия',tier:'STUDIO',isActive:true,isPublished:true,studioProfile:profile};
 const settings:any={legal:ownerLegal,navigation:{featureControls:{usdPro:true}},partners:[card]};
 const db:any={
  studioRegistry:{findUnique:async()=>null},
  siteSettings:{findUnique:async()=>settings},
  studioApplication:{
   findFirst:async({where}:any)=>where.id===applicationId&&where.partnerId===studioId&&
    where.state==='ACCEPTED'&&(where.userId===undefined||where.userId==='owner')?app:null,
   update:async({data}:any)=>{app.profile=data.profile;},
  },
  $transaction:async(fn:any)=>fn(db),$queryRaw:async()=>[],$executeRaw:jest.fn<any>().mockResolvedValue(0),
 };
 const media:any={writeStudioPhoto:jest.fn<any>().mockResolvedValue(undefined),readStudioPhoto:jest.fn<any>().mockResolvedValue(Buffer.from('picture'))};
 return {profile,app,card,settings,db,media,service:new StudioGalleryService(db,media)};
}

test('private upload is registered only to accepted applicant; other studio or owner cannot read it',async()=>{
 const {service,media,app}=fixture();
 const file={buffer:Buffer.from('bytes'),mimetype:'image/png'};
 await expect(service.upload('stranger',studioId,file)).rejects.toThrow('не найдена');
 expect(media.writeStudioPhoto).not.toHaveBeenCalled();
 const {id}=await service.upload('owner',studioId,file);
 expect(app.profile.studioWorkUploads).toContainEqual({id,contentType:'image/png'});
 await expect(service.ownerPhoto('owner',studioId,id)).resolves.toMatchObject({contentType:'image/png'});
 await expect(service.ownerPhoto('stranger',studioId,id)).rejects.toThrow('не найдена');
 await expect(service.ownerPhoto('owner',studioId.replace('0001','0012'),id)).rejects.toThrow('не найдена');
});

test('public photo must be referenced in a published enabled studio and belong to its own server registry',async()=>{
 const {service,settings,card,profile,media,app}=fixture();
 await expect(service.publicPhoto(studioId,photoId)).rejects.toThrow('не найдена');
 profile.works=[{title:'Работа',photos:[photo]}];
 await expect(service.publicPhoto(studioId,photoId)).resolves.toMatchObject({contentType:'image/png'});
 expect(media.readStudioPhoto).toHaveBeenCalledTimes(1);
 settings.navigation.featureControls.usdPro=false;
 await expect(service.publicPhoto(studioId,photoId)).rejects.toThrow('не найдена');
 settings.navigation.featureControls.usdPro=true;
 card.isPublished=false;
 await expect(service.publicPhoto(studioId,photoId)).rejects.toThrow('не найдена');
 card.isPublished=true;card.isActive=false;
 await expect(service.publicPhoto(studioId,photoId)).rejects.toThrow('не найдена');
 card.isActive=true;app.profile.studioWorkUploads=[];
 await expect(service.publicPhoto(studioId,photoId)).rejects.toThrow('не найдена');
 expect(media.readStudioPhoto).toHaveBeenCalledTimes(1);
});

test('works keep old links, accept photo-only entries, and reject foreign shapes and re-use',()=>{
 expect(readStudioWorks([{title:'Работа',url:'https://example.test/work'}])).toMatchObject([{url:'https://example.test/work'}]);
 expect(readStudioWorks([{title:'Работа',photos:[photo]}])).toMatchObject([{photos:[photo]}]);
 expect(readStudioWorks([{title:'Работа',photos:[{id:'https://example.test/photo'}]}])).toBeNull();
 expect(readStudioWorks([{title:'Работа',photos:[photo,photo]}])).toBeNull();
 expect(readStudioWorks([{title:'Работа',photos:[photo]},{title:'Вторая',photos:[photo]}])).toBeNull();
});

test('gallery append preserves prior private descriptors verbatim without exposing new metadata',async()=>{
 const {service,app,profile}=fixture();
 const stored={id:photoId,contentType:'image/png',requestDigest:'a'.repeat(64),extra:{version:1}};
 app.profile={city:'Тюмень',studioWorkUploads:[structuredClone(stored)]};
 const file={buffer:Buffer.from('bytes'),mimetype:'image/png'};
 const first=await service.upload('owner',studioId,file);
 const second=await service.upload('owner',studioId,file);
 expect(Object.keys(first)).toEqual(['id']);
 expect(Object.keys(second)).toEqual(['id']);
 expect(first.id).not.toBe(second.id);
 expect(app.profile).toEqual({city:'Тюмень',studioWorkUploads:[
  stored,{id:first.id,contentType:'image/png'},{id:second.id,contentType:'image/png'},
 ]});
 profile.works=[{title:'Работа',photos:[photo]}];
 const read={body:Buffer.from('picture'),contentType:'image/png'};
 await expect(service.ownerPhoto('owner',studioId,photoId)).resolves.toEqual(read);
 await expect(service.publicPhoto(studioId,photoId)).resolves.toEqual(read);
});

test('unsupported private registry is not truncated and no object is written before a conflict',async()=>{
 const {service,app,media}=fixture();
 const valid=app.profile.studioWorkUploads[0];
 for(const registry of [{version:2},[valid,{id:'future',contentType:'new'}],Array(80).fill(valid)]){
  app.profile={studioWorkUploads:structuredClone(registry)};
  await expect(service.upload('owner',studioId,{buffer:Buffer.from('bytes'),mimetype:'image/png'}))
   .rejects.toMatchObject({status:409});
  expect(app.profile.studioWorkUploads).toEqual(registry);
 }
 expect(media.writeStudioPhoto).not.toHaveBeenCalled();
});

test('owner pause blocks direct public image bytes before storage access, without blocking the owner',async()=>{
 const {service,card,profile,media}=fixture();
 profile.works=[{title:'Работа',photos:[photo]}];
 await expect(service.publicPhoto(studioId,photoId)).resolves.toMatchObject({contentType:'image/png'});
 Object.assign(card,{hiddenByOwner:true});
 await expect(service.publicPhoto(studioId,photoId)).rejects.toMatchObject({status:404});
 expect(media.readStudioPhoto).toHaveBeenCalledTimes(1);
 await expect(service.ownerPhoto('owner',studioId,photoId)).resolves.toMatchObject({contentType:'image/png'});
 expect(media.readStudioPhoto).toHaveBeenCalledTimes(2);
});

test('a participant profile closed while public image bytes are fetched invalidates the response',async()=>{
 const {service,app,profile,media}=fixture();
 profile.works=[{title:'Публичная работа',photos:[photo]}];
 media.readStudioPhoto.mockImplementation(async()=>{app.user.participant.isPublic=false;return Buffer.from('picture');});
 await expect(service.publicPhoto(studioId,photoId)).rejects.toMatchObject({status:404});
 expect(media.readStudioPhoto).toHaveBeenCalledTimes(1);
 await expect(service.ownerPhoto('owner',studioId,photoId)).resolves.toMatchObject({contentType:'image/png'});
});

test('gallery permission and metadata come from one database snapshot; object storage is read after it closes',async()=>{
 const {service,db,profile,media,settings}=fixture();
 profile.works=[{title:'Публичная работа',photos:[photo]}];
 let inSnapshot=false;
 const readSettings=jest.fn<any>(async()=>{expect(inSnapshot).toBe(true);return settings;});
 db.siteSettings.findUnique=readSettings;
 const readApp=db.studioApplication.findFirst;
 db.studioApplication.findFirst=async(...args:any[])=>{expect(inSnapshot).toBe(true);return readApp(...args);};
 const snapshot=jest.fn<any>(async(fn:any,options:any)=>{
  expect(options.isolationLevel).toBe('RepeatableRead');inSnapshot=true;
  try{return await fn(db);}finally{inSnapshot=false;}
 });
 db.$transaction=snapshot;
 media.readStudioPhoto.mockImplementation(async()=>{expect(inSnapshot).toBe(false);return Buffer.from('picture');});
 await expect(service.publicPhoto(studioId,photoId)).resolves.toMatchObject({contentType:'image/png'});
 expect(readSettings).toHaveBeenCalledTimes(6);
 expect(readSettings.mock.calls[0][0].select).toEqual({navigation:true});
 expect(readSettings.mock.calls[1][0].select).toEqual({legal:true});
 expect(readSettings.mock.calls[2][0].select).toEqual({partners:true});
 await expect(service.ownerPhoto('owner',studioId,photoId)).resolves.toMatchObject({contentType:'image/png'});
 expect(snapshot).toHaveBeenCalledTimes(3);
 expect(media.readStudioPhoto).toHaveBeenCalledTimes(2);
});

test('logo uploads use their own registry, never replace work files and remain private until selected',async()=>{
 const {service,media,app,profile,settings}=fixture();
 profile.works=[{title:'Публичная работа',photos:[photo]}];
 const file={buffer:Buffer.from('bytes'),mimetype:'image/png'};
 const first=await service.upload('owner',studioId,file,'logo');
 const second=await service.upload('owner',studioId,file,'logo');
 expect(app.profile.studioWorkUploads).toEqual([{id:photoId,contentType:'image/png'}]);
 expect(app.profile.studioLogoUploads).toEqual([{id:first.id,contentType:'image/png'},{id:second.id,contentType:'image/png'}]);
 expect(media.writeStudioPhoto).toHaveBeenNthCalledWith(1,'private/studio-logo/'+applicationId+'/'+first.id,file.buffer,file.mimetype);
 await expect(service.publicPhoto(studioId,first.id)).rejects.toMatchObject({status:404});
 profile.logoPhotoId=first.id;
 await expect(service.publicPhoto(studioId,first.id)).resolves.toMatchObject({contentType:'image/png'});
 expect(media.readStudioPhoto).toHaveBeenLastCalledWith('private/studio-logo/'+applicationId+'/'+first.id);
 profile.logoPhotoId=second.id;
 await expect(service.publicPhoto(studioId,first.id)).rejects.toMatchObject({status:404});
 await expect(service.ownerPhoto('owner',studioId,first.id)).resolves.toMatchObject({contentType:'image/png'});
 // Registry membership alone cannot make a rejected/cleared logo public.
 profile.logoPhotoId=undefined;
 await expect(service.publicPhoto(studioId,second.id)).rejects.toMatchObject({status:404});
 await expect(service.publicPhoto(studioId,photoId)).resolves.toMatchObject({contentType:'image/png'});
 settings.navigation.featureControls.usdPro=false;
 await expect(service.ownerPhoto('owner',studioId,second.id)).resolves.toMatchObject({contentType:'image/png'});
 expect(media.readStudioPhoto).toHaveBeenLastCalledWith('private/studio-logo/'+applicationId+'/'+second.id);
});
