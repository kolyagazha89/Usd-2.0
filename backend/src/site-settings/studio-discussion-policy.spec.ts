import {moderationWork,publicWorkScope} from './studio-discussion-policy';
import {cabinetWorkId} from './studio-owner-reader-floor';
import {readStudioWorks} from './studio-profile';
import {reorderStudioWorks} from './studio-work-order';

const stable='5ed697ee-c4e7-4a14-8cd2-752cd6f87f31',old={title:'Архив',url:'https://example.test/old'};
const studio={id:'desk',tier:'STUDIO',isActive:true,isPublished:true,studioProfile:{city:'Омск',verifiedOn:'2025-03-10',
 services:['Монтаж'],contactUrl:'https://example.test/contact',works:[old,{...old,title:'Второй проект',id:stable,url:'https://example.test/work',legacyKey:'project-2'}]}};
const settings={partners:[studio],navigation:{featureControls:{usdPro:true}},legal:{}};
describe('discussion identity comes from the approved studio catalog',()=>{
 it('canonicalizes a public legacy alias even after catalog reorder',()=>{
  // The actual cabinet action freezes the first gallery's old project-1 URL.
  const legacyId=cabinetWorkId(readStudioWorks(studio.studioProfile.works)![0],0);
  const ordered=reorderStudioWorks(studio.studioProfile.works,[stable,legacyId]);
  const move={...studio,studioProfile:{...studio.studioProfile,works:ordered}};
  expect(publicWorkScope(settings,'desk','project-2').topic).toBe('desk:'+stable);
  expect(publicWorkScope({...settings,partners:[move]},'desk','project-2').topic).toBe('desk:'+stable);
 });
 it('never attaches discussion to an unresolved positional identity; after conversion the bookmarked URL uses the stored UUID',()=>{
  const edited={...old,title:'Исправили заголовок'};
  for(const w of [old,edited,{...old,url:'https://example.test/other'}]){
   expect(()=>publicWorkScope({...settings,partners:[{...studio,studioProfile:{...studio.studioProfile,works:[w]}}]},'desk','project-1')).toThrow();
  }
  const upgraded={...studio,studioProfile:{...studio.studioProfile,works:[{...edited,id:stable,legacyKey:'project-1'}]}};
  expect(publicWorkScope({...settings,partners:[upgraded]},'desk','project-1').topic).toBe('desk:'+stable);
 });
 it('uses publication, placement and feature visibility, not just a matching id',()=>{
  for(const changes of [{isActive:false},{isPublished:false},{studioPlacement:'PARTNERS'}]){
   expect(()=>publicWorkScope({...settings,partners:[{...studio,...changes}]},'desk','project-1')).toThrow();
  }
  expect(()=>publicWorkScope({...settings,navigation:{featureControls:{usdPro:false}}},'desk','project-1')).toThrow();
  expect(()=>publicWorkScope(settings,'desk',stable)).toThrow();
 });
 it('refuses ambiguous legacy links rather than exposing the wrong discussion',()=>{
  const works=[{...studio.studioProfile.works[1],legacyKey:'project-1'},{...old,id:'5ed697ee-c4e7-4a14-8cd2-752cd6f87f39',legacyKey:'project-1'}];
  const duplicate={...settings,partners:[{...studio,studioProfile:{...studio.studioProfile,works}}]};
  expect(()=>publicWorkScope(duplicate,'desk','project-1')).toThrow();
  expect(moderationWork(duplicate,'desk:'+stable)).toBeNull();
 });
 it('uses the owner privacy floor for every public read/write scope without losing moderation records',()=>{
  const id='studio-5ed697ee-c4e7-4a14-8cd2-752cd6f87f31';
  const visible={...settings,partners:[{...studio,id}]};
  expect(publicWorkScope(visible,id,'project-2').topic).toBe(id+':'+stable);
  const hidden={...visible,partners:[{...visible.partners[0],hiddenByOwner:true}]};
  expect(()=>publicWorkScope(hidden,id,'project-2')).toThrow();
  expect(moderationWork(hidden,id+':'+stable)).toBeNull();
 });
});
