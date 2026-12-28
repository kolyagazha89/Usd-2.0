import {BadRequestException,ConflictException,HttpException,Injectable,NotFoundException} from '@nestjs/common';
import {randomUUID} from 'node:crypto';
import {PrismaService} from '../prisma/prisma.service';
import type {Prisma} from '../generated/prisma/client';
import {MediaService} from '../media/media.service';
import {readStudioProfile} from './studio-profile';
import {asStudioObject,readStudioLogoUploads,readStudioWorkUploads,studioLogoLimit,studioLogoStorageKey,studioPhotoStorageKey} from './studio-photo-registry';
import {featureEnabled,featureControlsFromNavigation} from './feature-controls';
import {fromStudioApplication,publicPartner} from './studio-placement';
import {studioHasPublicOwner} from './studio-public-owner';

import {lockStudioForPublicWrite,sourceStudioRows} from './studio-source';
import {lockCanonicalPortfolio,readCanonicalAsset,insertCanonicalAsset,readCanonicalListedWorkByAsset} from './studio-portfolio-repository';
import {activePublicPortfolio,canonicalListedWork,studioMetadataOnly} from './studio-public-portfolio';
export const studioPhotoMaxBytes=5*1024*1024;
type Db=Prisma.TransactionClient;
const fileMissing=()=>new NotFoundException('Фотография студии не найдена.');
const validPhoto=(id:string)=>/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);

@Injectable()
export class StudioGalleryService {
 constructor(private readonly db:PrismaService,private readonly media:MediaService){}

 private async studio(db:Db,id:string,owner?:string){
  if(process.env.USD_VENUE_LAN_MODE==='true'||!fromStudioApplication(id))throw fileMissing();
  const app=await db.studioApplication.findFirst({where:{id:id.slice(7),state:'ACCEPTED',partnerId:id,
   ...(owner!==undefined?{userId:owner}:{})},select:{id:true,profile:true}});
  if(!app)throw fileMissing();
  if(owner===undefined){
   const settings=await db.siteSettings.findUnique({where:{id:'default'},select:{navigation:true}});
   if(!featureEnabled('usdPro',featureControlsFromNavigation(settings?.navigation))||!await studioHasPublicOwner(db,id))throw fileMissing();
  }
  const rows=await sourceStudioRows(db,id);
  const raw=rows.length===1?asStudioObject(rows[0]):undefined;
  // Only an active registry can have canonical portfolio authority. Legacy
  // rows keep their existing upload registry; active rows never fall back.
  const registry=await db.studioRegistry.findUnique({where:{studioId:id},select:{active:true}});
  const canonical=registry?.active?await activePublicPortfolio(db,id):false;
  const row=raw&&(canonical?studioMetadataOnly(raw):raw);
  if(!row||row.tier!=='STUDIO'||!readStudioProfile(row.studioProfile))throw fileMissing();
  return {applicationId:app.id,storedProfile:app.profile,row,canonical:!!canonical};
 }

 async upload(owner:string,id:string,file?:{buffer:Buffer;mimetype:string},kind:'work'|'logo'='work'){
  if(!file?.buffer?.length)throw new BadRequestException('Выберите фотографию.');
  const photoId=randomUUID();
  return this.db.$transaction(async tx=>{
    // Match canonical cutover and document writer lock ordering. If the
    // authority changes before acquiring the source barrier, studio() sees it.
    if(!fromStudioApplication(id))throw fileMissing();
    await lockStudioForPublicWrite(tx,id);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'usd-studio-gallery:'+id}))`;
    const {applicationId,storedProfile,canonical}=await this.studio(tx,id,owner);
    if(canonical&&kind==='work'){
     if(!await lockCanonicalPortfolio(tx,id))throw fileMissing();
     const [recent]=await tx.$queryRaw<{total:number}[]>`SELECT count(*)::int AS total FROM (
      SELECT 1 FROM "StudioPortfolioAsset" WHERE "studioId"=${id}
       AND "createdAt">=now()-INTERVAL '24 hours' LIMIT 120) fresh`;
     if(recent.total>=120)throw new HttpException('За последние 24 часа загружено 120 фотографий. Повторите позже.',429);
     if(readStudioLogoUploads(storedProfile).some(logo=>logo.id===photoId)||await readCanonicalAsset(tx,id,photoId))
      throw new ConflictException('Не удалось выделить новый идентификатор фотографии. Повторите загрузку.');
     const contentType=file.mimetype.toLowerCase();
     // Asset ledger entries authorize reads only after successful object write.
     // A failed object write does not create an asset; no destructive S3
     // cleanup is inferred if a later commit fails (private unreferenced key).
     await this.media.writeStudioPhoto(studioPhotoStorageKey(applicationId,photoId),file.buffer,contentType);
     await insertCanonicalAsset(tx,id,photoId,contentType);
     return {id:photoId};
    }
    // Append to the private registry, not its deliberately lossy read projection.
    const stored=asStudioObject(storedProfile);
    const registry=kind==='logo'?'studioLogoUploads':'studioWorkUploads';
    const key=kind==='logo'?studioLogoStorageKey:studioPhotoStorageKey;
    const uploads=stored[registry]??[];
    if(Array.isArray(uploads)&&uploads.length>=(kind==='logo'?studioLogoLimit:80))
     throw new ConflictException('Достигнут предел загрузок студии. Обратитесь в редакцию каталога.');
    if(!Array.isArray(uploads)||(kind==='logo'?readStudioLogoUploads(stored):readStudioWorkUploads(stored)).length!==uploads.length)
     throw new ConflictException('Не удалось проверить прежние фотографии. Обратитесь в редакцию каталога.');
    const contentType=file.mimetype.toLowerCase();
    await this.media.writeStudioPhoto(key(applicationId,photoId),file.buffer,contentType);
    const profile={...stored,[registry]:[...uploads,{id:photoId,contentType}]} as Prisma.InputJsonObject;
    await tx.studioApplication.update({where:{id:applicationId},data:{profile}});
    return {id:photoId};
   },{timeout:17000});
 }

 private async photoReference(id:string,photoId:string,owner?:string){
  if(!validPhoto(photoId))throw fileMissing();
  // Never combine an earlier publication flag with a later work/registry.
  // Read only the authorization metadata inside MVCC, not the object bytes.
  return this.db.$transaction(async tx=>{
   const {applicationId,storedProfile,row,canonical}=await this.studio(tx,id,owner);
   const workPhoto=canonical?await readCanonicalAsset(tx,id,photoId):readStudioWorkUploads(storedProfile).find(item=>item.id===photoId);
   const logoPhoto=readStudioLogoUploads(storedProfile).find(item=>item.id===photoId);
   if(!workPhoto&&!logoPhoto||workPhoto&&logoPhoto)throw fileMissing();
   if(owner===undefined){
    const profile=publicPartner(row,true)?.studioProfile;
    if(!profile)throw fileMissing();
    if(logoPhoto){if(profile.logoPhotoId!==photoId)throw fileMissing();}
    else if(canonical){
     const work=canonicalListedWork(await readCanonicalListedWorkByAsset(tx,id,photoId));
     if(!work?.photos?.some(photo=>photo.id===photoId))throw fileMissing();
    }else if(!profile.works?.some(work=>work.photos?.some(photo=>photo.id===photoId)))throw fileMissing();
   }
   const photo=(logoPhoto??workPhoto)!;
   return {key:(logoPhoto?studioLogoStorageKey:studioPhotoStorageKey)(applicationId,photoId),contentType:photo.contentType};
  },{isolationLevel:'RepeatableRead'});
 }
 private async photo(id:string,photoId:string,owner?:string){
  const reference=await this.photoReference(id,photoId,owner);
  const body=await this.media.readStudioPhoto(reference.key);
  if(owner===undefined){
   const current=await this.photoReference(id,photoId);
   if(current.key!==reference.key||current.contentType!==reference.contentType)throw fileMissing();
  }
  return {body,contentType:reference.contentType};
 }

 ownerPhoto(owner:string,id:string,photoId:string){return this.photo(id,photoId,owner);}
 publicPhoto(id:string,photoId:string){return this.photo(id,photoId);}
}
