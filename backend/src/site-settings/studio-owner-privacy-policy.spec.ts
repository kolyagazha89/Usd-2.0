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
