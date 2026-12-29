import {isManagedEditorialPhoto} from '../site-settings/news-article';
import {isMarketPhotoTarget} from '../market/market-photo-policy';
import { Body, Controller, Delete, Get, Headers, Param, Post, Put, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { MediaService } from './media.service';
import { Public } from '../auth/public.decorator';
import { Roles } from '../auth/roles.decorator';
import { PrepareUploadDto, CompleteUploadDto } from './dto/prepare-upload.dto';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import { MediaTargetType } from './media-target-type';

// The role ID alone is not an upload grant: self-service complete/upload routes
// are accessible to anyone so owners can finish their own media uploads.
function canCreateSiteMedia(request: AuthenticatedRequest): boolean {
  const permissions = request.user.customRole?.permissions;
  if (!request.user.customRoleId || !permissions || typeof permissions !== 'object') return false;
  const media = (permissions as Record<string, unknown>).media;
  if (Array.isArray(media)) return media.includes('create') || media.includes('*');
  if (media && typeof media === 'object') {
    const value = (media as Record<string, unknown>).create;
    return value === true || value === '*';
  }
  return false;
}

@Controller('media')
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  @Post('prepare')
  prepare(@Req() request: AuthenticatedRequest, @Body() body: PrepareUploadDto) {
    return this.mediaService.prepare(
      request.user.sub,
      request.user.role,
      body.targetType,
      body.targetId,
      body.contentType,
      canCreateSiteMedia(request),
    );
  }

  @Get('view/:targetType/:targetId')
  view(
    @Req() request: AuthenticatedRequest,
    @Param('targetType') targetType: MediaTargetType,
    @Param('targetId') targetId: string,
  ) {
    return this.mediaService.getSignedViewUrl(
      request.user.sub,
      request.user.role,
      targetType,
      targetId,
      Boolean(request.user.customRoleId),
    );
  }

  @Public()
  @Get('public/:targetType/:targetId')
  publicView(@Param('targetType') targetType: MediaTargetType, @Param('targetId') targetId: string) {
    return this.mediaService.getSignedPublicMediaUrl(targetType, targetId);
  }

  @Get('private-file/:targetType/:targetId')
  async privateFile(
    @Req() request: AuthenticatedRequest,
    @Param('targetType') targetType: MediaTargetType,
    @Param('targetId') targetId: string,
    @Res() response: Response,
  ) {
    const media = await this.mediaService.getPrivateMediaFile(
      request.user.sub,
      request.user.role,
      targetType,
      targetId,
      Boolean(request.user.customRoleId),
    );
    response.setHeader('Content-Type', media.contentType);
    if (targetType === MediaTargetType.EXTERNAL_ACHIEVEMENT_PROOF) {
      const ext = media.contentType === 'application/pdf' ? 'pdf' : media.contentType === 'image/jpeg' ? 'jpg'
        : media.contentType === 'image/png' ? 'png' : 'webp';
      response.setHeader('Content-Disposition', 'attachment; filename="usd-proof.' + ext + '"');
      response.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; frame-ancestors 'none'");
    }
    response.setHeader('Content-Length', String(media.body.length));
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.send(media.body);
  }

  @Public()
  @Get('public-file/:targetType/:targetId')
  async publicFile(
    @Param('targetType') targetType: MediaTargetType,
    @Param('targetId') targetId: string,
    @Res() response: Response,
  ) {
    // Do not cache a draft's 404 either: it may be published immediately after.
    if(targetType !== MediaTargetType.SITE_ASSET || targetId.startsWith('team-post-') || targetId.startsWith('garage-journal-') || isManagedEditorialPhoto(targetId) || isMarketPhotoTarget(targetId)) response.setHeader('Cache-Control','no-store');
    const media = await this.mediaService.getPublicMediaFile(targetType, targetId);
    response.setHeader('Content-Type', media.contentType);
    if (media.contentType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
      const safeName = targetId.startsWith('legal-document-privacyPolicy-') ? 'usd-privacy-policy.docx'
        : targetId.startsWith('legal-document-personalDataConsent-') ? 'usd-personal-data-consent.docx'
        : targetId.startsWith('legal-document-termsOfUse-') ? 'usd-terms-of-use.docx'
        : targetId.startsWith('legal-document-cookiePolicy-') ? 'usd-cookie-policy.docx'
        : targetId.startsWith('legal-document-newsletterConsent-') ? 'usd-newsletter-consent.docx'
        : targetId.startsWith('legal-document-photoProfileConsent-') ? 'usd-photo-profile-consent.docx'
        : targetId.startsWith('legal-document-officialProtocolConsent-') ? 'usd-official-protocol-consent.docx'
        : 'reglament-usd.docx';
      response.setHeader('Content-Disposition', 'attachment; filename="' + safeName + '"');
    }
    response.setHeader('Content-Length', String(media.body.length));
    // Revoking a team publication must not leave an unapproved photo in
    // browser or intermediary caches for another five minutes.
    // Car and participant photos are replaceable at any time. Never serve a
    // five-minute-stale image under the same stable public URL.
    response.setHeader('Cache-Control', targetType !== MediaTargetType.SITE_ASSET || (targetId.startsWith('team-post-')||targetId.startsWith('garage-journal-')||targetId.startsWith('market-product-')||isManagedEditorialPhoto(targetId))
      ? 'no-store' : 'public, max-age=300, s-maxage=300');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.send(media.body);
  }

  @Roles('ADMIN')
  @Get('library')
  listMediaLibrary(@Req() request: AuthenticatedRequest) {
    return this.mediaService.listMediaLibrary(request.user.role, Boolean(request.user.customRoleId));
  }

  @Roles('ADMIN')
  @Delete('library/:targetType/:targetId')
  deleteMediaAsset(
    @Req() request: AuthenticatedRequest,
    @Param('targetType') targetType: MediaTargetType,
    @Param('targetId') targetId: string,
  ) {
    return this.mediaService.deleteMediaAsset(request.user.sub, request.user.role, targetType, targetId, Boolean(request.user.customRoleId));
  }

  @Put('upload')
  uploadThroughApi(
    @Req() request: AuthenticatedRequest,
    @Headers('x-upload-token') uploadToken: string,
  ) {
    const contentType = String(request.headers['content-type'] ?? '').split(';')[0].toLowerCase();
    const body = request.body as Buffer;
    return this.mediaService.uploadThroughApi(
      request.user.sub,
      request.user.role,
      uploadToken,
      body,
      contentType,
      canCreateSiteMedia(request),
    );
  }

  @Post('complete')
  complete(@Req() request: AuthenticatedRequest, @Body() body: CompleteUploadDto) {
    return this.mediaService.complete(request.user.sub, request.user.role, body.uploadToken, canCreateSiteMedia(request));
  }
}
