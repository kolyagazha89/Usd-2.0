import {normalizeStudioApplication,studioApplicationIdentity} from './studio-applications-policy';
const input={name:'Студия',city:'Тюмень',services:['Установка'],contactUrl:'https://example.invalid/contact',
 portfolioUrl:'https://example.invalid/portfolio',description:'Синтетическое портфолио',acknowledged:true as const};
test('studio applications require informed submission and do not claim a verification date',()=>{
 const row=normalizeStudioApplication(input);
 expect(row.profile).not.toHaveProperty('verifiedOn');
 expect(row.profile).toMatchObject({city:'Тюмень',services:['Установка']});
 expect(()=>normalizeStudioApplication({...input,acknowledged:false as true})).toThrow();
 expect(()=>normalizeStudioApplication({...input,contactUrl:'javascript:void(0)'})).toThrow();
});
test('studio identity is stable across whitespace and case but distinguishes cities',()=>{
 expect(studioApplicationIdentity('Северный  Звук','ТЮМЕНЬ')).toBe(studioApplicationIdentity('северный звук','Тюмень'));
 expect(studioApplicationIdentity('Северный Звук','Тюмень')).not.toBe(studioApplicationIdentity('Северный Звук','Уфа'));
});
