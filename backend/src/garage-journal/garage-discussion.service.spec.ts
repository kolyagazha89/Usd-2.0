import {jest} from '@jest/globals';
import {BadRequestException,ForbiddenException,NotFoundException} from '@nestjs/common';
import {GarageDiscussionService} from './garage-discussion.service';

const author={sub:'u1',role:'PARTICIPANT'} as const;
const moderator={sub:'moderator',role:'ADMIN'} as const;
const article={id:'story',carId:'car',version:2,title:'Постройка'};
const consentVersion='publication-v4@legal-document-photoProfileConsent-fixture';
const profile={id:'participant-u1',firstName:'Подписчик',isPublic:true,publicationConsent:{identity:true},publicationConsentAt:new Date(),publicationConsentVersion:consentVersion,publicationRestrictions:null,mergeAsSource:null};
const key='5ee7674d-be3f-4ecc-aa36-bffb4677c158';
const comment={id:'comment',userId:'u1',body:'Как закрепили?',version:1,createdAt:new Date('2026-12-13'),updatedAt:new Date('2026-12-13'),
 user:{isActive:true,participant:profile},_count:{threadReplies:0,reactions:0},reactions:[]};

function fixture(){
 const tx={
  $queryRaw:jest.fn<any>().mockImplementation(async(sql:TemplateStringsArray)=>sql.join('').includes('SELECT DISTINCT')?[{version:consentVersion,restrictions:null}]:[{id:'u1'}]),
  user:{findUnique:jest.fn<any>().mockResolvedValue({isActive:true,participant:profile})},
  garageArticleReaction:{count:jest.fn<any>().mockResolvedValue(1),findUnique:jest.fn<any>().mockResolvedValue(null),
   createMany:jest.fn<any>().mockResolvedValue({count:1}),deleteMany:jest.fn<any>().mockResolvedValue({count:1})},
  garageCommentReaction:{count:jest.fn<any>().mockResolvedValue(1),createMany:jest.fn<any>().mockResolvedValue({count:1}),
   deleteMany:jest.fn<any>().mockResolvedValue({count:1})},
  garageCommentThreadReply:{create:jest.fn<any>().mockResolvedValue({}),updateMany:jest.fn<any>().mockResolvedValue({count:1}),
   findFirst:jest.fn<any>().mockResolvedValue(null)},
  garageCommentReplyReport:{count:jest.fn<any>().mockResolvedValue(0),findUnique:jest.fn<any>().mockResolvedValue(null),
   create:jest.fn<any>().mockResolvedValue({state:'OPEN'}),findMany:jest.fn<any>().mockResolvedValue([])},
  garageArticleComment:{findMany:jest.fn<any>().mockResolvedValue([comment]),findFirst:jest.fn<any>().mockResolvedValue(comment),
   findUnique:jest.fn<any>().mockResolvedValue(null),count:jest.fn<any>().mockResolvedValue(0),
   create:jest.fn<any>().mockResolvedValue(comment),updateMany:jest.fn<any>().mockResolvedValue({count:1})},
  garageArticleReport:{findUnique:jest.fn<any>().mockResolvedValue(null),count:jest.fn<any>().mockResolvedValue(0),
   create:jest.fn<any>().mockResolvedValue({state:'OPEN'}),findMany:jest.fn<any>().mockResolvedValue([]),
   findFirst:jest.fn<any>().mockResolvedValue({id:'report',entryId:'story',commentId:'comment',state:'OPEN'}),
   updateMany:jest.fn<any>().mockResolvedValue({count:1}),update:jest.fn<any>().mockResolvedValue({state:'CLOSED'})},
  auditLog:{create:jest.fn<any>().mockResolvedValue({id:'audit'})},
 };
 const db={...tx,$transaction:jest.fn<any>().mockImplementation(async fn=>fn(tx))};
 const journal={enabled:()=>true,requirePublicStory:jest.fn<any>().mockResolvedValue({entry:article,consentVersion}),
  hideArticle:jest.fn<any>().mockResolvedValue(undefined)};
 return {tx,journal,service:new GarageDiscussionService(db as any,journal as any)};
}

test('projects only public authors and hides unexpected nonpublic rows without a placeholder',async()=>{
 const {tx,service}=fixture();
 const result=await service.publicThread('car','story');
 expect(result).toMatchObject({likes:1,items:[{id:'comment',author:'Подписчик',authorParticipantId:'participant-u1',body:'Как закрепили?'}]});
 expect(Object.hasOwn(result.items[0],'userId')).toBe(false);
 expect(Object.hasOwn(result.items[0],'user')).toBe(false);
 expect(tx.garageArticleComment.findMany).toHaveBeenCalledWith(expect.objectContaining({
  where:expect.objectContaining({entryId:'story',state:'VISIBLE',user:expect.objectContaining({isActive:true,participant:expect.anything()})}),
 }));
 tx.garageArticleComment.findMany.mockResolvedValueOnce([{...comment,user:{isActive:true,participant:{...profile,isPublic:false}}}]);
 expect((await service.publicThread('car','story')).items).toEqual([]);
});

test('hidden articles reject reads, reactions, comments and reports before touching discussion records',async()=>{
 const {tx,journal,service}=fixture();
 journal.requirePublicStory.mockRejectedValue(new NotFoundException());
 for(const operation of [
  ()=>service.publicThread('car','story'),()=>service.setReaction(author,'car','story',true),
  ()=>service.createComment(author,'car','story',{requestKey:key,body:'Здравствуйте'}),
  ()=>service.report(author,'car','story',{reason:'SPAM'}),
 ])await expect(operation()).rejects.toBeInstanceOf(NotFoundException);
 expect(tx.garageArticleComment.findMany).not.toHaveBeenCalled();
 expect(tx.garageArticleReaction.createMany).not.toHaveBeenCalled();
 expect(tx.garageArticleComment.create).not.toHaveBeenCalled();
 expect(tx.garageArticleReport.create).not.toHaveBeenCalled();
});

test('repeating a reaction is idempotent and removal is scoped to the current account',async()=>{
 const {tx,service}=fixture();
 await service.setReaction(author,'car','story',true);
 await service.setReaction(author,'car','story',true);
 expect(tx.garageArticleReaction.createMany).toHaveBeenCalledWith({data:[{entryId:'story',userId:'u1'}],skipDuplicates:true});
 await service.setReaction(author,'car','story',false);
 expect(tx.garageArticleReaction.deleteMany).toHaveBeenCalledWith({where:{entryId:'story',userId:'u1'}});
});

test('serializes comment quota, ignores an already saved request and rejects an empty message',async()=>{
 const {tx,service}=fixture();
 tx.garageArticleComment.findUnique.mockResolvedValueOnce(comment);
 await service.createComment(author,'car','story',{requestKey:key,body:'Исходный текст'});
 expect(tx.garageArticleComment.create).not.toHaveBeenCalled();
 await expect(service.createComment(author,'car','story',{requestKey:key,body:' '})).rejects.toBeInstanceOf(BadRequestException);
 tx.garageArticleComment.count.mockResolvedValueOnce(8);
 await expect(service.createComment(author,'car','story',{requestKey:key,body:'Следующий'})).rejects.toMatchObject({status:429});
 expect(tx.$queryRaw).toHaveBeenCalled();
});

test('never permits editing another account’s comment',async()=>{
 const {tx,service}=fixture();
 tx.garageArticleComment.findFirst.mockResolvedValueOnce(null);
 await expect(service.editComment({sub:'other',role:'PARTICIPANT'},'car','story','comment',{version:1,action:'EDIT',body:'Не мой'}))
  .rejects.toBeInstanceOf(NotFoundException);
 expect(tx.garageArticleComment.updateMany).not.toHaveBeenCalled();
});

test('a reply to another reply is written under the original thread and retry cannot change its target',async()=>{
 const {tx,service}=fixture();
 const input={requestKey:key,replyToId:'first-reply',body:'Поделиться замером?'};
 tx.garageArticleComment.findFirst.mockResolvedValueOnce({id:'first-reply',thread:{rootId:'original'}});
 await service.createComment(author,'car','story',input);
 expect(tx.garageArticleComment.create).toHaveBeenCalledWith(expect.objectContaining({
  data:expect.objectContaining({state:'HIDDEN',body:input.body}),
 }));
 expect(tx.garageCommentThreadReply.create).toHaveBeenCalledWith({
  data:{commentId:comment.id,rootId:'original',replyToId:'first-reply'},
 });
 tx.garageArticleComment.findUnique.mockResolvedValueOnce({id:comment.id,version:1,thread:{replyToId:'first-reply'}});
 await expect(service.createComment(author,'car','story',input)).resolves.toEqual({id:comment.id,version:1});
 tx.garageArticleComment.findUnique.mockResolvedValueOnce({id:comment.id,version:1,thread:{replyToId:'first-reply'}});
 await expect(service.createComment(author,'car','story',{...input,replyToId:'original'})).rejects.toMatchObject({status:409});
 expect(tx.garageArticleComment.create).toHaveBeenCalledTimes(1);
 expect(tx.garageCommentThreadReply.create).toHaveBeenCalledTimes(1);
});

test('comment reactions are idempotent and do not write to article reactions',async()=>{
 const {tx,service}=fixture();
 await expect(service.setCommentReaction(author,'car','story','comment',true)).resolves.toEqual({liked:true,likes:1});
 await service.setCommentReaction(author,'car','story','comment',true);
 expect(tx.garageCommentReaction.createMany).toHaveBeenCalledTimes(2);
 expect(tx.garageCommentReaction.createMany).toHaveBeenCalledWith({
  data:[{commentId:'comment',userId:'u1'}],skipDuplicates:true,
 });
 await service.setCommentReaction(author,'car','story','comment',false);
 expect(tx.garageCommentReaction.deleteMany).toHaveBeenCalledWith({where:{commentId:'comment',userId:'u1'}});
 expect(tx.garageArticleReaction.createMany).not.toHaveBeenCalled();
 expect(tx.garageArticleReaction.deleteMany).not.toHaveBeenCalled();
});

test('one report per reporter and target, with no report state leaking to the public thread',async()=>{
 const {tx,service}=fixture();
 tx.garageArticleReport.findUnique.mockResolvedValueOnce({state:'CLOSED'});
 await expect(service.report(author,'car','story',{reason:'ABUSE',commentId:'comment'})).resolves.toEqual({received:true});
 expect(tx.garageArticleReport.create).not.toHaveBeenCalled();
 expect(Object.hasOwn(await service.publicThread('car','story'),'reports')).toBe(false);
});

test('only ADMIN can resolve a report, with auditable hide and no public reporter data',async()=>{
 const {tx,service}=fixture();
 await expect(service.resolve(author,'report',{action:'HIDE',note:'Проверено'})).rejects.toBeInstanceOf(ForbiddenException);
 await expect(service.resolve(moderator,'report',{action:'HIDE',note:'Проверено'})).resolves.toEqual({resolved:true});
 expect(tx.garageArticleComment.updateMany).toHaveBeenCalledWith(expect.objectContaining({
  where:{id:'comment',entryId:'story',state:'VISIBLE'},data:expect.objectContaining({state:'HIDDEN'}),
 }));
 expect(tx.auditLog.create).toHaveBeenCalledWith({data:expect.objectContaining({userId:'moderator',entityId:'report',action:'GARAGE_REPORT_HIDE'})});
});

test('article reports use the same ADMIN takedown as the regular article screen',async()=>{
 const {journal,tx,service}=fixture();
 tx.garageArticleReport.findFirst.mockResolvedValueOnce({id:'report',entryId:'story',commentId:null,entry:{status:'PUBLISHED',version:2}});
 await expect(service.resolve(moderator,'report',{action:'HIDE',note:'Проверено'})).resolves.toEqual({resolved:true});
 expect(journal.hideArticle).toHaveBeenCalledWith(tx,moderator,'story',{action:'HIDE',version:2,reason:'Проверено'});
});

test('rejects a reported comment on a different article before creating the report',async()=>{
 const {tx,service}=fixture();
 tx.garageArticleComment.findFirst.mockResolvedValueOnce(null);
 await expect(service.report(author,'car','story',{reason:'SPAM',commentId:'unrelated-comment'})).rejects.toBeInstanceOf(NotFoundException);
 expect(tx.garageArticleComment.findFirst).toHaveBeenCalledWith(expect.objectContaining({
  where:expect.objectContaining({id:'unrelated-comment',entryId:'story'}),
 }));
 expect(tx.garageArticleReport.create).not.toHaveBeenCalled();
});

test.each([
 ['no linked participant',null],
 ['closed profile',{...profile,isPublic:false}],
 ['no identity consent',{...profile,publicationConsent:{identity:false}}],
 ['obsolete publication consent',{...profile,publicationConsentVersion:'publication-v3@legal-document-photoProfileConsent-old'}],
 ['restricted publication',{...profile,publicationRestrictions:'requires review'}],
 ['merged source',{...profile,mergeAsSource:{targetId:'canonical'}}],
])('blocks roots, replies and new reactions from %s but keeps reads',async(_label,participant)=>{
 const {tx,service}=fixture();
 tx.user.findUnique.mockResolvedValue({isActive:true,participant});
 expect(await service.memberThread(author,'car','story')).toMatchObject({canComment:false,items:[{id:'comment'}]});
 for(const replyToId of [undefined,'comment']){
  await expect(service.createComment(author,'car','story',{requestKey:key,body:'Новый текст',replyToId})).rejects.toBeInstanceOf(ForbiddenException);
 }
 expect(tx.garageArticleComment.create).not.toHaveBeenCalled();
 await expect(service.setReaction(author,'car','story',true)).rejects.toBeInstanceOf(ForbiddenException);
 expect(tx.garageArticleReaction.createMany).not.toHaveBeenCalled();
 await service.setReaction(author,'car','story',false);
 expect(tx.garageArticleReaction.deleteMany).toHaveBeenCalled();
});
