import {BadRequestException,NotFoundException} from '@nestjs/common';
import {createHash} from 'node:crypto';
import {Prisma} from '../generated/prisma/client';
import {normalizeRichArticle} from '../garage-journal/journal-rich-document';
import {articleBlockText,unsafeArticleText} from '../garage-journal/journal-content';
import {featureEnabled,featureControlsFromNavigation} from '../site-settings/feature-controls';
import {PUBLICATION_BLANK_PATTERN,publicationVersion} from '../participants/publication-consent';

export const FORUM_PAGE_SIZE=20;
export const FORUM_ID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
export const FORUM_SLUG=/^[a-z0-9][a-z0-9-]{0,63}$/;
export function forumId(value:unknown){
 if(typeof value!=='string'||!FORUM_ID.test(value))throw new NotFoundException('Тема или сообщение недоступны');
 return value.toLowerCase();
}
export function forumSlug(value:unknown){
 if(typeof value!=='string'||!FORUM_SLUG.test(value))throw new BadRequestException('Некорректная категория');
 return value;
}
export function forumText(value:unknown,max:number,min=1){
 if(typeof value!=='string')throw new BadRequestException('Введите текст');
 const text=value.normalize('NFC').trim();
 if(text.length<min||text.length>max||unsafeArticleText.test(text)||/[\u202a-\u202e\u2066-\u2069]/u.test(text))throw new BadRequestException('Проверьте длину и содержимое текста');
 return text;
}
export function forumTags(value:unknown):string[]{
 if(value===undefined)return [];
 if(!Array.isArray(value)||value.length>6)throw new BadRequestException('Можно указать до шести тегов');
 const out=value.map(v=>forumText(v,24).toLocaleLowerCase('ru-RU').replace(/^#/,'').trim());
 if(out.some(t=>!/^\p{L}[\p{L}\p{N}_-]*$|^\p{N}[\p{L}\p{N}_-]*$/u.test(t))||new Set(out).size!==out.length)
  throw new BadRequestException('Теги должны отличаться и содержать только буквы, цифры, дефис или подчёркивание');
 return out;
}
/** Reuse the canonical article editor's exact validator. Forum does not own
 * the existing garage/studio media registry: refuse image blocks and all
 * attachment IDs rather than publishing another user's media. */
export function forumDocument(raw:unknown){
 if(!Array.isArray(raw)||!raw.length||raw.length>40||raw.some(row=>!row||typeof row!=='object'||Array.isArray(row)||(row as {kind?:unknown}).kind==='image'))
  throw new BadRequestException('Введите текст обсуждения; фотографии в этом редакторе не принимаются');
 const normalized=normalizeRichArticle(raw,undefined,()=>false);
 const plain=normalized.legacyBlocks.map(articleBlockText).join('\n').trim();
 if(!plain||plain.length>12000||/[\u202a-\u202e\u2066-\u2069]/u.test(plain))throw new BadRequestException('Проверьте текст обсуждения');
 return {document:normalized.blocks as unknown as Prisma.InputJsonValue,plainText:plain};
}
export function forumDigest(value:unknown){return createHash('sha256').update(JSON.stringify(value)).digest('hex')}
export function forumPage(value?:string){
 if(value!==undefined&&(typeof value!=='string'||!/^(?:0|[1-9]\d?)$/.test(value)))throw new BadRequestException('Некорректная страница');
 return Number(value??0);
}
export function forumFilters(input:{page?:string;category?:string;tag?:string;q?:string;sort?:string;filter?:string}){
 if(Object.values(input).some(value=>value!==undefined&&typeof value!=='string'))throw new BadRequestException('Некорректный фильтр форума');
 const page=forumPage(input.page);
 const sort=input.sort??'recent',filter=input.filter??'all';
 if(!['recent','new','answers'].includes(sort)||!['all','unanswered','solved'].includes(filter))throw new BadRequestException('Некорректный фильтр форума');
 const category=input.category?forumSlug(input.category):null,tag=input.tag?forumTags([input.tag])[0]:null;
 const q=input.q?.trim()?forumText(input.q,100).normalize('NFKC').toLocaleLowerCase('ru-RU').replaceAll('ё','е'):null;
 return {page,sort,filter,category,tag,q};
}
export function forumScope(settings:{navigation:unknown;legal:unknown}|null,requirePublished=true){
 if(requirePublished&&!featureEnabled('wiki',featureControlsFromNavigation(settings?.navigation)))throw new NotFoundException('Форум недоступен');
 const version=publicationVersion(settings?.legal);
 const documentId=version?.match(/^publication-v[^@]+@(legal-document-photoProfileConsent-[A-Za-z0-9-]+)$/)?.[1]??null;
 return {version,documentId,enabled:featureEnabled('wiki',featureControlsFromNavigation(settings?.navigation))};
}
export type ForumScope=ReturnType<typeof forumScope>;
/** Public boundary is part of every SQL filter, including count/activity/search,
 * not a post-processing name redaction. Use exact JS trim whitespace.
 * IDs are trusted SQL column fragments from this module's service only. */
export function publicForumAuthor(userId:Prisma.Sql,participantId:Prisma.Sql,scope:ForumScope){
 if(!scope.documentId)return Prisma.sql`FALSE`;
 return Prisma.sql`EXISTS (
   SELECT 1 FROM "User" fu JOIN "Participant" fp ON fp.id=fu."participantId"
   WHERE fu.id=${userId} AND fp.id=${participantId} AND fu."isActive"=true
   AND fp."isPublic"=true AND fp."publicationConsentAt" IS NOT NULL
   AND COALESCE(fp."publicationRestrictions",'') ~ ${PUBLICATION_BLANK_PATTERN}
   AND NOT (fp."firstName" ~ ${PUBLICATION_BLANK_PATTERN})
   AND fp."publicationConsent"->'identity'='true'::jsonb
   AND fp."publicationConsentVersion" ~ '^publication-v[^@]+@(legal-document-photoProfileConsent-[A-Za-z0-9-]+)$'
   AND split_part(fp."publicationConsentVersion",'@',2)=${scope.documentId}
   AND NOT EXISTS (SELECT 1 FROM "ParticipantMergeRedirect" fm WHERE fm."sourceId"=fp.id)
 )`;
}
