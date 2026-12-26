import {ConflictException} from '@nestjs/common';
import type {CanonicalWork} from './studio-portfolio-repository';
import {canonicalDetail,portfolioSummary} from './studio-applications.service';
const id='c0000000-0000-4000-8000-000000000003',revision='c0000000-0000-4000-8000-000000000099';
const archived:CanonicalWork={id,revision,legacyAlias:null,membership:'ARCHIVED',position:'0',firstPublishedAt:null,
 payload:{id,title:'Архив не меняется',futurePrivateField:'не выдавать'}};

test('historical title-only archived work stays visible as explicitly unsupported; other works remain usable',()=>{
 const good={...archived,id:'c0000000-0000-4000-8000-000000000004',payload:{id:'c0000000-0000-4000-8000-000000000004',title:'Прежняя работа',url:'https://example.test/work'}};
 const summaries=[archived,good].map(row=>portfolioSummary(row).summary);
 expect(summaries[0]).toEqual({id,revision,legacyAlias:null,routeKey:id,membership:'ARCHIVED',position:'0',firstPublishedAt:null,title:'Архив не меняется',unsupported:true});
 expect(summaries[1]).toMatchObject({title:'Прежняя работа'});expect(summaries[1]).not.toHaveProperty('unsupported');
 expect(portfolioSummary(archived).work).toBeNull();
 expect(()=>canonicalDetail(archived,revision)).toThrow('требуется проверка редакцией');
 expect(canonicalDetail(good,revision).item.work.id).toBe(good.id);
 expect(()=>portfolioSummary({...archived,membership:'LISTED'})).toThrow(ConflictException);
});
test('unsupported fallback never echoes title or private raw data from mismatched or unsafe payload',()=>{
 for(const payload of [{id:'wrong',title:'do not echo',photoUrl:'https://private.test/secret'},null,{id,title:'bad\u0000title'}]){
  const summary=portfolioSummary({...archived,payload}).summary;
  expect(summary.title).toBe('Историческая работа');expect(summary).not.toHaveProperty('photoUrl');
 }
});
