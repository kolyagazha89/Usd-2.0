import {jest} from "@jest/globals";
import {WikiContributionService} from './wiki-contributions.service';
import type {PrismaService} from '../prisma/prisma.service';
import type {MediaService} from '../media/media.service';
import type {AuthenticatedRequest} from '../auth/authenticated-request';

const article='f0000001-aaaa-4bbb-8ccc-ddddeeeeeeee';
const referenced='f0000002-aaaa-4bbb-8ccc-ddddeeeeeeee';
const unreferenced='f0000003-aaaa-4bbb-8ccc-ddddeeeeeeee';
const owner:AuthenticatedRequest['user']={sub:'owner',role:'PARTICIPANT'};
const reviewer:AuthenticatedRequest['user']={sub:'reviewer',role:'ADMIN'};
const stranger:AuthenticatedRequest['user']={sub:'stranger',role:'PARTICIPANT'};
const draft={title:'Проверяемая статья',excerpt:'',topic:'BASICS',blocks:[{kind:'paragraph',text:'Текст статьи'},
 {kind:'image',assetId:referenced,alt:'Схема',caption:'Фото'}],sources:[{label:'Руководство',href:'https://example.test/guide'}]};

function fixture(){
 const row={authorUserId:owner.sub,state:'SUBMITTED',revision:4,draft:structuredClone(draft)};
 const users=new Map([owner,reviewer,stranger].map(actor=>[actor.sub,{role:actor.role,isActive:true,emailVerifiedAt:new Date()}]));
 const records=[referenced,unreferenced].map(id=>({id,contributionId:article,contentType:'image/png'}));
 const tx={wikiContribution:{findUnique:jest.fn(async()=>row)},wikiContributionPhoto:{findFirst:jest.fn(async({where})=>records.find(r=>r.id===where.id&&r.contributionId===where.contributionId)),
  findMany:jest.fn(async()=>records)},user:{findUnique:jest.fn(async({where})=>users.get(where.id))}};
 const transaction=jest.fn(async(work:(client:typeof tx)=>Promise<unknown>)=>work(tx));
 const readStudioPhoto=jest.fn(async()=>Buffer.from('synthetic image'));
 const service=new WikiContributionService({$transaction:transaction} as unknown as PrismaService,{readStudioPhoto} as unknown as MediaService);
 return {service,row,users,tx,transaction,readStudioPhoto};
}

describe('Wiki private photo review authorization',()=>{
 it('denies a same-article upload absent from the submitted snapshot before object storage is read',async()=>{
  const {service,readStudioPhoto}=fixture();
  await expect(service.photo(article,unreferenced,reviewer)).rejects.toMatchObject({status:404});
  expect(readStudioPhoto).not.toHaveBeenCalled();
 });
 it('returns an explicitly referenced submitted photograph to a current active admin',async()=>{
  const {service,readStudioPhoto,transaction}=fixture();
  await expect(service.photo(article,referenced,reviewer)).resolves.toEqual({contentType:'image/png',body:Buffer.from('synthetic image')});
  expect(readStudioPhoto).toHaveBeenCalledWith('private/wiki-contributions/'+article+'/'+referenced);
  expect(transaction).toHaveBeenCalledTimes(2);
 });
 it('fails closed on a malformed submitted snapshot',async()=>{
  const {service,row,readStudioPhoto}=fixture();row.draft.sources=[];
  await expect(service.photo(article,referenced,reviewer)).rejects.toMatchObject({status:404});
  expect(readStudioPhoto).not.toHaveBeenCalled();
 });
 it.each(['returned','new revision','removed reference','admin inactive','admin demoted'])('rechecks authority after a slow object read: %s',async change=>{
  const {service,row,users,readStudioPhoto}=fixture();
  readStudioPhoto.mockImplementationOnce(async()=>{
   if(change==='returned')row.state='RETURNED';
   if(change==='new revision')row.revision++;
   if(change==='removed reference')row.draft.blocks=[draft.blocks[0]];
   if(change==='admin inactive')users.get(reviewer.sub)!.isActive=false;
   if(change==='admin demoted')users.get(reviewer.sub)!.role='PARTICIPANT';
   return Buffer.from('synthetic image');
  });
  await expect(service.photo(article,referenced,reviewer)).rejects.toMatchObject({status:404});
  expect(readStudioPhoto).toHaveBeenCalledTimes(1);
 });
 it('preserves the private owner upload history regardless of submitted/public status, but never grants it to strangers',async()=>{
  const {service,row,readStudioPhoto}=fixture();row.state='DISCARDED';
  await expect(service.photo(article,unreferenced,owner)).resolves.toMatchObject({contentType:'image/png'});
  await expect(service.photo(article,unreferenced,stranger)).rejects.toMatchObject({status:404});
  await expect(service.photo(article,referenced,reviewer)).rejects.toMatchObject({status:404});
  expect(readStudioPhoto).toHaveBeenCalledTimes(1);
 });
 it('rejects private owner access when the owner account is disabled during storage read',async()=>{
  const {service,users,readStudioPhoto}=fixture();
  readStudioPhoto.mockImplementationOnce(async()=>{users.get(owner.sub)!.isActive=false;return Buffer.from('synthetic image')});
  await expect(service.photo(article,unreferenced,owner)).rejects.toMatchObject({status:404});
 });
});
