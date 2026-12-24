import {BadRequestException,ConflictException,Injectable,NotFoundException} from '@nestjs/common';
import {randomUUID} from 'node:crypto';
import {PrismaService} from '../prisma/prisma.service';
import type {Prisma} from '../generated/prisma/client';
import {MediaService} from '../media/media.service';
import {readStudioProfile} from './studio-profile';
import {asStudioObject,readStudioWorkUploads,studioPhotoStorageKey} from './studio-photo-registry';
import {featureEnabled,featureControlsFromNavigation} from './feature-controls';
import {fromStudioApplication,publicPartner} from './studio-placement';

export const studioPhotoMaxBytes=5*1024*1024;
type Db=Pick<Prisma.TransactionClient,'studioApplication'|'siteSettings'>;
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
  const settings=await db.siteSettings.findUnique({where:{id:'default'},select:{partners:true,navigation:owner===undefined}});
  if(owner===undefined&&!featureEnabled('usdPro',featureControlsFromNavigation(settings?.navigation)))throw fileMissing();
  const rows=Array.isArray(settings?.partners)?settings.partners:[];
  const row=rows.find(value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&value.id===id) as Record<string,unknown>|undefined;
  if(!row||row.tier!=='STUDIO'||!readStudioProfile(row.studioProfile))throw fileMissing();
  return {applicationId:app.id,storedProfile:app.profile,row};
 }

 async upload(owner:string,id:string,file?:{buffer:Buffer;mimetype:string}){
  if(!file?.buffer?.length)throw new BadRequestException('Выберите фотографию.');
  const photoId=randomUUID();
  return this.db.$transaction(async tx=>{
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'usd-studio-gallery:'+id}))`;
    const {applicationId,storedProfile}=await this.studio(tx,id,owner);
    // Append to the private registry, not its deliberately lossy read projection.
    const stored=asStudioObject(storedProfile);
    const uploads=stored.studioWorkUploads??[];
    if(Array.isArray(uploads)&&uploads.length>=80)
     throw new ConflictException('Достигнут предел загрузок студии. Обратитесь в редакцию каталога.');
    if(!Array.isArray(uploads)||readStudioWorkUploads(stored).length!==uploads.length)
     throw new ConflictException('Не удалось проверить прежние фотографии. Обратитесь в редакцию каталога.');
    const contentType=file.mimetype.toLowerCase();
    await this.media.writeStudioPhoto(studioPhotoStorageKey(applicationId,photoId),file.buffer,contentType);
    const profile={...stored,studioWorkUploads:[...uploads,{id:photoId,contentType}]} as Prisma.InputJsonObject;
    await tx.studioApplication.update({where:{id:applicationId},data:{profile}});
    return {id:photoId};
   },{timeout:17000});
 }

 private async photo(id:string,photoId:string,owner?:string){
  if(!validPhoto(photoId))throw fileMissing();
  // Never combine an earlier publication flag with a later work/registry.
  // Read only the authorization metadata inside MVCC, not the object bytes.
  const reference=await this.db.$transaction(async tx=>{
   const {applicationId,storedProfile,row}=await this.studio(tx,id,owner);
   if(owner===undefined){
    const profile=publicPartner(row,true)?.studioProfile;
    if(!profile?.works?.some(work=>work.photos?.some(photo=>photo.id===photoId)))throw fileMissing();
   }
   const photo=readStudioWorkUploads(storedProfile).find(item=>item.id===photoId);
   if(!photo)throw fileMissing();
   return {key:studioPhotoStorageKey(applicationId,photoId),contentType:photo.contentType};
  },{isolationLevel:'RepeatableRead'});
  return {body:await this.media.readStudioPhoto(reference.key),contentType:reference.contentType};
 }

 ownerPhoto(owner:string,id:string,photoId:string){return this.photo(id,photoId,owner);}
 publicPhoto(id:string,photoId:string){return this.photo(id,photoId);}
}
