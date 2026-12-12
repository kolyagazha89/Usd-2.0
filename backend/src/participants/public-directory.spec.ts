import {jest} from '@jest/globals';
import {ParticipantsService} from './participants.service';

const document = 'legal-document-photoProfileConsent-directory';
const legal = {legalApproved:true,legalVersion:'5',documents:{photoProfileConsent:{url:'/document',targetId:document}}};
const row = (index: number) => ({
  id:'athlete-'+index, lastName:'Спортсмен', firstName:String(index), middleName:null,
  city:'Тестовый город',team:null,photoUrl:null,cars:[],isPublic:true,
  publicationConsentAt:new Date(),publicationConsentVersion:'publication-v4@'+document,
  publicationConsent:{identity:true,city:false},publicationRestrictions:null,
});

it('fetches only the visible page and preserves the consent-filtered ordering', async () => {
  const page=Array.from({length:25},(_,i)=>({id:row(i).id,hasUsdAppearances:null}));
  const queryRaw=jest.fn(async ()=>page);
  const findMany=jest.fn(async (args:{where:{id:{in:string[]}}})=>
    args.where.id.in.map(id=>row(Number(id.split('-')[1]))).reverse());
  const tx={$queryRaw:queryRaw,participant:{findMany}};
  const prisma={siteSettings:{findUnique:async()=>({legal})},$transaction:async (run:(client:typeof tx)=>Promise<unknown>)=>run(tx)};
  const result=await new ParticipantsService(prisma as never).findPublicDirectory({});
  expect(result.data).toHaveLength(24);
  expect(result.data[0]).toMatchObject({id:'athlete-0',city:null,hasUsdAppearances:null});
  expect(result.data[0]).not.toHaveProperty('publicationConsentVersion');
  expect(result.nextCursor).toBe('athlete-23');
  expect(findMany.mock.calls[0][0].where.id.in).toHaveLength(24);
  expect(queryRaw).toHaveBeenCalledTimes(1);
});
