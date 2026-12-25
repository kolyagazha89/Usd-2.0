import {ConflictException} from '@nestjs/common';
import type {Prisma} from '../generated/prisma/client';

// SiteSettingsModule intentionally does not bind this token. Only the isolated
// acceptance fixture has an authorizer; production cutover is a separate task.
export const STUDIO_NATIVE_ADMISSION_AUTHORIZATION=Symbol.for('usd.studio-native-admission-authorization');
export type StudioNativeAdmissionAuthorization=(tx:Prisma.TransactionClient)=>Promise<void>;
export function studioIdentityConflict(){
 return new ConflictException('В этом городе такая студия уже есть в редакции. Проверьте прежнюю карточку.');
}

export async function assertStudioAdmissionAuthorization(tx:Prisma.TransactionClient,authorize:StudioNativeAdmissionAuthorization,applicationId:string){
 await authorize(tx);
 const [guard]=await tx.$queryRaw<{allowed:boolean}[]>`SELECT COALESCE(current_setting('usd.studio_native_admission',true)='studio-native-admission-v1-approved',false) AS allowed`;
 if(!guard?.allowed)throw new ConflictException('Приём в отдельный реестр студий пока не разрешён.');
 // The user's account may have changed since they submitted the application.
 // Once checked, do not allow deactivation underneath this approval.
 const [owner]=await tx.$queryRaw<{id:string}[]>`
  SELECT applicant.id FROM "StudioApplication" application JOIN "User" applicant ON applicant.id=application."userId"
  WHERE application.id=${applicationId} AND applicant."isActive" AND applicant."emailVerifiedAt" IS NOT NULL FOR SHARE OF applicant`;
 if(!owner)throw new ConflictException('Аккаунт владельца неактивен или электронная почта не подтверждена.');
}

export async function insertNativeStudio(tx:Prisma.TransactionClient,applicationId:string,studioId:string,identity:string,payload:Prisma.InputJsonObject,now:Date){
 // Projection, stable source position, approved app and cutover checks are
 // owned by the trigger. Never synthesize a legacy slot or overwrite a claim.
 const rows=await tx.$queryRaw<{studioId:string}[]>`
  INSERT INTO "StudioRegistry" ("studioId","applicationId",active,"legacySnapshot",payload,"activatedAt","nativeIdentityKey")
  VALUES (${studioId},${applicationId},true,'{}'::jsonb,${JSON.stringify(payload)}::jsonb,${now},${identity})
  ON CONFLICT ("nativeIdentityKey") DO NOTHING RETURNING "studioId"`;
 if(rows.length!==1)throw studioIdentityConflict();
}
