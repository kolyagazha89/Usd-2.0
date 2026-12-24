import {readStudioProfile} from './studio-profile';
const now=Date.parse('2026-12-13T21:00:00Z'),profile={city:'Тюмень',verifiedOn:'2026-12-12',services:['Установка','Настройка'],
 contactUrl:'https://example.invalid/contact',portfolioUrl:'https://example.invalid/portfolio',editorEmail:'private@example.invalid'};
test('studio directory requires reviewed city, unique services and safe published contact',()=>{
 expect(readStudioProfile(profile,now)).toEqual({city:profile.city,verifiedOn:profile.verifiedOn,services:profile.services,
  contactUrl:profile.contactUrl,portfolioUrl:profile.portfolioUrl});
 for(const row of [{...profile,city:''},{...profile,verifiedOn:'2026-02-31'},{...profile,verifiedOn:'2026-12-14'},
  {...profile,services:['Установка','установка']},{...profile,contactUrl:null},{...profile,portfolioUrl:'https://user:pass@example.invalid/'}]){
  expect(readStudioProfile(row,now)).toBeNull();
 }
});

test('privately distinguishes a verified empty portfolio from an unreadable portfolio without changing public projections',()=>{
 const profile={city:'Тюмень',verifiedOn:'2025-01-01',services:['Монтаж'],contactUrl:'https://studio.test/'};
 for(const value of [profile,{...profile,works:[]}]){
  expect(readStudioProfile(value)).not.toHaveProperty('works');
  expect(readStudioProfile(value,Date.now(),{includeEmptyWorks:true})?.works).toEqual([]);
 }
 for(const works of [null,'malformed',[{title:''}]]){
  expect(readStudioProfile({...profile,works},Date.now(),{includeEmptyWorks:true})).not.toHaveProperty('works');
 }
});
