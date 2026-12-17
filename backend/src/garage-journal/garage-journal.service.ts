import {siteFeatureEnabled} from '../site-settings/feature-controls';
import {communityGarageFollowing} from './community-follow-policy';
import {fullTeamManagement} from '../teams/team-management.service';
import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import type {AuthenticatedRequest} from '../auth/authenticated-request';
import {Prisma} from '../generated/prisma/client';
import {mayPublish,publicationVersion} from '../participants/publication-consent';
import {PrismaService} from '../prisma/prisma.service';
import type {GarageJournalDraftDto,GarageJournalOwnerDto,GarageJournalReviewDto} from './garage-journal.dto';
import {articleBlockText,normalizeArticleBlocks,readArticleBlocks,type ArticleBlock} from './journal-content';
import {canPublishGarageJournal,hasJournalText,journalTransition,normalizeJournalText,normalizeJournalTitle} from './journal-policy';

const publicSelect={id:true,title:true,body:true,blocks:true,publishedAt:true} as const;
const ownerSelect={...publicSelect,status:true,version:true,reviewReason:true,updatedAt:true} as const;
const visibility={
 isPublic:true,isActive:true,participantId:true,participant:{select:{
  isPublic:true,publicationConsent:true,publicationConsentAt:true,publicationConsentVersion:true,
  publicationRestrictions:true,mergeAsSource:{select:{targetId:true}},
 }},
} as const;
type Actor=AuthenticatedRequest['user'];
type Db=Prisma.TransactionClient;
const limit=20;

@Injectable()
export class GarageJournalService {
 constructor(private readonly db:PrismaService){}
 enabled(){
  return siteFeatureEnabled(this.db,'communityFollows');
 }
 private async requireEnabled(){if(!await this.enabled())throw new NotFoundException('Бортжурнал недоступен');}
 private carKey(carId:string){if(!/^[a-z0-9_-]{1,128}$/i.test(carId))throw new NotFoundException('Автомобиль не найден');}
 private ownerWhere(actor:Actor,carId:string){
  return {id:carId,isActive:true,participant:{mergeAsSource:null,user:{id:actor.sub,isActive:true}}} satisfies Prisma.CarWhereInput;
 }
 private requireAdmin(actor:Actor){if(actor.role!=='ADMIN')throw new ForbiddenException('Раздел доступен только администратору');}
 private async currentConsent(db:Db){
  const settings=await db.siteSettings.findUnique({where:{id:'default'},select:{legal:true}});
  return publicationVersion(settings?.legal);
 }
 private page(value?:string){
  if(value!==undefined&&!/^(?:0|[1-9]\d?)$/.test(value))throw new BadRequestException('Некорректная страница бортжурнала');
  return Number(value??0);
 }
 private empty(){return {enabled:false,items:[],hasMore:false};}

 async mine(actor:Actor,carId:string,page?:string){
  if(!await this.enabled())return this.empty();
  this.carKey(carId);
  const position=this.page(page);
  return this.db.$transaction(async tx=>{
   const car=await tx.car.findFirst({where:this.ownerWhere(actor,carId),select:visibility});
   if(!car)throw new NotFoundException('Автомобиль не найден');
   const [version,rows]=await Promise.all([
    this.currentConsent(tx),tx.garageJournalEntry.findMany({where:{carId,ownerParticipantId:car.participantId},select:ownerSelect,
     orderBy:[{updatedAt:'desc'},{id:'desc'}],skip:position*limit,take:limit+1}),
   ]);
   return {enabled:true,canPrepareDraft:true,canSubmit:canPublishGarageJournal(car,version),
    canPublishPhotos:mayPublish(car.participant,'carPhoto',version),items:rows.slice(0,limit),hasMore:rows.length>limit&&position<99};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }

 async mineById(actor:Actor,carId:string,id:string){
  await this.requireEnabled();this.carKey(carId);this.carKey(id);
  return this.db.$transaction(async tx=>{
   const car=await tx.car.findFirst({where:this.ownerWhere(actor,carId),select:{participantId:true}});
   if(!car)throw new NotFoundException('Статья недоступна');
   const entry=await tx.garageJournalEntry.findFirst({where:{id,carId,ownerParticipantId:car.participantId},select:ownerSelect});
   if(!entry)throw new NotFoundException('Статья недоступна');
   return entry;
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }

 async published(carId:string,page?:string,id?:string){
  if(!await this.enabled())return this.empty();
  this.carKey(carId);
  const position=this.page(page);
  return this.db.$transaction(async tx=>{
   const {car,version,where}=await this.publicationScope(tx,carId);
   const rows=await tx.garageJournalEntry.findMany({where:{...where,...(id?{id}:{})},select:publicSelect,
    orderBy:[{publishedAt:'desc'},{id:'desc'}],skip:position*limit,take:limit+1});
   if(id&&!rows.length)throw new NotFoundException('Статья недоступна');
   const showImages=mayPublish(car.participant,'carPhoto',version);
   return {enabled:true,items:rows.slice(0,limit).map(row=>({...row,blocks:readArticleBlocks(row.blocks,row.id,row.body,showImages)})),
    hasMore:!id&&rows.length>limit&&position<99};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }

 private async publicationScope(db:Db,carId:string){
  const [car,version]=await Promise.all([db.car.findUnique({where:{id:carId},select:visibility}),this.currentConsent(db)]);
  // No distinction between a nonexistent, hidden, retired or unconsented vehicle.
  if(!car||!canPublishGarageJournal(car,version)||!version)throw new NotFoundException('Автомобиль не найден');
  const where:Prisma.GarageJournalEntryWhereInput={carId,ownerParticipantId:car.participantId,status:'PUBLISHED',publishedAt:{not:null},
   submittedPublicationVersion:{endsWith:version.slice(version.indexOf('@'))}};
  return {car,version,where};
 }

 async requirePublicStory(db:Db,carId:string,id:string){
  await this.requireEnabled();this.carKey(carId);this.carKey(id);
  const {where,version}=await this.publicationScope(db,carId);
  const entry=await db.garageJournalEntry.findFirst({where:{...where,id},select:{id:true,carId:true,version:true}});
  if(!entry)throw new NotFoundException('Статья недоступна');
  return {entry,consentVersion:version};
 }

 async feed(page?:string){
  return this.readFeed(page);
 }

 async followingFeed(actor:Actor,page?:string){
  return this.readFeed(page,actor.sub);
 }

 private async readFeed(page?:string,userId?:string){
  if(!await this.enabled())return this.empty();
  const position=this.page(page);
  return this.db.$transaction(async tx=>{
   const version=await this.currentConsent(tx);
   if(!version)return {enabled:true,items:[],hasMore:false};
   const document=version.slice(version.indexOf('@'));
   const following=userId?communityGarageFollowing(userId,await fullTeamManagement(tx)):{};
   const rows=await tx.garageJournalEntry.findMany({where:{
    status:'PUBLISHED',publishedAt:{not:null},submittedPublicationVersion:{endsWith:document},
    car:{...this.publicCarWhere(document),...following},
   },select:{...publicSelect,ownerParticipantId:true,car:{select:{...visibility,id:true,brand:true,model:true}}},
    orderBy:[{submittedAt:'desc'},{id:'desc'}],skip:position*limit,take:limit+1});
   const items=rows.slice(0,limit).flatMap(row=>{
    if(row.ownerParticipantId!==row.car.participantId||!canPublishGarageJournal(row.car,version))return [];
    const blocks=readArticleBlocks(row.blocks,row.id,row.body,mayPublish(row.car.participant,'carPhoto',version));
    const cover=blocks.find(block=>block.kind==='image');
    const description=blocks.filter(block=>block.kind!=='image'&&block.kind!=='heading').map(articleBlockText).join(' ').slice(0,220);
    return [{id:row.id,title:row.title,publishedAt:row.publishedAt,description,cover,
     car:{id:row.car.id,brand:row.car.brand,model:row.car.model}}];
   });
   return {enabled:true,items,hasMore:rows.length>limit&&position<99};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }

 private publicCarWhere(document:string):Prisma.CarWhereInput{
  return {isActive:true,isPublic:true,participant:{
   isPublic:true,mergeAsSource:null,publicationConsentAt:{not:null},publicationConsentVersion:{endsWith:document},
   AND:[{OR:[{publicationRestrictions:null},{publicationRestrictions:''}]},
    {publicationConsent:{path:['identity'],equals:true}},{publicationConsent:{path:['car'],equals:true}}],
  }};
 }

 async followedCars(actor:Actor,page?:string){
  if(!await this.enabled())return this.empty();
  const position=this.page(page);
  return this.db.$transaction(async tx=>{
   const version=await this.currentConsent(tx);
   if(!version)return {enabled:true,items:[],hasMore:false};
   const document=version.slice(version.indexOf('@'));
   const rows=await tx.car.findMany({
    where:{...this.publicCarWhere(document),garageFollowers:{some:{userId:actor.sub}}},
    select:{...visibility,id:true,brand:true,model:true},
    orderBy:[{brand:'asc'},{model:'asc'},{id:'asc'}],skip:position*limit,take:limit+1,
   });
   const items=rows.slice(0,limit).filter(car=>canPublishGarageJournal(car,version))
    .map(({id,brand,model})=>({id,brand,model}));
   return {enabled:true,items,hasMore:rows.length>limit&&position<99};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }

 private async requireFollowableCar(db:Db,carId:string){
  const [car,version]=await Promise.all([
   db.car.findUnique({where:{id:carId},select:visibility}),this.currentConsent(db),
  ]);
  if(!car||!canPublishGarageJournal(car,version))throw new NotFoundException('Автомобиль не найден');
 }

 async followState(actor:Actor,carId:string){
  await this.requireEnabled();this.carKey(carId);
  return this.db.$transaction(async tx=>{
   await this.requireFollowableCar(tx,carId);
   const follow=await tx.garageCarFollow.findUnique({
    where:{userId_carId:{userId:actor.sub,carId}},select:{carId:true},
   });
   return {following:Boolean(follow)};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }

 async followCar(actor:Actor,carId:string){
  await this.requireEnabled();this.carKey(carId);
  return this.db.$transaction(async tx=>{
   await this.requireFollowableCar(tx,carId);
   const key={userId:actor.sub,carId};
   await tx.garageCarFollow.createMany({data:[key],skipDuplicates:true});
   return {following:true};
  });
 }

 async unfollowCar(actor:Actor,carId:string){
  await this.requireEnabled();this.carKey(carId);
  await this.db.garageCarFollow.deleteMany({where:{userId:actor.sub,carId}});
  return {following:false};
 }

 async create(actor:Actor,carId:string,input:GarageJournalDraftDto){
  await this.requireEnabled();this.carKey(carId);
  // A first upload needs an entry id. An empty document is not a paragraph.
  const text=input.body===''?{title:normalizeJournalTitle(input.title),body:'',blocks:[]}:normalizeJournalText(input.title,input.body);
  return this.db.$transaction(async tx=>{
   const own=await tx.car.findFirst({where:this.ownerWhere(actor,carId),select:{id:true,participantId:true}});
   if(!own)throw new NotFoundException('Автомобиль не найден');
   return tx.garageJournalEntry.upsert({
    where:{carId_ownerParticipantId_requestKey:{carId,ownerParticipantId:own.participantId,requestKey:input.requestKey}},
    create:{carId,ownerParticipantId:own.participantId,requestKey:input.requestKey,...text},update:{},select:ownerSelect,
   });
  });
 }

 async ownerAction(actor:Actor,carId:string,id:string,input:GarageJournalOwnerDto){
  await this.requireEnabled();this.carKey(carId);
  return this.db.$transaction(async tx=>{
   const current=await tx.car.findFirst({where:this.ownerWhere(actor,carId),select:{participantId:true}});
   if(!current)throw new NotFoundException('Запись не найдена');
   const where={id,carId,ownerParticipantId:current.participantId,car:this.ownerWhere(actor,carId)};
   const entry=await tx.garageJournalEntry.findFirst({where,select:{...ownerSelect,car:{select:visibility}}});
   if(!entry)throw new NotFoundException('Запись не найдена');
   const status=journalTransition(entry.status,'owner',input.action);
   if(!status||entry.version!==input.version)throw new ConflictException('Запись изменилась. Обновите список.');
   if(input.action==='PUBLISH'&&entry.reviewReason)throw new BadRequestException('Измените запись перед повторной публикацией.');
   let blocks:ArticleBlock[]|undefined;
   let text:{title?:string;body?:string}={};
   if(input.action==='EDIT'){
    if(input.blocks!==undefined){
     blocks=normalizeArticleBlocks(input.blocks,id);
     const summary=blocks.filter(block=>block.kind!=='image').map(articleBlockText).join(' ').slice(0,4000);
     text={title:normalizeJournalTitle(input.title),body:summary};
    }else text=normalizeJournalText(input.title,input.body);
   }
   // Do not publish a recovery placeholder from a pre-upgrade tab. Keep the
   // fallback for actual legacy text; never use a summary to publish invalid blocks.
   const scaffold=entry.status==='DRAFT'&&entry.version===1&&entry.blocks==null&&entry.body==='Черновик статьи';
   const finalBlocks=blocks??(status==='PUBLISHED'&&entry.blocks!=null?
    normalizeArticleBlocks(entry.blocks,id):readArticleBlocks(entry.blocks,id,entry.body));
   const authored=finalBlocks.some(block=>block.kind==='image'||block.kind!=='heading'&&hasJournalText(articleBlockText(block)));
   if(status==='PUBLISHED'&&(scaffold||!authored)){
    throw new BadRequestException('Добавьте в статью текст или фото.');
   }
   const images=finalBlocks.filter(block=>block.kind==='image');
   if(status==='PUBLISHED'&&images.some(image=>!hasJournalText(image.alt)))throw new BadRequestException('Укажите описание фотографии.');
   const photos=images.map(block=>block.assetId);
   if(photos.length&&(input.action==='PUBLISH'||blocks)){
    const completed=await tx.garageJournalPhotoUpload.count({where:{entryId:id,userId:actor.sub,targetId:{in:photos},completedAt:{not:null}}});
    if(completed!==photos.length)throw new BadRequestException('Дождитесь загрузки фотографий в статье.');
   }
   let version:string|null=null;
   if(status==='PUBLISHED'){
    version=await this.currentConsent(tx);
    // A rejected edit must not silently withdraw or replace the published story.
    // Public reads continue to check current consent independently.
    if(!canPublishGarageJournal(entry.car,version)||(photos.length&&!mayPublish(entry.car.participant,'carPhoto',version))){
     throw new BadRequestException('Чтобы опубликовать статью, откройте профиль и машину. Для статьи с фото разрешите показ фотографий автомобиля.');
    }
   }
   const date=status==='PUBLISHED'?(entry.publishedAt??new Date()):null;
   const changed=await tx.garageJournalEntry.updateMany({where:{...where,status:entry.status,version:input.version},data:{
    ...text,...(blocks?{blocks}:{}),status,version:{increment:1},publishedAt:date,reviewReason:null,submittedPublicationVersion:version,
    submittedAt:date,
   }});
   if(changed.count!==1)throw new ConflictException('Запись изменилась. Обновите список.');
   await tx.auditLog.create({data:{userId:actor.sub,action:'GARAGE_JOURNAL_'+input.action,entity:'GarageJournalEntry',entityId:id,metadata:{carId,status}}});
   return tx.garageJournalEntry.findFirstOrThrow({where,select:ownerSelect});
  });
 }

 async moderation(actor:Actor,page?:string){
  this.requireAdmin(actor);
  if(!await this.enabled())return this.empty();
  const position=this.page(page);
  const rows=await this.db.garageJournalEntry.findMany({where:{status:'PUBLISHED'},select:{
   ...ownerSelect,car:{select:{id:true,brand:true,model:true}},
  },orderBy:[{submittedAt:'desc'},{id:'desc'}],skip:position*limit,take:limit+1});
  return {enabled:true,items:rows.slice(0,limit),hasMore:rows.length>limit&&position<99};
 }

 async moderate(actor:Actor,id:string,input:GarageJournalReviewDto){
  await this.requireEnabled();this.requireAdmin(actor);
  return this.db.$transaction(tx=>this.hideArticle(tx,actor,id,input));
 }

 async hideArticle(tx:Db,actor:Actor,id:string,input:GarageJournalReviewDto){
  await this.requireEnabled();this.requireAdmin(actor);
  const reason=input.reason?.trim();
  if(!reason)throw new BadRequestException('Укажите причину снятия с публикации.');
  const entry=await tx.garageJournalEntry.findUnique({where:{id},select:{carId:true,status:true,version:true}});
  if(!entry)throw new NotFoundException('Запись не найдена');
  const status=journalTransition(entry.status,'moderator',input.action);
  if(!status||entry.version!==input.version)throw new ConflictException('Запись изменилась. Обновите список.');
  const changed=await tx.garageJournalEntry.updateMany({where:{id,version:input.version,status:entry.status},data:{
   status,version:{increment:1},publishedAt:null,reviewReason:reason,submittedAt:null,submittedPublicationVersion:null,
  }});
  if(changed.count!==1)throw new ConflictException('Запись изменилась. Обновите список.');
  await tx.auditLog.create({data:{userId:actor.sub,action:'GARAGE_JOURNAL_HIDE',entity:'GarageJournalEntry',entityId:id,metadata:{carId:entry.carId,status}}});
  return tx.garageJournalEntry.findUniqueOrThrow({where:{id},select:ownerSelect});
 }
}
