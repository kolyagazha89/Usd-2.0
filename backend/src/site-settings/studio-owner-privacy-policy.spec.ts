import {ConflictException} from '@nestjs/common';
import {publicPartner,retainStudioOwnerVisibilityInPartnerPatch} from './studio-placement';
const applicationId='b0000000-0000-4000-8000-000000000001',id='studio-'+applicationId;
const profile={city:'Тюмень',services:['Настройка DSP'],verifiedOn:'2025-01-01',contactUrl:'https://example.test/contact',
 works:[{title:'Публичная работа',url:'https://example.test/work',rawMetadata:{keep:true}}]};
const row={id,name:'Студия',tier:'STUDIO',isActive:true,isPublished:true,studioProfile:profile};
const paused={...row,hiddenByOwner:true,ownerVisibilityRevision:'a0000000-0000-4000-8000-000000000002',ownerVisibilityVersion:7};

test('public projection hides the whole claimed studio and all works, not unrelated partners',()=>{
 expect(publicPartner(row,true)?.studioProfile?.works?.[0].title).toBe('Публичная работа');
 expect(publicPartner(paused,true)).toBeNull();
 expect(publicPartner({...paused,hiddenByOwner:false,isPublished:false},true)).toBeNull();
 expect(publicPartner({...paused,hiddenByOwner:false,isActive:false},true)).toBeNull();
 expect(publicPartner({...paused,id:'manual',studioPlacement:'PARTNERS'},true)).toMatchObject({studioPlacement:'PARTNERS'});
});

test('generic partner writes cannot forge, clear or remove the owner pause',()=>{
 expect(retainStudioOwnerVisibilityInPartnerPatch([row],[paused])).toEqual([paused]);
 expect(retainStudioOwnerVisibilityInPartnerPatch([{...row,hiddenByOwner:false,ownerVisibilityRevision:'bad',ownerVisibilityVersion:8,isPublished:false}],[paused]))
  .toEqual([{...paused,isPublished:false}]);
 expect(retainStudioOwnerVisibilityInPartnerPatch([paused],[row])).toEqual([row]);
 expect(retainStudioOwnerVisibilityInPartnerPatch(undefined,[paused])).toBeUndefined();
 expect(()=>retainStudioOwnerVisibilityInPartnerPatch([],[paused])).toThrow(ConflictException);
});

test('unpublishing never unbinds a confirmed studio without currently displayed works',()=>{
 const empty={...row,studioProfile:{...profile,works:[]}};
 expect(()=>retainStudioOwnerVisibilityInPartnerPatch([],[empty])).toThrow(ConflictException);
 expect(()=>retainStudioOwnerVisibilityInPartnerPatch([{...empty,isPublished:false,studioProfile:null}],[empty])).toThrow(ConflictException);
 const {studioProfile,...legacyClient}=empty;
 expect(retainStudioOwnerVisibilityInPartnerPatch([{...legacyClient,isPublished:false}],[empty]))
  .toEqual([{...empty,isPublished:false}]);
 expect(retainStudioOwnerVisibilityInPartnerPatch([],[{...empty,id:'manual'}])).toEqual([]);
});

test('generic partner edits preserve even a plain photo portfolio and cannot add work identities to a claimed studio',()=>{
 const empty={...row,studioProfile:{...profile,works:[]}};
 expect(()=>retainStudioOwnerVisibilityInPartnerPatch([row],[empty])).toThrow(ConflictException);
 expect(()=>retainStudioOwnerVisibilityInPartnerPatch([empty],[row])).toThrow(ConflictException);
 const {works,...metadata}=profile;
 expect(retainStudioOwnerVisibilityInPartnerPatch([{...row,studioProfile:{...metadata,city:'Москва'}}],[row])![0])
  .toEqual({...row,studioProfile:{...metadata,works,city:'Москва'}});
});

test('the legacy editorial form preserves a claimed logo, may not forge it and cannot impersonate a logo update revision',()=>{
 const logo='b0000000-0000-4000-8000-000000000022';
 const original={...row,logoRevision:'server-change-id',studioProfile:{...profile,logoPhotoId:logo}};
 const {logoRevision:_,...legacyClient}=original;
 const saved=retainStudioOwnerVisibilityInPartnerPatch([{...legacyClient,studioProfile:profile,isPublished:false,logoRevision:'bad'}],[original])![0];
 expect(saved).toEqual({...original,isPublished:false});
 expect(()=>retainStudioOwnerVisibilityInPartnerPatch([{...original,studioProfile:{...profile,logoPhotoId:'fake'}}],[original])).toThrow(ConflictException);
 expect(()=>retainStudioOwnerVisibilityInPartnerPatch([{...original,id:'manual'}],[])).toThrow(ConflictException);
 expect(publicPartner({...original,id:'manual'},true)!.studioProfile).not.toHaveProperty('logoPhotoId');
 expect(publicPartner(original,true)?.studioProfile?.logoPhotoId).toBe(logo);
});
