import { russianSeasonWhere, requireRussianSportScope, sportScopeFromQuery } from '../common/sporting-scope';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import { Prisma } from '../generated/prisma/client';
import { publicAwardConsent, verifiedSportResult } from './sport-publication';
import { mayPublish, publicationVersion } from '../participants/publication-consent';
import { PrismaService } from '../prisma/prisma.service';
import { siteFeatureEnabled } from '../site-settings/feature-controls';
import { isRecordClassExcluded, recordClassVisibility } from '../records/record-publication';

const AWARD_TYPES = ['STAGE_WINNER', 'STAGE_PODIUM', 'CURRENT_RECORD', 'FORMER_RECORD'] as const;
type AwardType = (typeof AWARD_TYPES)[number];
type Filters = {year?: number; directionId?: string; classId?: string; carId?: string; kind?: AwardType};
type PageQuery = Record<string, unknown>;
type Actor = AuthenticatedRequest['user'];
type Highlight = {id: string; kind: AwardType};

type Award = {
  sourceId: string;
  source: 'result' | 'record';
  kind: AwardType;
  occurredAt: Date;
  place: number | null;
  value: string;
  unit: string;
  participant: {id: string; firstName: string; lastName: string};
  stage: {id: string; name: string};
  class: {id: string; name: string; directionId: string; direction: string};
  season: number;
  historical: boolean;
};

const PAGE_SIZE = 24;
const awardSourceId = /^[a-zA-Z0-9_-]{1,120}$/;

function readFilters(query: PageQuery): Filters {
  const {year, directionId, classId, carId, kind} = query;
  if (year != null && (typeof year !== 'string' || !/^\d{4}$/.test(year))) {
    throw new BadRequestException('Укажите год сезона четырьмя цифрами');
  }
  for (const id of [directionId, classId, carId]) {
    if (id != null && (typeof id !== 'string' || !awardSourceId.test(id))) {
      throw new BadRequestException('Некорректный фильтр достижений');
    }
  }
  if (kind != null && !AWARD_TYPES.some(type => type === kind)) {
    throw new BadRequestException('Неизвестный вид достижения');
  }
  return {year: typeof year === 'string' ? Number(year) : undefined,
    directionId: directionId as string | undefined, classId: classId as string | undefined,
    carId: carId as string | undefined, kind: kind as AwardType | undefined};
}

function readCursor(raw: unknown) {
  if (raw == null) return null;
  if (typeof raw !== 'string' || raw.length > 300 || !/^[a-zA-Z0-9_-]+$/.test(raw)) {
    throw new BadRequestException('Некорректная страница достижений');
  }
  const [stamp, source, sourceId, ...rest] = Buffer.from(raw, 'base64url').toString('utf8').split('|');
  const occurredAt = new Date(stamp);
  if (rest.length || !Number.isFinite(occurredAt.getTime()) || occurredAt.toISOString() !== stamp ||
      (source !== 'result' && source !== 'record') || !awardSourceId.test(sourceId ?? '')) {
    throw new BadRequestException('Некорректная страница достижений');
  }
  return {occurredAt, source, sourceId};
}

function totalsCursor(raw: unknown) {
  if (raw == null) return null;
  if (typeof raw !== 'string' || raw.length > 200 || !/^[a-zA-Z0-9_-]+$/.test(raw)) {
    throw new BadRequestException('Некорректная страница статистики');
  }
  const [total, id, ...rest] = Buffer.from(raw, 'base64url').toString('utf8').split('|');
  if (rest.length || !/^[1-9]\d{0,8}$/.test(total) || !awardSourceId.test(id ?? '')) {
    throw new BadRequestException('Некорректная страница статистики');
  }
  return {total: Number(total), id};
}

function awardScope(filters: Filters, participantId?: string) {
  return [
    participantId ? Prisma.sql`p.id = ${participantId}` : Prisma.empty,
    filters.year ? Prisma.sql`s.year = ${filters.year}::int` : Prisma.empty,
    filters.directionId ? Prisma.sql`c."directionId" = ${filters.directionId}` : Prisma.empty,
    filters.classId ? Prisma.sql`c.id = ${filters.classId}` : Prisma.empty,
    filters.carId ? Prisma.sql`e."carId" = ${filters.carId} AND EXISTS (
      SELECT 1 FROM "Car" car WHERE car.id = e."carId"
      AND car."participantId" = p.id AND car."isPublic" AND car."isActive"
      AND p."publicationConsent" @> '{"car":true}'::jsonb
    )` : Prisma.empty,
  ].filter(fragment => fragment !== Prisma.empty);
}

@Injectable()
export class SportAchievementsService {
  constructor(private readonly prisma: PrismaService) {}

  async filters(query: PageQuery = {}) {
    requireRussianSportScope(sportScopeFromQuery(query));
    const [seasons, classes] = await Promise.all([
      this.prisma.season.findMany({
        where: {...russianSeasonWhere(), stages: {some: {isDeleted: false, status: {in: ['PUBLISHED','COMPLETED']}, resultsPublishedAt: {not: null}}}},
        select: {year: true}, orderBy: {year: 'desc'},
      }),
      this.prisma.class.findMany({
        select: {id: true, code: true, name: true, direction: {select: {id: true, name: true}}},
        orderBy: [{direction: {sortOrder: 'asc'}}, {sortOrder: 'asc'}, {name: 'asc'}],
      }),
    ]);
    return {years: seasons.map(row => row.year), classes};
  }

  async list(query: PageQuery) {
    requireRussianSportScope(sportScopeFromQuery(query));
    const recordHistory = query.kind === 'RECORD_HISTORY';
    if (recordHistory && !await siteFeatureEnabled(this.prisma, 'sportShowcase')) {
      throw new NotFoundException('История рекордов недоступна');
    }
    return this.page(recordHistory ? {...query, kind: undefined} : query, undefined, false, recordHistory);
  }

  forAthlete(id: string, query: PageQuery) {
    requireRussianSportScope(sportScopeFromQuery(query));
    return this.page(query, id);
  }

  forOwner(actor: Actor, query: PageQuery) {
    requireRussianSportScope(sportScopeFromQuery(query));
    if (!actor.participantId) throw new ForbiddenException('Сначала создайте спортивный профиль');
    return this.page(query, actor.participantId, true);
  }

  async totals(query: PageQuery) {
    requireRussianSportScope(sportScopeFromQuery(query));
    const {metric} = query;
    if (metric !== 'wins' && metric !== 'podiums') throw new BadRequestException('Неизвестный вид статистики');
    const filters = readFilters(query);
    const cursor = totalsCursor(query.cursor);
    const settings = await this.settings();
    const version = publicationVersion(settings?.legal);
    if (!version) return {data: [], nextCursor: null};
    const cte = await this.officialAwards(settings?.catalogs, version, awardScope(filters), false, false);
    const rows = await this.prisma.$queryRaw<Array<{id: string; firstName: string; lastName: string; total: number}>>`
      ${cte}, counted AS (
        SELECT "participantId" AS id, COUNT(*)::int AS total
        FROM awards
        WHERE ${metric === 'wins' ? Prisma.sql`kind = 'STAGE_WINNER'` : Prisma.sql`true`}
        GROUP BY "participantId"
      )
      SELECT counted.id, p."firstName", p."lastName", counted.total FROM counted JOIN "Participant" p ON p.id = counted.id
      WHERE ${cursor ? Prisma.sql`(counted.total < ${cursor.total}::int OR
        (counted.total = ${cursor.total}::int AND counted.id > ${cursor.id}))` : Prisma.sql`true`}
      ORDER BY counted.total DESC, counted.id ASC
      LIMIT ${PAGE_SIZE + 1}
    `;
    const data = rows.slice(0, PAGE_SIZE);
    const last = data.at(-1);
    const nextCursor = rows.length > PAGE_SIZE && last
      ? Buffer.from([last.total, last.id].join('|')).toString('base64url') : null;
    return {data, nextCursor};
  }

  async highlights(query: PageQuery): Promise<Highlight[]> {
    requireRussianSportScope(sportScopeFromQuery(query));
    const {people, stageId, records} = query;
    if ([people, stageId, records].filter(flag => flag !== undefined).length !== 1) {
      throw new BadRequestException('Укажите один источник значков');
    }
    const ids = typeof people === 'string' ? [...new Set(people.split(','))] : [];
    if ((people !== undefined && (!ids.length || ids.length > 24 || ids.some(id => !awardSourceId.test(id)))) ||
        (stageId !== undefined && (typeof stageId !== 'string' || !awardSourceId.test(stageId))) ||
        (records !== undefined && records !== 'current')) throw new BadRequestException('Некорректный источник значков');
    const settings = await this.settings();
    const version = publicationVersion(settings?.legal);
    if (!version) return [];
    const scope = ids.length ? [Prisma.sql`p.id IN (${Prisma.join(ids)})`]
      : stageId ? [Prisma.sql`g.id = ${stageId}`] : [];
    const cte = await this.officialAwards(settings?.catalogs, version, scope);
    if (ids.length) {
      return this.prisma.$queryRaw<Highlight[]>(Prisma.sql`
        ${cte}
        SELECT DISTINCT ON ("participantId") "participantId" AS id, kind FROM awards
        ORDER BY "participantId",
          CASE kind WHEN 'CURRENT_RECORD' THEN 0 WHEN 'STAGE_WINNER' THEN 1 WHEN 'STAGE_PODIUM' THEN 2 ELSE 3 END,
          "occurredAt" DESC, "sourceId" DESC
      `);
    }
    return this.prisma.$queryRaw<Highlight[]>(Prisma.sql`
      ${cte}
      SELECT "sourceId" AS id, kind FROM awards
      WHERE ${stageId ? Prisma.sql`source = 'result'` : Prisma.sql`kind = 'CURRENT_RECORD'`}
    `);
  }

  async recheck(actor: Actor, raw: PageQuery) {
    if (actor.role !== 'ADMIN') throw new ForbiddenException('Доступно администратору');
    const {year} = readFilters({year: raw?.year});
    const settings = await this.settings();
    const version = publicationVersion(settings?.legal);
    const cte = await this.officialAwards(settings?.catalogs, version, year ? [Prisma.sql`s.year = ${year}::int`] : [], true);
    const [count] = await this.prisma.$queryRaw<Array<{wins: number; podiums: number; records: number}>>(Prisma.sql`
      ${cte}
      SELECT COUNT(*) FILTER (WHERE kind = 'STAGE_WINNER')::int AS wins,
        COUNT(*) FILTER (WHERE kind IN ('STAGE_WINNER','STAGE_PODIUM'))::int AS podiums,
        COUNT(*) FILTER (WHERE source = 'record')::int AS records
      FROM awards
    `);
    const checkedAt = new Date();
    await this.prisma.auditLog.create({data: {action: 'SPORT_ACHIEVEMENTS_CHECKED', entity: 'SportAchievements',
      userId: actor.sub, metadata: {year: year ?? null, ...count}}});
    return {...count, checkedAt};
  }

  private settings() {
    return this.prisma.siteSettings.findUnique({where: {id: 'default'}, select: {legal: true, catalogs: true}});
  }

  private async page(query: PageQuery, participantId?: string, onlyMine=false, recordHistory=false) {
    const filters = readFilters(query);
    const cursor = readCursor(query.cursor);
    const settings = await this.settings();
    const version = publicationVersion(settings?.legal);
    if (participantId && !onlyMine) {
      const athlete = await this.prisma.participant.findFirst({
        where: {id: participantId, mergeAsSource: {is: null}},
        select: {isPublic: true, publicationConsent: true, publicationConsentAt: true, publicationConsentVersion: true, publicationRestrictions: true},
      });
      if (!mayPublish(athlete, 'identity', version) || !mayPublish(athlete, 'results', version)) {
        throw new NotFoundException('Спортивные достижения недоступны');
      }
    }
    if (!version && !onlyMine) return {data: [], nextCursor: null};

    const cte = await this.officialAwards(settings?.catalogs, version, awardScope(filters, participantId), onlyMine, true, recordHistory);
    const pagination = cursor
      ? Prisma.sql`AND ("occurredAt", source, "sourceId") < (${cursor.occurredAt}, ${cursor.source}, ${cursor.sourceId})`
      : Prisma.empty;

    const withSummary = participantId && !cursor && !Object.values(filters).some(Boolean);
    const summarySelection = withSummary ? Prisma.sql`, (
      SELECT jsonb_build_object(
        'wins', COUNT(*) FILTER (WHERE kind = 'STAGE_WINNER'),
        'podiums', COUNT(*) FILTER (WHERE kind IN ('STAGE_WINNER','STAGE_PODIUM')),
        'records', COUNT(*) FILTER (WHERE source = 'record')
      ) FROM awards
    ) AS summary` : Prisma.empty;
    const rows = await this.prisma.$queryRaw<Array<Award & {participantId: string; summary?: {wins: number; podiums: number; records: number}}>>(Prisma.sql`
      ${cte}
      SELECT * ${summarySelection} FROM awards
      WHERE true ${recordHistory ? Prisma.sql`AND source = 'record'` : Prisma.empty} ${filters.kind ? Prisma.sql`AND kind = ${filters.kind}` : Prisma.empty} ${pagination}
      ORDER BY "occurredAt" DESC, source DESC, "sourceId" DESC
      LIMIT ${PAGE_SIZE + 1}
    `);
    const data = rows.slice(0, PAGE_SIZE).map(({summary: _summary, participantId: _participant, ...award}) => award);
    const last = data.at(-1);
    const nextCursor = rows.length > PAGE_SIZE && last
      ? Buffer.from([last.occurredAt.toISOString(), last.source, last.sourceId].join('|')).toString('base64url')
      : null;
    return {data, nextCursor, ...(withSummary ? {summary: rows[0]?.summary ?? {wins: 0, podiums: 0, records: 0}} : {})};
  }

  // Keep the award sources identical for profiles, result cards and moderation.
  private async officialAwards(catalogs: unknown, version: string | null, scoped: Prisma.Sql[], includePrivate=false, includeRecords=true, recordHistory=false) {
    const classes = includeRecords ? await this.prisma.class.findMany({
      select: {id: true, code: true, name: true, direction: {select: {name: true}}},
    }) : [];
    const visibility = recordClassVisibility(catalogs);
    const hiddenRecords = classes.filter(row => visibility[row.id] === false || isRecordClassExcluded(row)).map(row => row.id);
    const publication = includePrivate ? Prisma.empty : Prisma.sql`AND ${publicAwardConsent(version)}`;
    const restrictions = scoped.length ? Prisma.sql`AND ${Prisma.join(scoped, ' AND ')}` : Prisma.empty;
    const recordFilter = hiddenRecords.length
      ? Prisma.sql`AND r."classId" NOT IN (${Prisma.join(hiddenRecords)})`
      : Prisma.empty;
    const historyFields = recordHistory ? Prisma.sql`, e."rulesVersion",
      CASE WHEN p."publicationConsent" @> '{"car":true}'::jsonb AND car.id IS NOT NULL
        THEN jsonb_build_object('id',car.id,'brand',car.brand,'model',car.model) END AS car` : Prisma.empty;
    const historyCar = recordHistory ? Prisma.sql`LEFT JOIN "Car" car ON car.id=e."carId"
      AND car."participantId"=p.id AND car."isPublic" AND car."isActive"` : Prisma.empty;
    return Prisma.sql`
      WITH eligible AS (
        SELECT m.id, m.place, m.value::text, m.unit::text, m."isHistorical" AS historical,
          g.id AS "stageId", g."seasonId", g.date, s.year AS season, p.id AS "participantId", c.id AS "classId", e."carId" AS "sourceCarId",
          jsonb_build_object('id',p.id,'firstName',p."firstName",'lastName',p."lastName") AS participant,
          jsonb_build_object('id',g.id,'name',g.name) AS stage,
          jsonb_build_object('id',c.id,'name',c.name,'directionId',d.id,'direction',d.name) AS class ${historyFields}
        FROM "Result" m
        JOIN "Registration" e ON e.id = m."registrationId"
        JOIN "RegistrationClass" ec ON ec.id = m."registrationClassId" AND ec."registrationId" = e.id
        JOIN "Class" c ON c.id = ec."classId"
        JOIN "Direction" d ON d.id = c."directionId"
        JOIN "Stage" g ON g.id = e."stageId"
        JOIN "RegistrationNumber" n ON n.id=ec."numberId" AND n."registrationId"=e.id AND n."stageId"=g.id
        JOIN "Season" s ON s.id = g."seasonId"
        JOIN "Participant" p ON p.id = e."participantId"
        ${historyCar}
        WHERE (m.place BETWEEN 1 AND 3
          ${includeRecords ? Prisma.sql`OR EXISTS (SELECT 1 FROM "Record" r WHERE r."resultId" = m.id)` : Prisma.empty})
          AND (s."seriesCode" = 'RU' OR s."seriesCode" IS NULL)
          AND ${verifiedSportResult()}
          ${publication}
          AND NOT EXISTS (SELECT 1 FROM "ParticipantMergeRedirect" x WHERE x."sourceId" = p.id)
          ${restrictions}
      ), podium AS (
        SELECT DISTINCT ON ("participantId", "stageId", "classId") *
        FROM eligible
        WHERE place BETWEEN 1 AND 3
        ORDER BY "participantId", "stageId", "classId", place, id
      ), awards AS (
        SELECT id AS "sourceId", 'result' AS source,
          CASE WHEN place = 1 THEN 'STAGE_WINNER' ELSE 'STAGE_PODIUM' END AS kind,
          date AS "occurredAt", "participantId", place, value, unit, participant, stage, class, season, historical ${recordHistory ? Prisma.sql`, "rulesVersion", car` : Prisma.empty}
        FROM podium
        ${includeRecords ? Prisma.sql`UNION ALL
        SELECT r.id, 'record',
          CASE WHEN r."isCurrent" THEN 'CURRENT_RECORD' ELSE 'FORMER_RECORD' END,
          r."achievedAt", m."participantId", NULL, r.value::text, r.unit::text, m.participant, m.stage, m.class, m.season, m.historical ${recordHistory ? Prisma.sql`, m."rulesVersion", CASE WHEN r."carId" IS NULL OR r."carId" = (m.car->>'id') THEN m.car END` : Prisma.empty}
        FROM "Record" r
        JOIN eligible m ON m.id = r."resultId" AND m."classId" = r."classId"
        WHERE (r."seriesCode" = 'RU' OR r."seriesCode" IS NULL)
          AND (r."seasonId" IS NULL OR r."seasonId" = m."seasonId")
          AND (r."stageId" IS NULL OR r."stageId" = m."stageId")
          AND (r."participantId" IS NULL OR r."participantId"=m."participantId")
          AND (r."carId" IS NULL OR r."carId"=m."sourceCarId") ${recordFilter}` : Prisma.empty}
      )
    `;
  }
}
