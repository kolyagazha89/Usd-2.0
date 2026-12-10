import {jest} from '@jest/globals';
import {ParticipantsService} from './participants.service';

const document = 'legal-document-photoProfileConsent-directory';
const legal = {legalApproved:true,legalVersion:'5',documents:{photoProfileConsent:{url:'/document',targetId:document}}};
const row = (index: number) => ({
  id:'athlete-'+index, lastName:'Спортсмен', firstName:String(index), middleName:null,
  city:'Тестовый город',team:null,photoUrl:null,cars:[],isPublic:true,
  publicationConsentAt:new Date(),publicationConsentVersion:'publication-v4@'+document,
  publicationConsent:{identity:index!==2,city:false},publicationRestrictions:null,
});

it('scans bounded pages, resumes after the last visible athlete and never searches hidden fields', async () => {
  const rows = Array.from({length:110},(_,i)=>row(i));
  const findMany = jest.fn(async (args: {cursor?:{id:string};take:number}) => {
    const offset=args.cursor?rows.findIndex(person=>person.id===args.cursor?.id)+1:0;
    return rows.slice(offset,offset+args.take);
  });
  const prisma={siteSettings:{findUnique:async()=>({legal})},participant:{findMany}};
  const service=new ParticipantsService(prisma as never);
  const first=await service.findPublicDirectory({});
  expect(first.data).toHaveLength(24);
  expect(first.data.every(person=>person.id!=='athlete-2'&&person.city===null)).toBe(true);
  expect(first.nextCursor).toBe('athlete-24');
  const second=await service.findPublicDirectory({cursor:first.nextCursor!});
  expect(second.data[0]?.id).toBe('athlete-25');
  expect(first.data[0]).not.toHaveProperty('publicationConsentVersion');
  expect((await service.findPublicDirectory({q:'Тестовый город'})).data).toEqual([]);
  expect(findMany.mock.calls.every(([args])=>args.take===96)).toBe(true);
});
