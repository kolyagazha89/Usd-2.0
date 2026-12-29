import {realStockEnabled} from '../market/market-stock-access';
import {normalizeStudioImage} from './studio-image-normalization';
import {isEditorialPhoto,isManagedEditorialPhoto,newsPhotoIsPublic,validEditorialPhoto} from '../site-settings/news-article';
import {lockSiteSettings} from '../site-settings/catalog-concurrency';
import {featureEnabled,featureControlsFromNavigation,siteFeatureEnabled} from '../site-settings/feature-controls';
import {getMarketStorefront} from '../market/market-storefront-policy';
import {readCommercialPublicMarketPhoto} from '../market/market-commercial-catalog.service';
import {normalizedSkuOption} from '../market/market-sku-attributes';
import {isMarketPhotoTarget,marketPhotoContentTypes,marketPhotoProduct} from '../market/market-photo-policy';
import {marketPilotEnabled} from '../market/market-reservation.service';
import {fullTeamManagement} from '../teams/team-management.service';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, ServiceUnavailableException, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import * as crypto from 'crypto';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { MediaTargetType } from './media-target-type';
import { teamPostIdFromAssetKey, teamPhotoKeys } from '../teams/team-photo-keys';
import { mayPublish, publicationVersion, consentMatchesPublicationDocument } from '../participants/publication-consent';
import {garagePhotoEntryId,isGaragePhotoTarget,readArticleBlocks} from '../garage-journal/journal-content';
import {canPublishGarageJournal} from '../garage-journal/journal-policy';

import { validateImageBytes, validateDocxBytes, validatePdfBytes } from './media-format-validation';

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const isVersionedDocumentTarget = (id: string) => id.startsWith('legal-document-') ||
  (id.startsWith('rules-draft-') && !isManagedEditorialPhoto(id));
const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const PROOF_TYPE = MediaTargetType.EXTERNAL_ACHIEVEMENT_PROOF;
const PDF_TYPE = 'application/pdf';
const isAllowedType = (type: string, targetType: MediaTargetType) =>
  ALLOWED_IMAGE_TYPES.has(type) || (targetType === MediaTargetType.SITE_ASSET && type === DOCX_TYPE) ||
  (targetType === PROOF_TYPE && type === PDF_TYPE);

@Injectable()
export class MediaService implements OnModuleInit, OnModuleDestroy {
  private proofCleanup?: NodeJS.Timeout;
  private readonly logger = new Logger(MediaService.name);

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || process.env.USD_VENUE_LAN_MODE === 'true' || !process.env.S3_ENDPOINT) return;
    this.proofCleanup = setInterval(() => {
      void this.cleanupExpiredProofs().catch(() => this.logger.warn('Private proof cleanup deferred'));
      void siteFeatureEnabled(this.prisma,'communityFollows').then(enabled=>{
        if(enabled)return this.cleanupExpiredGaragePhotos();
      }).catch(()=>this.logger.warn('Garage photo cleanup deferred'));
    }, 15 * 60 * 1000).unref();
  }

  onModuleDestroy() {
    clearInterval(this.proofCleanup);
  }

  async cleanupExpiredProofs() {
    // SET NULL on owner deletion preserves the storage cleanup receipt even
    // when an older API deletes the account during rollback. Wait for the
    // original upload URL to expire, so an old PUT cannot recreate an orphan.
    const where = {expiresAt: {lt: new Date()}, externalAchievement: {is: null}};
    const stale = await this.prisma.externalAchievementProofUpload.findMany({
      where, take: 16, orderBy: {expiresAt: 'asc'}, select: {id: true, userId: true},
    });
    for (const candidate of stale) {
      await this.prisma.$transaction(async tx => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'external-achievements:'+candidate.userId}))`;
        const file = await tx.externalAchievementProofUpload.findFirst({where: {...where, id: candidate.id}, select: {objectKey: true}});
        if (!file) return;
        const pending = await this.deleteStoredObjects([file.objectKey]);
        if (!pending.length) await tx.externalAchievementProofUpload.delete({where: {id: candidate.id}});
      }, {timeout: 20000});
    }
  }

  async cleanupExpiredGaragePhotos(){
    const where={expiresAt:{lt:new Date()},OR:[{entryId:null},{userId:null},{completedAt:null}]};
    const stale=await this.prisma.garageJournalPhotoUpload.findMany({
      where,take:16,orderBy:{expiresAt:'asc'},select:{id:true,objectKey:true},
    });
    for(const file of stale){
      await this.prisma.$transaction(async tx=>{
        const current=await tx.garageJournalPhotoUpload.findFirst({where:{...where,id:file.id},select:{objectKey:true}});
        if(!current||current.objectKey!==file.objectKey)return;
        const pending=await this.deleteStoredObjects([current.objectKey]);
        if(!pending.length)await tx.garageJournalPhotoUpload.deleteMany({where:{...where,id:file.id,objectKey:current.objectKey}});
      },{timeout:20000});
    }
  }

  // The on-site LAN journal deliberately excludes MediaUpload and binary RustFS
  // objects. Keep judging available offline without silently creating photos
  // or site assets that could never be returned to the central server.
  private assertWritableMediaMode() {
    if (process.env.USD_VENUE_LAN_MODE === 'true') {
      throw new ForbiddenException('На площадке фото и файлы не загружаются. Добавьте их позже на основном сайте USD.');
    }
  }

  private config() {
    const endpoint = process.env.S3_ENDPOINT;
    const region = process.env.S3_REGION ?? 'auto';
    const bucket = process.env.S3_BUCKET;
    const accessKey = process.env.S3_ACCESS_KEY_ID;
    const secretKey = process.env.S3_SECRET_ACCESS_KEY;
    if (!endpoint || !bucket || !accessKey || !secretKey) {
      throw new ServiceUnavailableException('S3-хранилище не настроено');
    }
    return { endpoint: endpoint.replace(/\/$/, ''), region, bucket, accessKey, secretKey };
  }

  private hashToken(value: string) {
    return crypto.createHash('sha256').update(value).digest('hex');
  }

  private async findUpload(uploadToken: string) {
    if (typeof uploadToken !== 'string') return null;
    const tokenHash = this.hashToken(uploadToken);
    if (uploadToken.startsWith('garage-')) {
      const file=await this.prisma.garageJournalPhotoUpload.findUnique({where:{tokenHash}});
      if(!file?.userId||!file.entryId)return null;
      return {...file,userId:file.userId,targetType:MediaTargetType.SITE_ASSET};
    }
    if (!uploadToken.startsWith('proof-')) {
      return this.prisma.mediaUpload.findUnique({where: {tokenHash}});
    }
    const proof = await this.prisma.externalAchievementProofUpload.findUnique({where: {tokenHash}});
    // A deleted owner cannot complete a pending upload.
    if (!proof?.userId) return null;
    return {...proof, userId: proof.userId, targetId: proof.userId, targetType: PROOF_TYPE};
  }

  private awsEncode(value: string) {
    return encodeURIComponent(value).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  }

  private canonicalUri(endpoint: string, bucket: string, key: string) {
    const pathStyle = process.env.S3_FORCE_PATH_STYLE === 'true';
    const base = new URL(endpoint);
    const encodedKey = key.split('/').map((part) => this.awsEncode(part)).join('/');
    if (pathStyle) return `/${this.awsEncode(bucket)}/${encodedKey}`;
    return `/${encodedKey}`;
  }

  private host(endpoint: string, bucket: string) {
    const url = new URL(endpoint);
    if (process.env.S3_FORCE_PATH_STYLE === 'true') return url.host;
    return `${bucket}.${url.host}`;
  }

  private signingKey(secret: string, date: string, region: string, service: string) {
    const kDate = crypto.createHmac('sha256', 'AWS4' + secret).update(date).digest();
    const kRegion = crypto.createHmac('sha256', kDate).update(region).digest();
    const kService = crypto.createHmac('sha256', kRegion).update(service).digest();
    return crypto.createHmac('sha256', kService).update('aws4_request').digest();
  }

  private presignedUrl(method: string, key: string, contentType: string | null, expiresIn: number) {
    const cfg = this.config();
    const service = 's3';
    const now = new Date();
    const amzDate = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    const date = amzDate.slice(0, 8);
    const credentialScope = `${date}/${cfg.region}/${service}/aws4_request`;
    const host = this.host(cfg.endpoint, cfg.bucket);
    const canonicalUri = this.canonicalUri(cfg.endpoint, cfg.bucket, key);
    const params: Record<string, string> = {
      'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
      'X-Amz-Credential': `${cfg.accessKey}/${credentialScope}`,
      'X-Amz-Date': amzDate,
      'X-Amz-Expires': String(expiresIn),
      'X-Amz-SignedHeaders': contentType ? 'content-type;host' : 'host',
    };
    const canonicalQuery = Object.keys(params).sort().map((k) => `${this.awsEncode(k)}=${this.awsEncode(params[k])}`).join('&');
    const canonicalHeaders = contentType
      ? `content-type:${contentType}\nhost:${host}\n`
      : `host:${host}\n`;
    const signedHeaders = contentType ? 'content-type;host' : 'host';
    const payloadHash = 'UNSIGNED-PAYLOAD';
    const canonicalRequest = [method, canonicalUri, canonicalQuery, canonicalHeaders, signedHeaders, payloadHash].join('\n');
    const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, crypto.createHash('sha256').update(canonicalRequest).digest('hex')].join('\n');
    const signature = crypto.createHmac('sha256', this.signingKey(cfg.secretKey, date, cfg.region, service)).update(stringToSign).digest('hex');
    params['X-Amz-Signature'] = signature;
    const baseUrl = new URL(cfg.endpoint);
    baseUrl.host = host;
    baseUrl.pathname = canonicalUri;
    baseUrl.search = Object.keys(params).sort().map((k) => `${this.awsEncode(k)}=${this.awsEncode(params[k])}`).join('&');
    return baseUrl.toString();
  }

  /** Read-only signed bucket HEAD. No listing, uploading or disclosure of storage credentials. */
  async checkStorageHealth():Promise<void>{
    const url=this.presignedUrl('HEAD','',null,30);
    const response=await fetch(url,{method:'HEAD',signal:AbortSignal.timeout(2000),redirect:'error'});
    if(!response.ok)throw new ServiceUnavailableException('Хранилище недоступно для проверки');
  }

  async deleteStoredObjects(keys: string[]): Promise<string[]> {
    const pending: string[] = [];
    const deadline = Date.now() + 15000;
    for (const key of keys) {
      if (Date.now() >= deadline) { pending.push(key); continue; }
      try {
        const response = await fetch(this.presignedUrl('DELETE', key, null, 60), {method:'DELETE',signal:AbortSignal.timeout(Math.min(5000,deadline-Date.now()))});
        if (!response.ok && response.status !== 404) pending.push(key);
      } catch { pending.push(key); }
    }
    return pending;
  }

  private objectUrl(key: string) {
    const cfg = this.config();
    const url = new URL(cfg.endpoint);
    const encodedKey = key.split('/').map((p) => this.awsEncode(p)).join('/');
    if (process.env.S3_FORCE_PATH_STYLE === 'true') {
      url.pathname = `/${this.awsEncode(cfg.bucket)}/${encodedKey}`;
    } else {
      url.host = `${cfg.bucket}.${url.host}`;
      url.pathname = `/${encodedKey}`;
    }
    return url.toString();
  }

  private async ensureTargetAccess(userId: string, role: string, targetType: MediaTargetType, targetId: string, canManageSiteAssets = false, allowReviewPreview = false, allowMergedAliasForRead = false) {
    if (targetType === PROOF_TYPE) {
      if (targetId !== userId || !await this.prisma.user.findFirst({
        where: {id: userId, participantId: {not: null}}, select: {id: true},
      })) throw new ForbiddenException('Подтверждение можно загрузить только для своего профиля');
      return;
    }
    if(targetType===MediaTargetType.SITE_ASSET&&isManagedEditorialPhoto(targetId)){
      if(role!=='ADMIN')throw new ForbiddenException('Фотографии статей доступны только редакции');
      if(isEditorialPhoto(targetId)&&!validEditorialPhoto(targetId))throw new BadRequestException('Некорректный идентификатор фотографии статьи');
      if(!allowReviewPreview&&await this.prisma.mediaUpload.findFirst({where:{targetType,targetId,completedAt:{not:null}},select:{id:true}}))
        throw new ConflictException('Эта фотография уже загружена. Добавьте новую.');
      return;
    }
    if(targetType===MediaTargetType.SITE_ASSET&&isMarketPhotoTarget(targetId)){
      const id=marketPhotoProduct(targetId);
      if(!id||(!realStockEnabled()&&(process.env.USD_MARKET_STOCK_OPERATIONS_ENABLED==='true'||!await marketPilotEnabled(this.prisma))))throw new NotFoundException('Фото магазина недоступно');
      if(role!=='ADMIN')throw new ForbiddenException('Фотографии магазина управляет администратор');
      if(!await this.prisma.marketProduct.findUnique({where:{id},select:{id:true}}))throw new NotFoundException('Товар недоступен');
      if(!allowReviewPreview&&await this.prisma.mediaUpload.findFirst({where:{targetType,targetId,completedAt:{not:null}},select:{id:true}})){
        throw new ConflictException('Эта фотография уже загружена. Добавьте новую.');
      }
      return;
    }
    if (targetType === MediaTargetType.SITE_ASSET && isGaragePhotoTarget(targetId)) {
      if(!await siteFeatureEnabled(this.prisma,'communityFollows'))throw new NotFoundException('Бортжурнал недоступен');
      const id=garagePhotoEntryId(targetId);
      if(!id)throw new NotFoundException('Фотография не найдена');
      const entry=await this.prisma.garageJournalEntry.findFirst({
        where:{id,...(role==='ADMIN'&&allowReviewPreview?{}:{car:{isActive:true,participant:{mergeAsSource:null,user:{id:userId,isActive:true}}}})},
        select:{ownerParticipantId:true,car:{select:{participantId:true}}},
      });
      if(!entry||entry.ownerParticipantId!==entry.car.participantId)throw new NotFoundException('Фотография не найдена');
      if(!allowReviewPreview&&await this.prisma.garageJournalPhotoUpload.findFirst({
        where:{targetId,completedAt:{not:null}},select:{id:true},
      }))throw new ConflictException('Эта фотография уже загружена. Добавьте новую.');
      return;
    }
    // Team photos share the SITE_ASSET storage infrastructure, but never its
    // broad CMS permission model. Each photo slot belongs to one real team post.
    if (targetType === MediaTargetType.SITE_ASSET && targetId.startsWith('team-post-')) {
      if (!(await fullTeamManagement(this.prisma))) throw new ForbiddenException('Полное управление командами выключено');
      const postId = teamPostIdFromAssetKey(targetId);
      if (!postId) throw new BadRequestException('Некорректный идентификатор фотографии команды');
      const post = await this.prisma.teamPost.findUnique({
        where: { id: postId },
        select: { status: true, team: { select: { commanderUserId: true, isActive: true } } },
      });
      if (!post) throw new NotFoundException('Публикация команды не найдена');
      if (role !== 'ADMIN' && (!post.team.isActive || post.team.commanderUserId !== userId ||
          (post.status !== 'DRAFT' && !(allowReviewPreview && post.status === 'IN_REVIEW')))) {
        throw new ForbiddenException('Загружать фотографии можно только в собственный черновик команды');
      }
      return;
    }
    if (targetType === MediaTargetType.SITE_ASSET) {
      if (role !== 'ADMIN' && !canManageSiteAssets) throw new ForbiddenException('Нет разрешения на управление файлами сайта');
      return;
    }
    if (role === 'ADMIN') return;
    if (targetType === MediaTargetType.PARTICIPANT_PHOTO) {
      const p = await this.prisma.participant.findFirst({ where: { id: targetId, user: { id: userId } }, select: { id: true } });
      if (!p) {
        // Read-only legacy media references may still point to the old ID.
        // Upload/complete stays forbidden for that ID after merging.
        const alias = allowMergedAliasForRead
          ? await this.prisma.participantMergeRedirect.findUnique({
              where:{sourceId:targetId},select:{targetId:true},
            })
          : null;
        const owner = alias
          ? await this.prisma.participant.findFirst({
              where:{id:alias.targetId,user:{id:userId}},select:{id:true},
            })
          : null;
        if (!owner) throw new ForbiddenException('Нет доступа к профилю');
      }
      return;
    }
    const car = await this.prisma.car.findFirst({ where: { id: targetId, participant: { user: { id: userId } } }, select: { id: true } });
    if (!car) throw new ForbiddenException('Нет доступа к автомобилю');
  }

  private async assertImmutableTargetAvailable(targetType: MediaTargetType, targetId: string) {
    if (targetType === MediaTargetType.SITE_ASSET && (isVersionedDocumentTarget(targetId) || targetId.startsWith('team-post-')) &&
        await this.prisma.mediaUpload.findFirst({where:{targetType,targetId,completedAt:{not:null}},select:{id:true}})) {
      throw new ConflictException(isVersionedDocumentTarget(targetId) ? 'Документ этой версии уже загружен. Создайте новую версию.' : 'Эта фотография уже загружена. Добавьте новую.');
    }
  }

  async prepare(userId: string, role: string, targetType: MediaTargetType, targetId: string, contentType: string, canManageSiteAssets = false) {
    this.assertWritableMediaMode();
    if (targetType === MediaTargetType.SITE_ASSET && (targetId.startsWith('team-post-') || isGaragePhotoTarget(targetId) || isMarketPhotoTarget(targetId) || isManagedEditorialPhoto(targetId)) &&
        !ALLOWED_IMAGE_TYPES.has(contentType.toLowerCase())) {
      throw new BadRequestException('Для фотографий разрешены только JPG, PNG и WebP');
    }
    if (!isAllowedType(contentType.toLowerCase(), targetType)) throw new BadRequestException('Разрешены JPG, PNG, WebP и DOCX для регламентов сайта');
    if (targetType === PROOF_TYPE && targetId === 'me') targetId = userId;
    await this.ensureTargetAccess(userId, role, targetType, targetId, canManageSiteAssets);
    await this.assertImmutableTargetAvailable(targetType, targetId);
    // Even ADMIN must upload the new profile's avatar to its canonical ID.
    // A source alias is read-only; completion performs a separate locked recheck.
    if (targetType === MediaTargetType.PARTICIPANT_PHOTO) {
      const alias = await this.prisma.participantMergeRedirect.findUnique({
        where: { sourceId: targetId }, select: { sourceId: true },
      });
      if (alias) throw new ConflictException('Нельзя изменить фото объединённого исторического профиля.');
    }
    // Disjoint token namespaces let legacy media continue using the same API.
    const garageEntryId=targetType===MediaTargetType.SITE_ASSET?garagePhotoEntryId(targetId):null;
    const token = targetType === PROOF_TYPE ? 'proof-' + crypto.randomBytes(29).toString('hex')
      : garageEntryId ? 'garage-'+crypto.randomBytes(29).toString('hex') : crypto.randomBytes(32).toString('hex');
    const prefix = targetType === MediaTargetType.PARTICIPANT_PHOTO ? 'participants' : targetType === MediaTargetType.CAR_PHOTO ? 'cars' : targetType === PROOF_TYPE ? 'private-achievements' : 'site';
    const key = targetType === PROOF_TYPE ? `usd/${prefix}/${crypto.randomUUID()}` : `usd/${prefix}/${targetId}/${crypto.randomUUID()}`;
    const expiresIn = Math.min(Math.max(Number(process.env.S3_UPLOAD_EXPIRES_SECONDS ?? 600), 60), 900);
    const data = {userId, objectKey: key, contentType: contentType.toLowerCase(), tokenHash: this.hashToken(token), expiresAt: new Date(Date.now() + expiresIn * 1000)};
    if (targetType === PROOF_TYPE) {
      await this.prisma.externalAchievementProofUpload.create({data});
    } else if(garageEntryId){
      await this.prisma.garageJournalPhotoUpload.create({data:{...data,entryId:garageEntryId,targetId}});
    } else {
      await this.prisma.mediaUpload.create({data: {...data, targetType, targetId}});
    }
    return {
      uploadToken: token,
      uploadUrl: this.presignedUrl('PUT', key, contentType.toLowerCase(), expiresIn),
      ...(targetType === PROOF_TYPE || isGaragePhotoTarget(targetId) || isManagedEditorialPhoto(targetId) ? {} : {objectUrl: this.objectUrl(key)}),
      expiresIn,
      maxBytes: MAX_IMAGE_BYTES,
      contentType: contentType.toLowerCase(),
    };
  }

  private async headObject(key: string) {
    const url = this.presignedUrl('HEAD', key, null, 60);
    let response: Response;
    try {
      response = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(7000) });
    } catch {
      throw new ServiceUnavailableException('Временная ошибка проверки файла в хранилище');
    }
    if (!response.ok) throw new BadRequestException('Файл не найден в S3 после загрузки');
    return {
      size: Number(response.headers.get('content-length') ?? '0'),
      contentType: (response.headers.get('content-type') ?? '').split(';')[0].toLowerCase(),
    };
  }

  private async isPublishedRulesDocument(targetId: string, db: Prisma.TransactionClient = this.prisma) {
    if(isManagedEditorialPhoto(targetId)){
      const row=await db.siteSettings.findUnique({where:{id:'default'},select:{news:true,navigation:true}});
      return newsPhotoIsPublic(row?.news,targetId,featureEnabled('wiki',featureControlsFromNavigation(row?.navigation)));
    }
    if(isGaragePhotoTarget(targetId)){
      if(!await siteFeatureEnabled(db,'communityFollows'))return false;
      const id=garagePhotoEntryId(targetId);
      if(!id)return false;
      const [entry,settings]=await Promise.all([
        db.garageJournalEntry.findFirst({where:{id,status:'PUBLISHED',publishedAt:{not:null}},select:{
          id:true,body:true,blocks:true,ownerParticipantId:true,submittedPublicationVersion:true,
          car:{select:{participantId:true,isActive:true,isPublic:true,participant:{select:{
            isPublic:true,publicationConsent:true,publicationConsentAt:true,publicationConsentVersion:true,
            publicationRestrictions:true,mergeAsSource:{select:{targetId:true}},
          }}}},
        }}),
        db.siteSettings.findUnique({where:{id:'default'},select:{legal:true}}),
      ]);
      const version=publicationVersion(settings?.legal);
      return Boolean(entry&&entry.ownerParticipantId===entry.car.participantId&&canPublishGarageJournal(entry.car,version)&&
        consentMatchesPublicationDocument(entry.submittedPublicationVersion,version)&&mayPublish(entry.car.participant,'carPhoto',version)&&
        readArticleBlocks(entry.blocks,entry.id,entry.body).some(block=>block.kind==='image'&&block.assetId===targetId));
    }

    if (targetId.startsWith('team-post-')) {
      if (!(await fullTeamManagement(db))) return false;
      const postId = teamPostIdFromAssetKey(targetId);
      if (!postId) return false;
      const post = await db.teamPost.findFirst({
        where: { id: postId, status: 'PUBLISHED' },
        select: { images: true },
      });
      return post ? teamPhotoKeys(post.images).includes(targetId) : false;
    }
    if (targetId.startsWith('legal-document-')) {
      const row = await db.siteSettings.findUnique({ where: { id: 'default' }, select: { legal: true } });
      const legal = row?.legal as Record<string, any> | null;
      const attached = legal?.documents && typeof legal.documents === 'object'
        ? Object.values(legal.documents).some((document: any) => document?.targetId === targetId)
        : false;
      return legal?.legalApproved === true && attached;
    }
    if (!targetId.startsWith('rules-draft-')) return true;
    const row = await db.siteSettings.findUnique({ where: { id: 'default' }, select: { registration: true } });
    const registration = row?.registration as Record<string, any> | null;
    const rules = registration?.rulesDocument;
    return rules?.published?.targetId === targetId ||
      Array.isArray(rules?.publishedVersions) && rules.publishedVersions.some((revision: any) => revision?.targetId === targetId);
  }

  async getSignedPublicMediaUrl(targetType: MediaTargetType, targetId: string) {
    // A presigned S3 URL cannot be revoked immediately if a team moderator
    // removes the publication. Public team photos must use the checked proxy.
    if (targetId.startsWith('team-post-') || isGaragePhotoTarget(targetId) || isMarketPhotoTarget(targetId) || isManagedEditorialPhoto(targetId)) throw new ForbiddenException('Для фото используется защищённая выдача');
    if (targetType !== MediaTargetType.SITE_ASSET) {
      throw new ForbiddenException('Публичная выдача разрешена только для файлов сайта');
    }
    if (!(await this.isPublishedRulesDocument(targetId))) throw new ForbiddenException('Регламент ещё не опубликован');
    const upload = await this.prisma.mediaUpload.findFirst({
      where: { targetType, targetId, completedAt: { not: null } },
      orderBy: [{ completedAt: 'desc' }, { createdAt: 'desc' }],
      select: { objectKey: true, contentType: true },
    });
    if (!upload) throw new BadRequestException('Файл не найден');
    const expiresIn = Math.min(Math.max(Number(process.env.S3_VIEW_EXPIRES_SECONDS ?? 300), 30), 900);
    return { success: true, url: this.presignedUrl('GET', upload.objectKey, null, expiresIn), expiresIn, contentType: upload.contentType };
  }

  /**
   * The public proxy must not hold a Node request indefinitely when local
   * RustFS stalls. One bounded retry is allowed for an idempotent S3 GET,
   * but not for missing objects or invalid/oversized data.
   *
   * Sign the S3 request afresh on every attempt; signed URLs and object keys
   * must never appear in logs or in a public exception.
   */
  private async readStoredMedia(key: string): Promise<Buffer> {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const response = await fetch(this.presignedUrl('GET', key, null, 60), {
          method: 'GET',
          signal: AbortSignal.timeout(7000),
        });
        if (!response.ok) {
          await response.body?.cancel();
          if (response.status === 404) throw new NotFoundException('Медиафайл не найден в хранилище');
          if (![429, 500, 502, 503, 504].includes(response.status)) {
            throw new ServiceUnavailableException('Хранилище вернуло ошибку чтения');
          }
          throw new Error('Transient storage HTTP failure');
        }
        const lengthHeader = response.headers.get('content-length');
        const length = lengthHeader === null ? 0 : Number(lengthHeader);
        if (!Number.isFinite(length) || length < 0 || length > MAX_IMAGE_BYTES) {
          await response.body?.cancel();
          throw new BadRequestException('Некорректный размер медиафайла');
        }
        if (!response.body) throw new Error('Storage response has no body');
        const reader = response.body.getReader();
        const chunks: Buffer[] = [];
        let total = 0;
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.byteLength;
            if (total > MAX_IMAGE_BYTES) throw new BadRequestException('Размер медиафайла превышает 10 MB');
            chunks.push(Buffer.from(value));
          }
        } catch (error) {
          await reader.cancel().catch(() => {});
          throw error;
        } finally {
          reader.releaseLock();
        }
        if (!total) throw new BadRequestException('Файл пустой');
        return Buffer.concat(chunks, total);
      } catch (error) {
        if (error instanceof BadRequestException || error instanceof NotFoundException ||
          (error instanceof ServiceUnavailableException && error.message === 'Хранилище вернуло ошибку чтения')) {
          throw error;
        }
        if (attempt === 2) {
          // Never log signed URLs, S3 keys or public target IDs.
          this.logger.error('RustFS media GET failed after two bounded reads');
          throw new ServiceUnavailableException('Временная ошибка чтения медиафайла');
        }
        this.logger.warn('Transient RustFS media GET failure; retrying once');
      }
    }
    throw new ServiceUnavailableException('Временная ошибка чтения медиафайла');
  }

  /** A probe does not need to allocate an image. Only fall back to the existing
   * bounded GET if the storage metadata cannot describe the decoded body. */
  private async readStoredMediaLength(key:string):Promise<number> {
    for(let attempt=1;attempt<=2;attempt++){
      try{
        const response=await fetch(this.presignedUrl('HEAD',key,null,60),{method:'HEAD',signal:AbortSignal.timeout(7000)});
        await response.body?.cancel();
        if(!response.ok){
          if(response.status===404)throw new NotFoundException('Медиафайл не найден в хранилище');
          if(![429,500,502,503,504].includes(response.status))throw new ServiceUnavailableException('Хранилище вернуло ошибку чтения');
          throw new Error('Transient storage HEAD failure');
        }
        const header=response.headers.get('content-length'),encoding=response.headers.get('content-encoding');
        if(header===null || encoding && encoding.toLowerCase()!=='identity')return (await this.readStoredMedia(key)).length;
        const length=Number(header);
        if(!/^\d+$/.test(header)||!Number.isSafeInteger(length)||length<=0||length>MAX_IMAGE_BYTES)throw new BadRequestException('Некорректный размер медиафайла');
        return length;
      }catch(error){
        if(error instanceof BadRequestException||error instanceof NotFoundException||error instanceof ServiceUnavailableException)throw error;
        if(attempt===2){
          this.logger.error('RustFS media HEAD failed after two bounded reads');
          throw new ServiceUnavailableException('Временная ошибка чтения медиафайла');
        }
        this.logger.warn('Transient RustFS media HEAD failure; retrying once');
      }
    }
    throw new ServiceUnavailableException('Временная ошибка чтения медиафайла');
  }

  async getPrivateMediaFile(userId: string, role: string, targetType: MediaTargetType, targetId: string, canManageSiteAssets = false) {
    if (!Object.values(MediaTargetType).includes(targetType)) throw new BadRequestException('Неизвестный тип медиа');
    if (targetType === PROOF_TYPE) {
      if (process.env.USD_VENUE_LAN_MODE === 'true') throw new ForbiddenException('Подтверждения доступны в центральной системе');
      const achievement = await this.prisma.externalAchievement.findFirst({
        where: {id: targetId, ...(role === 'ADMIN' ? {} : {userId})},
        select: {proofUpload: {select: {objectKey: true, contentType: true, completedAt: true}}},
      });
      const file = achievement?.proofUpload;
      if (!file?.completedAt) throw new NotFoundException('Подтверждение не найдено');
      return {body: await this.readStoredMedia(file.objectKey), contentType: file.contentType};
    }
    // Private site assets may include unpublished legal documents; require ADMIN.
    if (targetType === MediaTargetType.SITE_ASSET && role !== 'ADMIN' && !targetId.startsWith('team-post-') && !isGaragePhotoTarget(targetId))
      throw new ForbiddenException('Нет доступа к закрытым файлам сайта');
    // Read-only preview remains available during moderation. Upload/complete
    // always requires a DRAFT, so reviewed photos cannot be swapped.
    await this.ensureTargetAccess(userId, role, targetType, targetId, false, true, true);
    const upload=targetType===MediaTargetType.SITE_ASSET&&isGaragePhotoTarget(targetId)
      ?await this.prisma.garageJournalPhotoUpload.findFirst({
        where:{targetId,completedAt:{not:null},entryId:{not:null}},select:{objectKey:true,contentType:true},
      })
      :await this.prisma.mediaUpload.findFirst({
      where: { targetType, targetId, completedAt: { not: null } },
      orderBy: [{ completedAt: 'desc' }, { createdAt: 'desc' }],
      select: { objectKey: true, contentType: true },
    });
    if (!upload) throw new NotFoundException('Медиафайл не найден');
    const body = await this.readStoredMedia(upload.objectKey);
    return { body, contentType: upload.contentType };
  }

  async getPublicMediaFile(targetType: MediaTargetType, targetId: string) {
    return this.readAuthorizedPublicMedia(targetType,targetId,key=>this.readStoredMedia(key));
  }

  async getPublicMediaMetadata(targetType: MediaTargetType,targetId: string) {
    if(targetType!==MediaTargetType.PARTICIPANT_PHOTO&&targetType!==MediaTargetType.CAR_PHOTO)throw new ForbiddenException('Публичная проверка этого типа файлов запрещена');
    const {body:length,contentType}=await this.readAuthorizedPublicMedia(targetType,targetId,key=>this.readStoredMediaLength(key));
    return {length,contentType};
  }

  // GET and HEAD use the exact same visibility, selection and fresh authority
  // check. No transaction is held across either kind of storage request.
  private async readAuthorizedPublicMedia<T>(targetType: MediaTargetType,targetId:string,read:(key:string)=>Promise<T>) {
    if(targetType===MediaTargetType.SITE_ASSET&&isMarketPhotoTarget(targetId)){
      const id=marketPhotoProduct(targetId);
      if(!id)throw new NotFoundException('Фотография товара недоступна');
      // Stock preparation keeps the legacy public storefront paused. Only the
      // independently admitted real catalogue may expose one of its exact photos.
      if(realStockEnabled()){
        const upload=await readCommercialPublicMarketPhoto(this.prisma,targetId);
        if(!upload)throw new NotFoundException('Фотография товара недоступна');
        return {body:await read(upload.objectKey),contentType:upload.contentType};
      }
      if(!await marketPilotEnabled(this.prisma)||(await getMarketStorefront(this.prisma)).storefrontPaused)throw new NotFoundException('Фотография товара недоступна');
      const activeSku={isActive:true,currency:'RUB'} as const;
      const asset={targetId,targetType,completedAt:{not:null},contentType:{in:marketPhotoContentTypes}};
      const file={targetId:true,targetType:true,completedAt:true,objectKey:true,contentType:true} as const;
      const product=await this.prisma.marketProduct.findFirst({where:{id,isActive:true,variants:{some:activeSku},
        OR:[{coverUpload:asset},{colorMedia:{some:{photoUpload:asset}}}]},select:{
         coverUpload:{select:file},colorMedia:{where:{photoUpload:asset},select:{colorKey:true,photoUpload:{select:file}}},
         variants:{where:activeSku,select:{color:true,size:true}},
        }});
      const colors=new Set(product?.variants?.flatMap(({color,size})=>color&&size?[normalizedSkuOption(color)]:[]));
      const usable=(upload:NonNullable<typeof product>['coverUpload'])=>upload?.targetId===targetId&&upload.targetType===targetType&&upload.completedAt&&marketPhotoContentTypes.includes(upload.contentType);
      const upload=usable(product?.coverUpload??null)?product!.coverUpload:product?.colorMedia?.find(row=>colors.has(row.colorKey)&&usable(row.photoUpload))?.photoUpload;
      if(!upload)throw new NotFoundException('Фотография товара недоступна');
      return {body:await read(upload.objectKey),contentType:upload.contentType};
    }
    if (targetType !== MediaTargetType.SITE_ASSET && targetType !== MediaTargetType.PARTICIPANT_PHOTO && targetType !== MediaTargetType.CAR_PHOTO)
      throw new ForbiddenException('Публичная выдача этого типа файлов запрещена');
    const revocable = targetType === MediaTargetType.PARTICIPANT_PHOTO || targetType === MediaTargetType.CAR_PHOTO ||
      (targetType === MediaTargetType.SITE_ASSET && (targetId.startsWith('team-post-') || isGaragePhotoTarget(targetId) || isManagedEditorialPhoto(targetId)));
    if (!revocable) {
      await this.assertPublicMediaAuthority(this.prisma,targetType,targetId);
      const upload=targetType===MediaTargetType.SITE_ASSET&&isGaragePhotoTarget(targetId)
        ?await this.prisma.garageJournalPhotoUpload.findFirst({
          where:{targetId,completedAt:{not:null},entryId:{not:null}},select:{objectKey:true,contentType:true},
        })
        :await this.prisma.mediaUpload.findFirst({
        where: { targetType, targetId, completedAt: { not: null } },
        orderBy: [{ completedAt: 'desc' }, { createdAt: 'desc' }],
        select: { objectKey: true, contentType: true },
      });
      if (!upload) throw new BadRequestException('Файл не найден');
      const body = await read(upload.objectKey);
      return { body, contentType: upload.contentType };
  
    }
    const selected = await this.prisma.$transaction(async db => {
      await this.assertPublicMediaAuthority(db,targetType,targetId);
      return this.selectRevocablePublicUpload(db,targetType,targetId);
    }, {isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
    if (!selected) throw new BadRequestException('Файл не найден');
    // A failed read can itself disclose storage state. Hold its outcome until a
    // fresh authorization snapshot confirms that the same upload remains public.
    let outcome:{ok:true;body:T}|{ok:false;error:unknown};
    try { outcome={ok:true,body:await read(selected.objectKey)}; }
    catch(error) { outcome={ok:false,error}; }
    // Recheck both even on storage failure; no transaction spans storage I/O.
    await this.prisma.$transaction(async db => {
      await this.assertPublicMediaAuthority(db,targetType,targetId);
      const current = await this.selectRevocablePublicUpload(db,targetType,targetId);
      if (!current || current.id !== selected.id || current.objectKey !== selected.objectKey || current.contentType !== selected.contentType)
        throw new NotFoundException('Фотография не найдена');
    }, {isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
    if(!outcome.ok)throw outcome.error;
    return {body:outcome.body, contentType:selected.contentType};
  }

  private selectRevocablePublicUpload(db:Prisma.TransactionClient,targetType:typeof MediaTargetType.SITE_ASSET | typeof MediaTargetType.PARTICIPANT_PHOTO | typeof MediaTargetType.CAR_PHOTO,targetId:string) {
    const select={id:true,objectKey:true,contentType:true} as const;
    return targetType===MediaTargetType.SITE_ASSET && isGaragePhotoTarget(targetId)
      ? db.garageJournalPhotoUpload.findFirst({where:{targetId,completedAt:{not:null},entryId:{not:null}},select})
      : db.mediaUpload.findFirst({where:{targetType,targetId,completedAt:{not:null}},orderBy:[{completedAt:'desc'},{createdAt:'desc'}],select});
  }

  private async assertPublicMediaAuthority(db:Prisma.TransactionClient,targetType:MediaTargetType,targetId:string) {
    if (targetType === MediaTargetType.SITE_ASSET) {
      if (!(await this.isPublishedRulesDocument(targetId, db))) {
        if(isGaragePhotoTarget(targetId)||isManagedEditorialPhoto(targetId))throw new NotFoundException('Фотография не найдена');
        throw new ForbiddenException('Регламент ещё не опубликован');
      }
    } else if (targetType === MediaTargetType.PARTICIPANT_PHOTO) {
      const settings = await db.siteSettings.findUnique({
        where: { id: 'default' }, select: { legal: true },
      });
      const version = publicationVersion(settings?.legal);
      const participant = await db.participant.findFirst({
        where: { id: targetId, isPublic: true },
        select: { isPublic: true, publicationConsent: true, publicationConsentAt: true, publicationConsentVersion: true, publicationRestrictions: true },
      });
      if (!mayPublish(participant, 'profilePhoto', version) || !mayPublish(participant, 'identity', version)) {
        // Old merged IDs retain their image only while the canonical participant
        // explicitly authorizes this category on the current legal version.
        const alias = await db.participantMergeRedirect.findUnique({
          where: { sourceId: targetId },
          select: { target: { select: {
            isPublic: true, publicationConsent: true, publicationConsentAt: true, publicationConsentVersion: true, publicationRestrictions: true,
          } } },
        });
        if (!mayPublish(alias?.target, 'identity', version) || !mayPublish(alias?.target, 'profilePhoto', version)) {
          throw new ForbiddenException('Публичное фото участника недоступно');
        }
      }
    } else if (targetType === MediaTargetType.CAR_PHOTO) {
      const settings = await db.siteSettings.findUnique({
        where: { id: 'default' }, select: { legal: true },
      });
      const version = publicationVersion(settings?.legal);
      const car = await db.car.findFirst({
        where: { id: targetId, isActive: true, isPublic: true, participant: { isPublic: true } },
        select: { participant: { select: {
          isPublic: true, publicationConsent: true, publicationConsentAt: true, publicationConsentVersion: true, publicationRestrictions: true,
        } } },
      });
      if (!car || !mayPublish(car.participant, 'identity', version) ||
          !mayPublish(car.participant, 'car', version) || !mayPublish(car.participant, 'carPhoto', version)) {
        throw new ForbiddenException('Публичное фото автомобиля недоступно');
      }
    } else {
      throw new ForbiddenException('Публичная выдача этого типа файлов запрещена');
    }
  }

  async getSignedViewUrl(userId: string, role: string, targetType: MediaTargetType, targetId: string, canManageSiteAssets = false) {
    if (targetType === PROOF_TYPE) throw new ForbiddenException('Подтверждение доступно только через защищённую выдачу');
    // Even draft previews stay behind authenticated /media/private-file.
    if (targetId.startsWith('team-post-') || isGaragePhotoTarget(targetId) || isMarketPhotoTarget(targetId) || isManagedEditorialPhoto(targetId)) throw new ForbiddenException('Фото черновиков доступны только через защищённую выдачу');
    // A delegated media viewer must not bypass the ADMIN-only private document route.
    if (targetType === MediaTargetType.SITE_ASSET && isVersionedDocumentTarget(targetId) && role !== 'ADMIN')
      throw new ForbiddenException('Нет доступа к закрытым файлам сайта');
    await this.ensureTargetAccess(userId, role, targetType, targetId, canManageSiteAssets, false, true);

    const upload = await this.prisma.mediaUpload.findFirst({
      where: {
        targetType,
        targetId,
        completedAt: { not: null },
      },
      orderBy: [{ completedAt: 'desc' }, { createdAt: 'desc' }],
      select: { objectKey: true, contentType: true },
    });

    if (!upload) {
      throw new BadRequestException('Фотография не найдена');
    }

    const expiresIn = Math.min(
      Math.max(Number(process.env.S3_VIEW_EXPIRES_SECONDS ?? 300), 30),
      900,
    );

    return {
      success: true,
      url: this.presignedUrl('GET', upload.objectKey, null, expiresIn),
      expiresIn,
      contentType: upload.contentType,
    };
  }

  private async readStagedUpload(key: string): Promise<Buffer> {
    const response = await fetch(this.presignedUrl('GET', key, null, 60), {
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new BadRequestException('Не удалось прочитать загруженный файл');
    const length = Number(response.headers.get('content-length') ?? '0');
    if (!Number.isFinite(length) || length > MAX_IMAGE_BYTES) {
      throw new BadRequestException('Файл больше допустимых 10 МБ');
    }
    // The staging object can be replaced between HEAD and GET. Never use
    // unbounded arrayBuffer() on an untrusted S3 response: cap while streaming.
    const reader = response.body?.getReader();
    if (!reader) throw new BadRequestException('Пустой поток загруженного файла');
    const chunks: Buffer[] = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_IMAGE_BYTES) throw new BadRequestException('Файл больше допустимых 10 МБ');
        chunks.push(Buffer.from(value));
      }
    } finally {
      await reader.cancel().catch(() => undefined);
    }
    if (!total) throw new BadRequestException('Пустой загруженный файл');
    return Buffer.concat(chunks, total);
  }

  private validateImageSignature(bytes: Buffer, contentType: string) {
    validateImageBytes(bytes, contentType);
  }

  private validateDocxSignature(bytes: Buffer) {
    validateDocxBytes(bytes);
  }

  private async getReferencedSiteAssetIds(): Promise<Set<string>> {
    const settings = await this.prisma.siteSettings.findUnique({ where: { id: 'default' } });
    const referenced = new Set<string>();
    const scan = (value: unknown, key = '') => {
      if (typeof value === 'string') {
        if ((key === 'targetId'||key==='assetId'&&isEditorialPhoto(value)) && value.trim()) referenced.add(value.trim());
        const marker = '/media/public-file/SITE_ASSET/';
        const index = value.indexOf(marker);
        if (index >= 0) {
          const raw = value.slice(index + marker.length).split(/[?#/]/, 1)[0];
          if (raw) {
            try { referenced.add(decodeURIComponent(raw)); } catch { referenced.add(raw); }
          }
        }
        return;
      }
      if (Array.isArray(value)) {
        for (const item of value) scan(item);
        return;
      }
      if (value && typeof value === 'object') {
        for (const [childKey, childValue] of Object.entries(value as Record<string, unknown>)) scan(childValue, childKey);
      }
    };
    scan(settings);
    // Protect even unpublished team galleries from admin media-library deletion
    // until an editor deliberately detaches each image from its post.
    const posts = await this.prisma.teamPost.findMany({ select: { images: true } });
    for (const post of posts) for (const key of teamPhotoKeys(post.images)) referenced.add(key);
    return referenced;
  }

  // Rollback API: this client can run before or after Market's additive
  // color-media migration. Never cache absence across a live upgrade.
  // Referenced *versions* count: a library action affects the entire target.
  private async marketColorReferences(db: Pick<PrismaService, '$queryRaw'>, targetId: string | null = null) {
    const [relation] = await db.$queryRaw<{present: boolean}[]>
      `SELECT to_regclass('"MarketProductColorMedia"') IS NOT NULL AS present`;
    if (relation?.present === false) return [];
    if (relation?.present !== true) throw new ServiceUnavailableException('Не удалось проверить фотографии магазина.');
    return db.$queryRaw<{targetId: string}[]>`
      SELECT DISTINCT u."targetId"
      FROM "MarketProductColorMedia" c
      JOIN "MediaUpload" u ON u.id = c."photoUploadId"
      WHERE u."targetType" = 'SITE_ASSET'
        AND (${targetId}::text IS NULL OR u."targetId" = ${targetId}::text)
    `;
  }

  async listMediaLibrary(role: string, canManageSiteAssets = false) {
    if (role !== 'ADMIN' && !canManageSiteAssets) throw new ForbiddenException('Нет разрешения на просмотр медиатеки');
    const uploads = await this.prisma.mediaUpload.findMany({
      where: { completedAt: { not: null } },
      orderBy: [{ completedAt: 'desc' }, { createdAt: 'desc' }],
      select: { id: true, targetType: true, targetId: true, contentType: true, completedAt: true, createdAt: true, objectKey: true },
    });
    const seen = new Set<string>();
    const latest = uploads.filter((upload) => {
      const key = upload.targetType + ':' + upload.targetId;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const referenced = await this.getReferencedSiteAssetIds();
    if(latest.some(upload=>upload.targetType===MediaTargetType.SITE_ASSET&&isMarketPhotoTarget(upload.targetId))){
      const covers=await this.prisma.marketProduct.findMany({where:{coverUploadId:{not:null}},select:{coverUpload:{select:{targetId:true}}}});
      for(const row of covers)if(row.coverUpload)referenced.add(row.coverUpload.targetId);
      for (const row of await this.marketColorReferences(this.prisma)) referenced.add(row.targetId);
    }
    const archivedParticipantIds=latest.filter(item=>item.targetType===MediaTargetType.PARTICIPANT_PHOTO).map(item=>item.targetId);
    const archived=archivedParticipantIds.length
      ?await this.prisma.participantMergeRedirect.findMany({
        where:{sourceId:{in:archivedParticipantIds}},select:{sourceId:true},
      }):[];
    const archivedIds=new Set(archived.map(row=>row.sourceId));
    return {
      success: true,
      items: latest.map((upload) => ({
        id: upload.id,
        targetType: upload.targetType,
        targetId: upload.targetId,
        contentType: upload.contentType,
        completedAt: upload.completedAt,
        createdAt: upload.createdAt,
        isReferenced: upload.targetType === MediaTargetType.SITE_ASSET
          ? referenced.has(upload.targetId)
          : true,
        canDelete: !archivedIds.has(upload.targetId)&&
          (upload.targetType !== MediaTargetType.SITE_ASSET || !referenced.has(upload.targetId)),
      })),
    };
  }

  async deleteMediaAsset(userId: string, role: string, targetType: MediaTargetType, targetId: string, canManageSiteAssets = false) {
    this.assertWritableMediaMode();
    if (role !== 'ADMIN' && !canManageSiteAssets) throw new ForbiddenException('Нет разрешения на удаление медиа');
    if (!Object.values(MediaTargetType).includes(targetType)) throw new BadRequestException('Неизвестный тип медиа');
    if (targetType === PROOF_TYPE) throw new ForbiddenException('Документ управляется из заявки');
    const normalizedTargetId = targetId.trim();
    if (!normalizedTargetId || normalizedTargetId.length > 200) throw new BadRequestException('Некорректный идентификатор медиа');
    const uploads = await this.prisma.mediaUpload.findMany({
      where: { targetType, targetId: normalizedTargetId, completedAt: { not: null } },
      orderBy: [{ completedAt: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, objectKey: true, contentType: true },
    });
    if (!uploads.length) throw new NotFoundException('Медиафайл не найден');

    if (targetType === MediaTargetType.SITE_ASSET) {
      const referenced = await this.getReferencedSiteAssetIds();
      if (referenced.has(normalizedTargetId)) {
        throw new ConflictException('Файл используется на сайте. Сначала замените его или уберите ссылку в соответствующем разделе.');
      }
    }

    // Remove database references first. If object-store cleanup later fails,
    // the asset is already detached from the public site/profile and can be retried safely.
    await this.prisma.$transaction(async (tx) => {
      if (targetType === MediaTargetType.PARTICIPANT_PHOTO) {
        // Lock the alias with the same lock family used by the merge.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'participant-claim:'+normalizedTargetId}))`;
        const alias=await tx.participantMergeRedirect.findUnique({
          where:{sourceId:normalizedTargetId},select:{sourceId:true},
        });
        if(alias)throw new ConflictException('Историческое фото используется объединённым профилем; удаление запрещено.');
        await tx.participant.updateMany({ where: { id: normalizedTargetId }, data: { photoUrl: null } });
      } else if (targetType === MediaTargetType.CAR_PHOTO) {
        await tx.car.updateMany({ where: { id: normalizedTargetId }, data: { photoUrl: null } });
      }
      if(targetType===MediaTargetType.SITE_ASSET&&isMarketPhotoTarget(normalizedTargetId)){
        if(role!=='ADMIN')throw new ForbiddenException('Фото магазина управляет администратор');
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'market-cover:'+normalizedTargetId}))`;
        const linked=await tx.marketProduct.findFirst({where:{coverUpload:{targetId:normalizedTargetId}},select:{id:true}});
        if(linked)throw new ConflictException('Сначала уберите обложку из карточки товара.');
        if ((await this.marketColorReferences(tx, normalizedTargetId)).length) {
          throw new ConflictException('Файл используется в настройках цвета товара.');
        }
      }
      if(targetType===MediaTargetType.SITE_ASSET&&isManagedEditorialPhoto(normalizedTargetId)){
        if(role!=='ADMIN')throw new ForbiddenException('Фотографии статей доступны только редакции');
        await lockSiteSettings(tx);
        const row=await tx.siteSettings.findUnique({where:{id:'default'},select:{news:true}});
        if(JSON.stringify(row?.news??[]).includes(normalizedTargetId))
          throw new ConflictException('Фотография используется в статье.');
      }
      await tx.mediaUpload.deleteMany({ where: { targetType, targetId: normalizedTargetId, completedAt: { not: null } } });
    });

    let storageCleanupPending = false;
    for (const upload of uploads) {
      try {
        const response = await fetch(this.presignedUrl('DELETE', upload.objectKey, null, 60), { method: 'DELETE' });
        if (!response.ok && response.status !== 404) storageCleanupPending = true;
      } catch {
        storageCleanupPending = true;
      }
    }
    try {
      await this.prisma.auditLog.create({
        data: {
          userId,
          action: 'MEDIA_ASSET_DELETED',
          entity: 'MediaUpload',
          entityId: normalizedTargetId,
          metadata: { targetType, versionsDeleted: uploads.length, storageCleanupPending, objectKeys: storageCleanupPending ? uploads.map((upload) => upload.objectKey) : [] },
        },
      });
    } catch {
      // Media deletion should remain successful if audit storage is temporarily unavailable.
    }
    return { success: true, targetType, targetId: normalizedTargetId, deletedVersions: uploads.length, storageCleanupPending };
  }

  // These objects are never registered in MediaUpload or served by its routes.
  async writeStudioPhoto(objectKey:string,bytes:Buffer,contentType:string){
    this.assertWritableMediaMode();
    if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>5*1024*1024||!ALLOWED_IMAGE_TYPES.has(contentType))
      throw new BadRequestException('Выберите JPEG, PNG или WebP размером до 5 МБ.');
    const normalized=normalizeStudioImage(bytes,contentType);
    let response:Response;
    try{
      response=await fetch(this.presignedUrl('PUT',objectKey,contentType,120),{
        method:'PUT',headers:{'Content-Type':contentType},body:normalized as unknown as BodyInit,signal:AbortSignal.timeout(10000),
      });
    }catch{throw new ServiceUnavailableException('Не удалось сохранить фотографию. Попробуйте ещё раз.');}
    await response.body?.cancel().catch(()=>undefined);
    if(!response.ok)throw new ServiceUnavailableException('Не удалось сохранить фотографию. Попробуйте ещё раз.');
    return objectKey;
  }

  readStudioPhoto(objectKey:string){return this.readStoredMedia(objectKey);}

  async getSiteAssetBuffer(targetId: string) {
    const upload = await this.prisma.mediaUpload.findFirst({
      where: { targetType: MediaTargetType.SITE_ASSET, targetId, contentType: DOCX_TYPE, completedAt: { not: null } },
      orderBy: [{ completedAt: 'desc' }, { createdAt: 'desc' }],
      select: { objectKey: true },
    });
    if (!upload) throw new BadRequestException('Загруженный документ не найден');
    // Reuse bounded, timeout-protected storage reads. An untrusted S3 reply
    // must never be buffered without a size limit before DOCX conversion.
    const bytes = await this.readStoredMedia(upload.objectKey);
    this.validateDocxSignature(bytes);
    return bytes;
  }

  async uploadThroughApi(userId: string, role: string, uploadToken: string, body: Buffer, contentType: string, canManageSiteAssets = false) {
    this.assertWritableMediaMode();
    if (!Buffer.isBuffer(body) || body.length <= 0 || body.length > MAX_IMAGE_BYTES) {
      throw new BadRequestException('Размер файла должен быть от 1 байта до 10 MB');
    }
    const upload = await this.findUpload(uploadToken);
    if (!upload || (upload.userId !== userId && role !== 'ADMIN') || upload.completedAt || upload.expiresAt < new Date()) {
      throw new BadRequestException('Недействительная загрузка');
    }
    await this.ensureTargetAccess(userId, role, upload.targetType, upload.targetId, canManageSiteAssets);
    await this.assertImmutableTargetAvailable(upload.targetType, upload.targetId);
    if (upload.contentType !== contentType.toLowerCase()) {
      throw new BadRequestException('Тип загруженного файла не совпадает с заявленным');
    }
    const url = this.presignedUrl('PUT', upload.objectKey, upload.contentType, 120);
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'PUT',
        headers: { 'Content-Type': upload.contentType },
        body: body as unknown as BodyInit,
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new ServiceUnavailableException('Хранилище временно не приняло файл');
    }
    if (!response.ok) {
      // Never return storage XML, internal bucket/endpoint names or signed URL
      // fragments to an upload client. The status is sufficient for a
      // sanitized operator diagnostic without logging credentials.
      await response.body?.cancel().catch(() => undefined);
      this.logger.warn('Media S3 upload rejected (HTTP ' + response.status + ')');
      throw new ServiceUnavailableException('Хранилище временно не приняло файл');
    }
    return this.complete(userId, role, uploadToken, canManageSiteAssets);
  }

  async complete(userId: string, role: string, uploadToken: string, canManageSiteAssets = false) {
    this.assertWritableMediaMode();
    const upload = await this.findUpload(uploadToken);
    if (!upload || upload.userId !== userId && role !== 'ADMIN' || upload.completedAt || upload.expiresAt < new Date()) throw new BadRequestException('Недействительная загрузка');
    await this.ensureTargetAccess(userId, role, upload.targetType, upload.targetId, canManageSiteAssets);
    await this.assertImmutableTargetAvailable(upload.targetType, upload.targetId);
    // Fail before publishing to S3; retain the transactional, lock-protected
    // recheck below for a merge that races with upload verification.
    if (upload.targetType === MediaTargetType.PARTICIPANT_PHOTO) {
      const alias = await this.prisma.participantMergeRedirect.findUnique({
        where: { sourceId: upload.targetId }, select: { sourceId: true },
      });
      if (alias) throw new ConflictException('Нельзя изменить фото объединённого исторического профиля.');
    }
    const object = await this.headObject(upload.objectKey);
    if (!Number.isFinite(object.size) || object.size <= 0 || object.size > MAX_IMAGE_BYTES) {
      throw new BadRequestException('Размер файла должен быть от 1 байта до 10 MB');
    }
    if (object.contentType !== upload.contentType) {
      throw new BadRequestException('Тип загруженного файла не совпадает с заявленным');
    }
    const verifiedBytes = await this.readStagedUpload(upload.objectKey);
    if (ALLOWED_IMAGE_TYPES.has(upload.contentType)) {
      this.validateImageSignature(verifiedBytes, upload.contentType);
    } else if (upload.targetType === PROOF_TYPE && upload.contentType === PDF_TYPE) {
      validatePdfBytes(verifiedBytes);
    } else if (upload.contentType === DOCX_TYPE && upload.targetType === MediaTargetType.SITE_ASSET) {
      this.validateDocxSignature(verifiedBytes);
    } else {
      throw new BadRequestException('Недопустимый тип файла для этой загрузки');
    }

    // An already issued presigned staging PUT must NEVER be able to overwrite
    // published content, even if its 10-minute URL is replayed after complete.
    // We publish validated bytes to a fresh, never presigned-for-clients key.
    const finalKey = upload.objectKey + '-published-' + crypto.randomUUID();
    const published = await fetch(this.presignedUrl('PUT', finalKey, upload.contentType, 60), {
      method: 'PUT', headers: { 'Content-Type': upload.contentType },
      body: verifiedBytes as unknown as BodyInit, signal: AbortSignal.timeout(15000),
    });
    if (!published.ok) throw new ServiceUnavailableException('Не удалось сохранить проверенную копию файла');
    const url = this.objectUrl(finalKey);
    try {
      await this.prisma.$transaction(async (tx) => {
      if(upload.targetType===MediaTargetType.PARTICIPANT_PHOTO){
        // A staging PUT can complete after merging unless it locks and rechecks.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'participant-claim:'+upload.targetId}))`;
        const alias=await tx.participantMergeRedirect.findUnique({
          where:{sourceId:upload.targetId},select:{sourceId:true},
        });
        if(alias)throw new ConflictException('Нельзя изменить фото объединённого исторического профиля.');
      }
      if(upload.targetType===MediaTargetType.SITE_ASSET&&upload.targetId.startsWith('team-post-')){
        // A gallery review stores target IDs, not upload-row IDs. A second
        // completion for that ID could replace the approved image otherwise.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'team-photo:'+upload.targetId}))`;
        if(await tx.mediaUpload.findFirst({where:{targetType:upload.targetType,targetId:upload.targetId,completedAt:{not:null}},select:{id:true}}))
          throw new ConflictException('Эта фотография уже загружена. Добавьте новую.');
      }
      if(upload.targetType===MediaTargetType.SITE_ASSET&&isVersionedDocumentTarget(upload.targetId)){
        await lockSiteSettings(tx);
        if(await tx.mediaUpload.findFirst({where:{targetType:upload.targetType,targetId:upload.targetId,completedAt:{not:null}},select:{id:true}}))
          throw new ConflictException('Документ этой версии уже загружен. Создайте новую версию.');
      }
      if(upload.targetType===MediaTargetType.SITE_ASSET&&isManagedEditorialPhoto(upload.targetId)){
        await lockSiteSettings(tx);
        if(await tx.mediaUpload.findFirst({where:{targetType:upload.targetType,targetId:upload.targetId,completedAt:{not:null}},select:{id:true}}))
          throw new ConflictException('Эта фотография уже загружена. Добавьте новую.');
      }
      // CAS: two /media/complete calls can both read the original staging
      // token before either transaction commits. Exactly one may publish;
      // a losing transaction must not overwrite the winning final objectKey
      // or change the vehicle's photo URL.
      const claimWhere = {id: upload.id, completedAt: null, objectKey: upload.objectKey};
      const claimData = {objectKey: finalKey, completedAt: new Date()};
      if (upload.targetType === PROOF_TYPE) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'external-achievements:'+upload.userId}))`;
      }
      const claimed = upload.targetType === PROOF_TYPE
        ? await tx.externalAchievementProofUpload.updateMany({
            where: {...claimWhere, userId: upload.userId, expiresAt: {gt: new Date()}}, data: claimData,
          })
        : isGaragePhotoTarget(upload.targetId)
          ? await tx.garageJournalPhotoUpload.updateMany({where:{...claimWhere,userId:upload.userId,entryId:{not:null}},data:claimData})
          : await tx.mediaUpload.updateMany({where: claimWhere, data: claimData});
      if (claimed.count !== 1) {
        throw new ConflictException('Загрузка уже завершена другим запросом');
      }
      if (upload.targetType === MediaTargetType.PARTICIPANT_PHOTO) {
        await tx.participant.update({ where: { id: upload.targetId }, data: { photoUrl: url } });
      } else if (upload.targetType === MediaTargetType.CAR_PHOTO) {
        await tx.car.update({ where: { id: upload.targetId }, data: { photoUrl: url } });
      }
      });
    } catch (error) {
      // Database rollback: remove the unpublished final object best effort.
      await this.deleteStoredObjects([finalKey]);
      throw error;
    }
    // Best-effort staging cleanup. Failure cannot re-open the published key.
    await this.deleteStoredObjects([upload.objectKey]);
    if (upload.targetType === PROOF_TYPE) return {success: true, proofUploadId: upload.id};
    if(isGaragePhotoTarget(upload.targetId)||isManagedEditorialPhoto(upload.targetId))return {success:true,targetType:upload.targetType,targetId:upload.targetId};
    return { success: true, photoUrl: url, targetType: upload.targetType, targetId: upload.targetId };
  }
}
