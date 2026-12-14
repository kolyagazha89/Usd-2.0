import {siteFeatureEnabled} from '../site-settings/feature-controls';
import {BadRequestException,Injectable,NotFoundException} from '@nestjs/common';
import {Prisma} from '../generated/prisma/client';
import {publicationVersion} from '../participants/publication-consent';
import {PrismaService} from '../prisma/prisma.service';
import {equipmentSnapshotField,snapshotHasCatalogModel} from './equipment-snapshot';
import {equipmentCategories,filterEquipmentBrand,findPublicEquipment,publicEquipmentBrands,normalizeEquipmentCatalog,searchPublicEquipment,type PublicEquipmentModel} from './public-equipment-model';

type Db=Prisma.TransactionClient;
type Installation={id:string;brand:string;model:string};
type ResultRow={id:string;stageId:string;stageName:string;date:Date;classId:string;className:string;direction:string;
 unit:'DB'|'MPS';value:string;carId:string;brand:string;model:string;snapshot:unknown};
const pageSize=20;

export function publicEquipmentEnabled(db:Pick<PrismaService,'siteSettings'>){
 return siteFeatureEnabled(db,'publicEquipment');
}
function pageNumber(value?:string){
 if(value!==undefined&&!/^(?:0|[1-9]\d?)$/.test(value))throw new BadRequestException('Некорректная страница каталога');
 return Number(value??0);
}
function catalogQuery(query?:string){
 if(query!==undefined&&(typeof query!=='string'||query.length>100||/[\u0000-\u001f\u007f]/u.test(query)))throw new BadRequestException('Сократите запрос до 100 символов');
 return query?.trim()??'';
}
function unitKey(unit?:string){
 if(unit===undefined||unit==='')return null;
 if(unit!=='DB'&&unit!=='MPS')throw new BadRequestException('Выберите дБ или м/с');
 return unit;
}
function classKey(id?:string){
 if(id===undefined||id==='')return null;
 if(typeof id!=='string'||!/^[a-z0-9_-]{1,128}$/i.test(id))throw new BadRequestException('Некорректный класс');
 return id;
}
const isDocumentSuffix=(version:string)=>/^@legal-document-photoProfileConsent-[A-Za-z0-9-]+$/.test(version);

function publicVehicle(document:string){
 return Prisma.sql`car."isActive"=true AND car."isPublic"=true AND person."isPublic"=true
  AND person."publicationConsentAt" IS NOT NULL AND COALESCE(btrim(person."publicationRestrictions"),'')=''
  AND person."publicationConsentVersion" ~ '^publication-v[^@]+@legal-document-photoProfileConsent-[A-Za-z0-9-]+$'
  AND right(person."publicationConsentVersion",length(${document}))=${document}
  AND person."publicationConsent" @> '{"identity":true,"car":true}'::jsonb
  AND NOT EXISTS (SELECT 1 FROM "ParticipantMergeRedirect" merge WHERE merge."sourceId"=person.id)`;
}

function installedPart(model:PublicEquipmentModel){
 if(model.category==='HEAD_UNIT')return Prisma.sql`EXISTS(
  SELECT 1 FROM "CarHeadUnit" part WHERE part."versionId"=version.id AND part."catalogEntryId"=${model.id})`;
 if(model.category==='AMPLIFIER')return Prisma.sql`EXISTS(
  SELECT 1 FROM "CarAmplifier" part WHERE part."versionId"=version.id AND part."catalogEntryId"=${model.id})`;
 return Prisma.sql`EXISTS(SELECT 1 FROM "CarAudioComponent" part
  WHERE part."versionId"=version.id AND part."catalogEntryId"=${model.id}
  AND ${model.category==='SUBWOOFER'?Prisma.sql`part.type::text='SUBWOOFER'`:Prisma.sql`part.type::text<>'SUBWOOFER'`})`;
}

function recordedPart(model:PublicEquipmentModel){
 const field=equipmentSnapshotField(model.category);
 if(!field)return Prisma.sql`FALSE`;
 const parts=Prisma.sql`registration."configurationSnapshot" -> ${field}::text`;
 return Prisma.sql`EXISTS(SELECT 1 FROM jsonb_array_elements(
  CASE WHEN jsonb_typeof(${parts})='array' THEN ${parts} ELSE '[]'::jsonb END) part
  WHERE part->>'catalogEntryId'=${model.id}
  ${model.category==='SUBWOOFER'?Prisma.sql`AND part->>'type'='SUBWOOFER'`:
   model.category==='AUDIO_COMPONENT'?Prisma.sql`AND part->>'type'<>'SUBWOOFER'`:Prisma.empty})`;
}

@Injectable()
export class PublicEquipmentService{
 constructor(private readonly db:PrismaService){}

 async list(q?:string,category?:string,page?:string,brand?:string){
  if(!await publicEquipmentEnabled(this.db))return {enabled:false,items:[],hasMore:false,total:0};
  const position=pageNumber(page),search=catalogQuery(q);
  if(category&&!(equipmentCategories as readonly string[]).includes(category))throw new BadRequestException('Категория оборудования не найдена');
  const settings=await this.db.siteSettings.findUnique({where:{id:'default'},select:{catalogs:true}});
  const rows=filterEquipmentBrand(normalizeEquipmentCatalog(settings?.catalogs),catalogQuery(brand));
  const found=searchPublicEquipment(rows,search,category);
  return {enabled:true,items:found.slice(position*pageSize,(position+1)*pageSize),hasMore:found.length>(position+1)*pageSize&&position<99,total:found.length};
 }

 async brands(q?:string,page?:string){
  if(!await publicEquipmentEnabled(this.db))return {enabled:false,items:[],total:0,hasMore:false};
  const position=pageNumber(page),search=catalogQuery(q);
  const settings=await this.db.siteSettings.findUnique({where:{id:'default'},select:{catalogs:true}});
  const found=publicEquipmentBrands(normalizeEquipmentCatalog(settings?.catalogs),search);
  return {enabled:true,items:found.slice(position*pageSize,(position+1)*pageSize),total:found.length,
   hasMore:found.length>(position+1)*pageSize&&position<99};
 }
 async detail(id:string,installPage?:string,resultPage?:string,unit?:string,cls?:string){
  if(!await publicEquipmentEnabled(this.db))throw new NotFoundException('Каталог оборудования пока недоступен');
  const installs=pageNumber(installPage),measures=pageNumber(resultPage),selectedUnit=unitKey(unit),selectedClass=classKey(cls);
  return this.db.$transaction(async tx=>{
   const settings=await tx.siteSettings.findUnique({where:{id:'default'},select:{catalogs:true,legal:true}});
   const model=findPublicEquipment(settings?.catalogs,id);
   if(!model)throw new NotFoundException('Модель не найдена');
   // The inventory has these categories, but older system versions store their
   // power and DSP details as free text. Never infer a verified link from it.
   if(!equipmentSnapshotField(model.category))return {model,evidenceScope:'CATALOG_ONLY',installations:[],results:[],moreInstallations:false,moreResults:false};
   const version=publicationVersion(settings?.legal),document=version?.slice(version.indexOf('@'));
   if(!document||!isDocumentSuffix(document))return {model,installations:[],results:[],moreInstallations:false,moreResults:false};
   const [cars,results]=await Promise.all([
    this.installations(tx,model,document,installs),
    this.results(tx,model,document,measures,selectedUnit,selectedClass),
   ]);
   return {model,installations:cars.slice(0,pageSize),results:results.slice(0,pageSize).flatMap(({snapshot,...row})=>
    snapshotHasCatalogModel(snapshot,model.category,model.id)?[row]:[]),
    moreInstallations:cars.length>pageSize&&installs<99,moreResults:results.length>pageSize&&measures<99};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
 }

 private installations(tx:Db,model:PublicEquipmentModel,document:string,page:number){
  return tx.$queryRaw<Installation[]>`
   SELECT car.id,car.brand,car.model FROM "Car" car JOIN "Participant" person ON person.id=car."participantId"
   WHERE ${publicVehicle(document)} AND EXISTS (
    SELECT 1 FROM "CarConfiguration" config JOIN "CarConfigurationVersion" version
    ON version."configurationId"=config.id AND version.version=config."currentVersion"
    WHERE config."carId"=car.id AND config."isActive"=true
     AND version."additionalDescription" IS DISTINCT FROM 'USD_ON_SITE_DRAFT_PENDING' AND ${installedPart(model)}
   )
   ORDER BY car.brand,car.model,car.id LIMIT ${pageSize+1} OFFSET ${page*pageSize}
  `;
 }

 private results(tx:Db,model:PublicEquipmentModel,document:string,page:number,unit:string|null,classId:string|null){
  return tx.$queryRaw<ResultRow[]>`
   SELECT measurement.id,stage.id AS "stageId",stage.name AS "stageName",stage.date,
    class.id AS "classId",class.name AS "className",direction.name AS direction,
    measurement.unit::text AS unit,measurement.value::text AS value,
    car.id AS "carId",car.brand,car.model,registration."configurationSnapshot" AS snapshot
   FROM "Result" measurement JOIN "Registration" registration ON registration.id=measurement."registrationId"
   JOIN "RegistrationClass" registrationclass ON registrationclass.id=measurement."registrationClassId"
   JOIN "Class" class ON class.id=registrationclass."classId" JOIN "Direction" direction ON direction.id=class."directionId"
   JOIN "Stage" stage ON stage.id=registration."stageId"
   JOIN "Car" car ON car.id=registration."carId" AND car."participantId"=registration."participantId"
   JOIN "Participant" person ON person.id=registration."participantId"
   WHERE ${publicVehicle(document)}
    AND person."publicationConsent" @> '{"results":true}'::jsonb
    AND registration.status='ACTIVE' AND stage."isDeleted"=false AND stage.status IN ('PUBLISHED','COMPLETED')
    AND stage."resultsPublishedAt" IS NOT NULL
    AND (measurement."verificationStatus"='VERIFIED' OR (measurement."isHistorical"=false AND measurement."verificationStatus"='NOT_REQUIRED'))
    AND measurement.unit=class.unit AND measurement.unit IN ('DB','MPS')
    AND regexp_replace(lower(direction.name||class.code),'[^[:alnum:]]','','g') !~ '(bassrace|бас+рейс)'
    AND NOT COALESCE(registration."configurationSnapshot" @> '{"configurationPending":true}'::jsonb,false)
    AND NOT COALESCE(registration."configurationSnapshot" @> '{"legacyImport":true}'::jsonb,false)
    AND NOT COALESCE(registration."configurationSnapshot" @> '{"configurationAvailable":false}'::jsonb,false)
    AND ${recordedPart(model)}
    ${unit?Prisma.sql`AND measurement.unit::text=${unit}`:Prisma.empty}
    ${classId?Prisma.sql`AND class.id=${classId}`:Prisma.empty}
   ORDER BY stage.date DESC,measurement.id DESC LIMIT ${pageSize+1} OFFSET ${page*pageSize}
  `;
 }
}
