import { createHash } from 'node:crypto';
import {findRussianSeasonByYear} from '../common/season-year-scope';
import { russianSeasonWhere, requireRussianSportScope, sportScopeFromQuery } from '../common/sporting-scope';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import { Prisma } from '../generated/prisma/client';
import { publicationVersion } from '../participants/publication-consent';
import { PrismaService } from '../prisma/prisma.service';
import { verifiedSportResult, canonicalSeasonAthlete, publicAwardConsent, uniqueSeasonPlacement, verifiedSeasonParticipation } from './sport-publication';

import { featureEnabled, featureControlsFromNavigation } from '../site-settings/feature-controls';
import { seasonFinalSource } from './season-final-source';
import { bassRaceClassSql } from '../common/bassrace-sql';

type Actor = AuthenticatedRequest['user'];
type Fields = Record<string, unknown>;
type Entry = {participantId: string; place: number};
type PublicTitle = {
  id: string;
  year: number;
  seasonId: string;
  seriesCode: string;
  classId: string;
  className: string;
  classCode?: string|null;
  direction: string;
  participantId: string;
  firstName: string;
  lastName: string;
  protocolUrl: string;
  place: number;
  sourceStageId?: string|null;
  sourceStageName?: string|null;
  nomination?: 'KING_OF_BASSRACE'|null;
  finalMeasure?: {value:number;unit:'DB'|'MPS'}|null;
  hasPhoto?: boolean;
  currentTeam?: string|null;
  seasonCar?: {id:string;brand:string;model:string}|null;
};

const safeId = /^[a-zA-Z0-9_-]{1,120}$/;
const pageSize = 24;
const editionDetails = {
  season: {select: {id:true,year: true,seriesCode:true}},
  class: {select: {name: true, direction: {select: {name: true}}}},
  entries: {orderBy: {place: 'asc'}, include: {participant: {select: {id: true, firstName: true, lastName: true}}}},
} as const;

function identifier(value: unknown): string {
  if (typeof value !== 'string' || value.trim()!==value || !safeId.test(value)) throw new BadRequestException('Некорректный идентификатор');
  return value;
}

function readYear(value: unknown) {
  if ((typeof value !== 'string' && typeof value !== 'number') || String(value).length!==4 || !/^\d{4}$/.test(String(value))) {
    throw new BadRequestException('Укажите год сезона четырьмя цифрами');
  }
  return Number(value);
}

function approvedProtocol(value: unknown): string {
  if (typeof value !== 'string' || value.length > 500) throw new BadRequestException('Укажите ссылку на итоговый протокол');
  const url = URL.canParse(value) && new URL(value);
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.href.length > 500) {
    throw new BadRequestException('Укажите HTTPS-ссылку на утверждённый итоговый протокол');
  }
  return url.href;
}

function readEntries(value: unknown): Entry[] {
  if (!Array.isArray(value) || !value.length || value.length > 3) throw new BadRequestException('Добавьте от одного до трёх призовых мест');
  const entries = value.map((row: Fields | null)=>({participantId: identifier(row?.participantId), place: row?.place}));
  if (new Set(entries.map(row=>row.participantId)).size !== entries.length ||
    entries.some((row,index)=>row.place !== index+1)) {
    throw new BadRequestException('Укажите спортсменов без повторов по порядку занятых мест');
  }
  return entries as Entry[];
}

type TitleFilters = {
  scope:'RU'; year:number|null; seasonId:string|null; classId:string|null;
  directionId:string|null; athleteId:string|null; mode:'public'|'own';
};
type LegacyCursor={v:1;year:number;classId:string;place:number};
type TitleCursor={v:2;y:number;s:string;c:string;p:number;i:string;f:string};
type Cursor=LegacyCursor|TitleCursor;
const cursorId=/^[a-zA-Z0-9_-]{1,256}$/;
const strictCursorId=(value:unknown):value is string=>typeof value==='string'&&value.trim()===value&&cursorId.test(value);
function invalidPage():never {throw new BadRequestException('Некорректная страница титулов');}

/** Bind pagination to the normalized filters and effective (never claimed) athlete. */
function filterFingerprint(filters:TitleFilters) {
  return createHash('sha256').update(JSON.stringify([
    'usd.season-titles-cursor',2,filters.scope,filters.year,filters.seasonId,
    filters.classId,filters.directionId,filters.athleteId,filters.mode,
  ])).digest('hex');
}
function readPage(raw: unknown):Cursor|null {
  if (raw === undefined) return null;
  if (typeof raw !== 'string' || raw.length > 1024 || !/^[a-zA-Z0-9_-]+$/.test(raw)) invalidPage();
  const bytes=Buffer.from(raw,'base64url');
  if(bytes.toString('base64url')!==raw) invalidPage();
  const decoded=bytes.toString('utf8');
  if(!Buffer.from(decoded,'utf8').equals(bytes))invalidPage();
  if(decoded.startsWith('{')){
    let value:Fields;
    try{value=JSON.parse(decoded) as Fields;}catch{invalidPage();}
    if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==7||
       value.v!==2||typeof value.y!=='number'||!Number.isInteger(value.y)||value.y<0||value.y>9999||
       typeof value.s!=='string'||value.s.trim()!==value.s||!safeId.test(value.s)||
       typeof value.c!=='string'||value.c.trim()!==value.c||!safeId.test(value.c)||
       typeof value.p!=='number'||!Number.isInteger(value.p)||value.p<1||value.p>3||
       !strictCursorId(value.i)||typeof value.f!=='string'||value.f.length!==64||!/^[a-f0-9]{64}$/.test(value.f))invalidPage();
    const canonical={v:2 as const,y:value.y,s:value.s,c:value.c,p:value.p,i:value.i,f:value.f};
    // Reject duplicate members and noncanonical JSON (including extra whitespace).
    if(JSON.stringify(canonical)!==decoded)invalidPage();
    return canonical;
  }
  if(raw.length>200)invalidPage();
  const [year,classId,place,...rest]=decoded.split('|');
  if(rest.length||!place||place.length!==1||!/^[1-3]$/.test(place))invalidPage();
  return {v:1,year:readYear(year),classId:identifier(classId),place:Number(place)};
}
function writePage(row:PublicTitle,fingerprint:string):string {
  const page:TitleCursor={v:2,y:row.year,s:row.seasonId,c:row.classId,p:row.place,i:row.id,f:fingerprint};
  return Buffer.from(JSON.stringify(page)).toString('base64url');
}
const titleFilterKeys=['year','seasonId','classId','directionId','athleteId','cursor'];
function validateTitleQuery(query:Fields) {
  if(!query||typeof query!=='object'||Array.isArray(query))throw new BadRequestException('Некорректные параметры титулов');
  for(const key of Object.keys(query)){
    const canonical=titleFilterKeys.find(k=>key.split(/\.|\[/,1)[0].toLowerCase()===k.toLowerCase());
    if(canonical&&(key!==canonical||query[key]===null||typeof query[key]==='object'))
      throw new BadRequestException('Некорректные или повторяющиеся параметры титулов');
  }
}
function requestedSeason(query:Fields) {
  return {year:query.year===undefined?null:readYear(query.year),seasonId:query.seasonId===undefined?null:identifier(query.seasonId)};
}
async function resolveExactRussianSeason(db:Pick<PrismaService,'season'>,seasonId:string,year:number|null) {
  const season=await db.season.findUnique({where:{id:seasonId,AND:[russianSeasonWhere()]},select:{id:true,year:true,seriesCode:true}});
  if(!season)throw new NotFoundException('Сезон не найден');
  if(year!==null&&season.year!==year)throw new BadRequestException('Год не соответствует выбранному сезону');
  return season;
}


@Injectable()
export class SeasonClassificationsService {
  constructor(private readonly db: PrismaService) {}

  async publicList(query: Fields, owner?: Actor) {
    validateTitleQuery(query);
    const scope=requireRussianSportScope(sportScopeFromQuery(query));
    const requested=requestedSeason(query);
    const seasonId=requested.seasonId;
    const classId=query.classId===undefined?null:identifier(query.classId);
    const directionId=query.directionId===undefined?null:identifier(query.directionId);
    if(owner&&!owner.participantId)throw new ForbiddenException('Сначала создайте спортивный профиль');
    const claimedAthlete=query.athleteId===undefined?null:identifier(query.athleteId);
    const athleteId=owner?identifier(owner.participantId):claimedAthlete;
    if(owner&&claimedAthlete!==null&&claimedAthlete!==athleteId)throw new BadRequestException('Спортсмен не соответствует профилю');
    const cursor=readPage(query.cursor);
    const selected=seasonId?await resolveExactRussianSeason(this.db,seasonId,requested.year):null;
    const year=selected?.year??requested.year;
    const fingerprint=filterFingerprint({scope,year,seasonId,classId,directionId,athleteId,mode:owner?'own':'public'});
    let cursorSeasonId:string|null=null;
    if(cursor?.v===2){
      if(cursor.f!==fingerprint||(year!==null&&cursor.y!==year)||(seasonId!==null&&cursor.s!==seasonId)||
         (classId!==null&&cursor.c!==classId))invalidPage();
      // A syntactically valid forged cursor must still name a canonical Russian season.
      if(!selected)await resolveExactRussianSeason(this.db,cursor.s,cursor.y);
    }else if(cursor?.v===1){
      if((year!==null&&cursor.year!==year)||(classId!==null&&cursor.classId!==classId))invalidPage();
      const legacySeason=await findRussianSeasonByYear(this.db,cursor.year);
      if(!legacySeason||(seasonId!==null&&legacySeason.id!==seasonId))invalidPage();
      cursorSeasonId=legacySeason.id;
    }
    const settings = await this.db.siteSettings.findUnique({where:{id:'default'},select:{legal:true,navigation:true}});
    const version = publicationVersion(settings?.legal);
    if (!version && !owner) return {data: [], nextCursor: null};
    const automatic=featureEnabled('automaticSeasonChampions',featureControlsFromNavigation(settings?.navigation));
    const visibility=owner ? Prisma.sql`TRUE` : publicAwardConsent(version);
    const showcase=!owner&&featureEnabled('sportShowcase',featureControlsFromNavigation(settings?.navigation));
    const gallery=showcase?Prisma.sql`,page."finalMeasure",
      CASE WHEN profile."publicationConsent" @> '{"team":true}'::jsonb THEN profile.team END AS "currentTeam",
      (profile."publicationConsent" @> '{"profilePhoto":true}'::jsonb AND NULLIF(profile."photoUrl",'') IS NOT NULL) AS "hasPhoto",
      CASE WHEN profile."publicationConsent" @> '{"car":true,"carPhoto":true}'::jsonb THEN (
        SELECT jsonb_build_object('id',car.id,'brand',car.brand,'model',car.model)
        FROM "Registration" e
        JOIN "Car" car ON car.id=e."carId" AND car."participantId"=profile.id
        JOIN "Stage" g ON g.id=e."stageId" AND g."seasonId"=page."seasonId"
        LEFT JOIN "StageMetadata" meta ON meta."stageId"=g.id AND meta.kind='FINAL'
          AND meta."programPublishedAt"=g."resultsPublishedAt"
        JOIN "RegistrationClass" ec ON ec."registrationId"=e.id
        JOIN "RegistrationNumber" n ON n.id=ec."numberId" AND n."registrationId"=e.id AND n."stageId"=g.id
        JOIN "Result" m ON m."registrationId"=e.id AND m."registrationClassId"=ec.id
        JOIN "Participant" p ON p.id=profile.id
        WHERE e."participantId"=profile.id AND car."isPublic" AND car."isActive" AND NULLIF(car."photoUrl",'') IS NOT NULL
          AND (page."sourceStageId" IS NULL OR (g.id=page."sourceStageId" AND m.place=page.place))
          AND (ec."classId"=page."classId" OR (page.nomination='KING_OF_BASSRACE'
            AND meta."publishedBassRaceClasses" ? ec."classId" AND m.place=1))
          AND ${verifiedSportResult()}
        ORDER BY g.date DESC,car.id LIMIT 1
      ) END AS "seasonCar"`:Prisma.empty;
    const finalSource=automatic?seasonFinalSource(year,classId,directionId,seasonId):Prisma.empty;
    const titleSource=Prisma.sql`
        SELECT sc.id, s.year, c.id AS "classId", c.name AS "className", d.name AS direction,
          p.id AS "participantId", p."firstName", p."lastName", sc."protocolUrl", e.place,
          NULL::text AS "sourceStageId",NULL::text AS "sourceStageName",NULL::text AS nomination,sc."seasonId",NULL::jsonb AS "finalMeasure",c.code AS "classCode"
        FROM "SeasonClassification" sc
        JOIN "Season" s ON s.id=sc."seasonId"
        JOIN "Class" c ON c.id=sc."classId"
        JOIN "Direction" d ON d.id=c."directionId"
        JOIN "SeasonClassificationEntry" e ON e."classificationId"=sc.id
        ${canonicalSeasonAthlete()}
        WHERE sc."publishedAt" IS NOT NULL AND sc."closedAt" IS NULL
          AND (s."seriesCode" = 'RU' OR s."seriesCode" IS NULL)
          AND ${visibility} AND ${verifiedSeasonParticipation()} AND ${uniqueSeasonPlacement()}
          ${year!==null ? Prisma.sql`AND s.year=${year}::int` : Prisma.empty}
          ${seasonId!==null ? Prisma.sql`AND sc."seasonId"=${seasonId}` : Prisma.empty}
          ${classId ? Prisma.sql`AND c.id=${classId}` : Prisma.empty}
          ${directionId ? Prisma.sql`AND d.id=${directionId}` : Prisma.empty}
          ${athleteId ? Prisma.sql`AND p.id=${athleteId}` : Prisma.empty}
        ${automatic?Prisma.sql`
          UNION ALL
          SELECT concat('final-',f."sourceStageId",'-',f."classId",'-',f.place) AS id,f.year,c.id,c.name,d.name,
            p.id,p."firstName",p."lastName",concat('/results?stageId=',f."sourceStageId") AS "protocolUrl",
            f.place,f."sourceStageId",f."sourceStageName",NULL::text AS nomination,f."seasonId",
            CASE WHEN f.unit IN ('DB','MPS') AND f.value>=0
              AND NOT ${bassRaceClassSql(Prisma.sql`d.name`,Prisma.sql`c.name`,Prisma.sql`c.code`)}
              THEN jsonb_build_object('value',f.value,'unit',f.unit) END,c.code
          FROM final_placements f
          JOIN valid_final_classes v USING ("sourceStageId","classId")
          JOIN "Class" c ON c.id=f."classId"
          JOIN "Direction" d ON d.id=c."directionId"
          JOIN "Participant" p ON p.id=f."participantId"
          WHERE f.eligible AND ${visibility} ${athleteId ? Prisma.sql`AND p.id=${athleteId}` : Prisma.empty}
        `:Prisma.empty}
        ${automatic&&!classId?Prisma.sql`
          UNION ALL
          SELECT concat('king-',g.id),g.year,'king-of-bassrace','King of BassRace','BassRace',
            p.id,p."firstName",p."lastName",concat('/results?stageId=',g.id),1,g.id,g.name,'KING_OF_BASSRACE',g."seasonId",NULL::jsonb,NULL::text
          FROM kings k JOIN season_finals g ON g.id=k."sourceStageId"
          JOIN "Participant" p ON p.id=k."participantId"
          WHERE ${visibility} ${athleteId ? Prisma.sql`AND p.id=${athleteId}` : Prisma.empty}
            ${directionId?Prisma.sql`AND EXISTS (
              SELECT 1 FROM king_classes kc JOIN "Class" c ON c.id=kc."classId"
              WHERE kc."sourceStageId"=g.id AND c."directionId"=${directionId}
            )`:Prisma.empty}
        `:Prisma.empty}
    `;
    if(cursor?.v===1){
      // v1 tokens predate filter fingerprints. Accept only an actual, visible
      // unique title anchor in the request's filtered RU scope; never infer country.
      const [anchor]=await this.db.$queryRaw<{present:boolean}[]>`
        ${finalSource}
        SELECT (COUNT(*)=1) AS present FROM (${titleSource}) titles
          WHERE year=${cursor.year}::int AND "seasonId"=${cursorSeasonId}
            AND "classId"=${cursor.classId} AND place=${cursor.place}::int
      `;
      if(!anchor?.present)invalidPage();
    }
    const pageFilter=cursor?.v===2?Prisma.sql`WHERE (year < ${cursor.y}::int OR
      (year = ${cursor.y}::int AND ("seasonId","classId",place,id) > (${cursor.s},${cursor.c},${cursor.p}::int,${cursor.i})))`:
      cursor?.v===1?Prisma.sql`WHERE (year < ${cursor.year}::int OR
      (year = ${cursor.year}::int AND ("seasonId","classId",place) > (${cursorSeasonId},${cursor.classId},${cursor.place}::int)))`:Prisma.empty;
    const rows=await this.db.$queryRaw<PublicTitle[]>`
      ${finalSource}
      SELECT page.id,page.year,page."seasonId",COALESCE(sport_season."seriesCode",'RU') AS "seriesCode",
        page."classId",page."className",page."classCode",page.direction,page."participantId",
        page."firstName",page."lastName",page."protocolUrl",page.place,page."sourceStageId",page."sourceStageName",page.nomination ${gallery}
      FROM (SELECT * FROM (${titleSource}) titles
      ${pageFilter}
      ORDER BY year DESC,"seasonId" ASC,"classId" ASC,place ASC,id ASC LIMIT ${pageSize+1}
      ) page JOIN "Participant" profile ON profile.id=page."participantId"
      JOIN "Season" sport_season ON sport_season.id=page."seasonId"
      WHERE (sport_season."seriesCode"='RU' OR sport_season."seriesCode" IS NULL)
      ORDER BY page.year DESC,page."seasonId" ASC,page."classId" ASC,page.place ASC,page.id ASC
    `;
    const data=rows.slice(0,pageSize),last=data.at(-1);
    return {data,nextCursor:rows.length>pageSize&&last?writePage(last,fingerprint):null};
  }

  async editions(actor: Actor, query: Fields) {
    this.admin(actor);
    validateTitleQuery(query);
    requireRussianSportScope(sportScopeFromQuery(query));
    const {year,seasonId}=requestedSeason(query);
    const classId=identifier(query.classId);
    if(seasonId)await resolveExactRussianSeason(this.db,seasonId,year);
    else if(year===null)readYear(undefined);
    return this.db.seasonClassification.findMany({
      where:{season:{...russianSeasonWhere(),...(seasonId!==null?{id:seasonId}:{year:year!}),...(year!==null?{year}:{})},classId},
      include:editionDetails, orderBy:[{createdAt:'desc'},{id:'desc'}],take:30,
    });
  }

  async history(actor: Actor, id: string, scope?: unknown) {
    this.admin(actor);
    requireRussianSportScope(scope);
    const classification = await this.db.seasonClassification.findUnique({where:{id:identifier(id),season:russianSeasonWhere()},select:{id:true}});
    if (!classification) throw new NotFoundException('Классификация не найдена');
    return this.db.auditLog.findMany({where:{entity:'SeasonClassification',entityId:classification.id},
      select:{id:true,action:true,createdAt:true,metadata:true,user:{select:{name:true,email:true}}},
      orderBy:[{createdAt:'desc'},{id:'desc'}],take:30});
  }

  async preview(actor: Actor, raw: Fields, scope?: unknown) {
    this.admin(actor);
    requireRussianSportScope(scope,sportScopeFromQuery(raw??{}));
    validateTitleQuery(raw);
    const {year,seasonId}=requestedSeason(raw);
    if(seasonId===null&&year===null)readYear(undefined);
    const classId=identifier(raw?.classId),protocolUrl=approvedProtocol(raw?.protocolUrl);
    const entries=readEntries(raw?.entries);
    return this.db.$transaction(async tx=>{
      const season=seasonId?await resolveExactRussianSeason(tx,seasonId,year):await findRussianSeasonByYear(tx,year!);
      if (!season || !await tx.class.count({where:{id:classId}})) throw new BadRequestException('Сезон или класс не найден');
      if (await tx.participant.count({where:{id:{in:entries.map(row=>row.participantId)}}})!==entries.length) {
        throw new BadRequestException('Указан неизвестный спортсмен');
      }
      const draft=await tx.seasonClassification.create({data:{seasonId:season.id,classId,protocolUrl,entries:{create:entries}},
        include:editionDetails});
      await this.assertEligible(tx,draft.id,entries.length);
      const current=await this.current(tx,season.id,classId);
      await this.audit(tx,actor,'PREVIEWED',draft.id,{year:season.year,seasonId:season.id,seriesCode:season.seriesCode??'RU',classId,protocolUrl});
      return {...draft,currentId:current?.id??null};
    });
  }

  async publish(actor: Actor, id: string, raw: Fields, scope?: unknown) {
    this.admin(actor);
    requireRussianSportScope(scope,sportScopeFromQuery(raw??{}));
    if (raw?.confirmed !== true) throw new BadRequestException('Подтвердите сверку с утверждённым итоговым протоколом');
    const expected=raw.currentId === null ? null : identifier(raw.currentId);
    return this.db.$transaction(async tx=>{
      const initial=await tx.seasonClassification.findUnique({where:{id:identifier(id),season:russianSeasonWhere()},include:editionDetails});
      if (!initial) throw new NotFoundException('Классификация не найдена');
      await this.lock(tx,initial.seasonId,initial.classId);
      const draft=await tx.seasonClassification.findUnique({where:{id:initial.id,seasonId:initial.seasonId,classId:initial.classId,season:russianSeasonWhere()},include:editionDetails});
      if (!draft) throw new NotFoundException('Классификация не найдена');
      const current=await this.current(tx,draft.seasonId,draft.classId);
      if (current?.id===draft.id) return {id:draft.id,publishedAt:current.publishedAt};
      if (draft.publishedAt || (current?.id??null)!==expected) throw new ConflictException('Публикация изменилась. Выполните предварительный просмотр снова');
      await this.assertEligible(tx,draft.id,draft.entries.length);
      const now=new Date();
      if (current) {
        await tx.seasonClassification.update({where:{id:current.id,season:russianSeasonWhere()},data:{closedAt:now}});
        await this.audit(tx,actor,'SUPERSEDED',current.id,{replacementId:draft.id});
      }
      await tx.seasonClassification.update({where:{id:draft.id,season:russianSeasonWhere()},data:{publishedAt:now}});
      await this.audit(tx,actor,'PUBLISHED',draft.id,{replacedId:current?.id??null,year:draft.season.year,classId:draft.classId});
      return {id:draft.id,publishedAt:now};
    });
  }

  async withdraw(actor: Actor, id: string, raw: Fields, scope?: unknown) {
    this.admin(actor);
    requireRussianSportScope(scope,sportScopeFromQuery(raw??{}));
    const reason=typeof raw?.reason==='string'?raw.reason.trim():'';
    if (!reason || reason.length>500) throw new BadRequestException('Укажите причину отзыва (до 500 символов)');
    return this.db.$transaction(async tx=>{
      const edition=await tx.seasonClassification.findUnique({where:{id:identifier(id),season:russianSeasonWhere()}});
      if (!edition) throw new NotFoundException('Классификация не найдена');
      await this.lock(tx,edition.seasonId,edition.classId);
      const changed=await tx.seasonClassification.updateMany({where:{id,seasonId:edition.seasonId,classId:edition.classId,season:russianSeasonWhere(),publishedAt:{not:null},closedAt:null},data:{closedAt:new Date()}});
      if (!changed.count) throw new ConflictException('Классификация уже снята с публикации');
      await this.audit(tx,actor,'WITHDRAWN',id,{reason});
      return {id};
    });
  }

  private admin(actor: Actor) {
    if (actor.role!=='ADMIN') throw new ForbiddenException('Доступно администратору');
    if (process.env.USD_VENUE_LAN_MODE==='true') throw new ForbiddenException('Публикация титулов доступна в центральной системе');
  }

  private current(tx: Prisma.TransactionClient, seasonId: string, classId: string) {
    return tx.seasonClassification.findFirst({where:{seasonId,classId,season:russianSeasonWhere(),publishedAt:{not:null},closedAt:null},
      select:{id:true,publishedAt:true}});
  }

  private async lock(tx: Prisma.TransactionClient, seasonId: string, classId: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('sport-season-classification'),hashtext(${seasonId+':'+classId}))`;
  }

  private async assertEligible(tx: Prisma.TransactionClient, id: string, expected: number) {
    const [row]=await tx.$queryRaw<Array<{count:number}>>`
      SELECT COUNT(*)::int AS count FROM "SeasonClassification" sc
      JOIN "Season" s ON s.id=sc."seasonId"
      JOIN "SeasonClassificationEntry" e ON e."classificationId"=sc.id
      JOIN "Participant" p ON p.id=e."participantId"
      WHERE sc.id=${id} AND (s."seriesCode"='RU' OR s."seriesCode" IS NULL) AND ${verifiedSeasonParticipation()}
    `;
    if (!expected || row?.count!==expected) {
      throw new BadRequestException('Не у всех спортсменов есть подтверждённое выступление в этом сезоне и классе');
    }
  }

  private audit(tx: Prisma.TransactionClient, actor: Actor, action: string, id: string, metadata: Prisma.InputJsonObject) {
    return tx.auditLog.create({data:{action:'SEASON_CLASSIFICATION_'+action,entity:'SeasonClassification',
      entityId:id,userId:actor.sub,metadata}});
  }
}
