import {Prisma} from '../generated/prisma/client';
import {publicIdentityConsent, verifiedSportResult} from '../sport-achievements/sport-publication';

export type DirectoryQuery = {
  cursor?: string; q?: string; city?: string; team?: string; garage?: string; sort?: string;
  ids?: string; directionId?: string; appearances?: string; verified?: string;
};
type DirectoryHit = {id:string;hasUsdAppearances:boolean|null};
const idPattern=/^[a-z0-9_-]{1,120}$/i;
const normalize=(value:string)=>value.trim().toLocaleLowerCase('ru').replace(/ё/g,'е');
const lower=(sql:Prisma.Sql)=>Prisma.sql`replace(lower(coalesce(${sql},'')),'ё','е')`;
const has=(permission:'city'|'team'|'car'|'results')=>Prisma.sql`p."publicationConsent" @> ${JSON.stringify({[permission]:true})}::jsonb`;

export function queryPublicDirectory(tx:Prisma.TransactionClient, version:string, query:DirectoryQuery, limit:number) {
  const ids=query.ids?.slice(0,8000).split(',').filter(id=>idPattern.test(id)).slice(0,200);
  if(ids?.length===0)return Promise.resolve<DirectoryHit[]>([]);
  const directionId=idPattern.test(query.directionId??'')?query.directionId:null;
  const cursor=idPattern.test(query.cursor??'')?query.cursor:null;
  const search=normalize((query.q??'').slice(0,160)).split(/\s+/).filter(Boolean);
  const city=normalize((query.city??'').slice(0,120));
  const team=normalize((query.team??'').slice(0,120));
  const byCars=query.sort==='cars', byCity=query.sort==='city';
  const carData=byCars || search.length || query.garage==='1';
  const cityValue=Prisma.sql`CASE WHEN ${has('city')} THEN p.city END`;
  const teamValue=Prisma.sql`CASE WHEN ${has('team')} THEN p.team END`;
  const visibleCars=Prisma.sql`car."participantId"=p.id AND car."isActive" AND car."isPublic" AND ${has('car')}`;
  const appearance=Prisma.sql`EXISTS (
    SELECT 1 FROM "Registration" e
    JOIN "Stage" g ON g.id=e."stageId"
    JOIN "Season" s ON s.id=g."seasonId"
    JOIN "RegistrationClass" ec ON ec."registrationId"=e.id
    JOIN "RegistrationNumber" n ON n.id=ec."numberId" AND n."registrationId"=e.id AND n."stageId"=e."stageId"
    JOIN "Result" m ON m."registrationId"=e.id AND m."registrationClassId"=ec.id
    WHERE e."participantId"=p.id AND (s."seriesCode"='RU' OR s."seriesCode" IS NULL) AND ${verifiedSportResult()}
    ${directionId?Prisma.sql`AND EXISTS(SELECT 1 FROM "Class" c WHERE c.id=ec."classId" AND c."directionId"=${directionId})`:Prisma.empty}
  )`;
  const searchable=Prisma.sql`concat_ws(' ', p."lastName",p."firstName",p."middleName",${cityValue},${teamValue}, garage.description)`;
  return tx.$queryRaw<DirectoryHit[]>`
    WITH candidate AS NOT MATERIALIZED (
      SELECT p.id,p."lastName",p."firstName",
        CASE WHEN ${has('results')} THEN ${appearance} END AS "hasUsdAppearances",
        ${byCars?Prisma.sql`-garage.total`:Prisma.sql`0`} AS "orderCars",
        ${byCity?Prisma.sql`coalesce(nullif(${lower(cityValue)},''),'￿')`:Prisma.sql`''::text`} AS "orderCity"
      FROM "Participant" p
      ${carData?Prisma.sql`LEFT JOIN LATERAL (
        SELECT count(*)::int AS total,string_agg(concat_ws(' ',car.brand,car.model),' ') AS description
        FROM "Car" car WHERE ${visibleCars}
      ) garage ON TRUE`:Prisma.empty}
      WHERE ${publicIdentityConsent(version)}
        AND NOT EXISTS (SELECT 1 FROM "ParticipantMergeRedirect" r WHERE r."sourceId"=p.id)
        ${ids?Prisma.sql`AND p.id IN (${Prisma.join(ids)})`:Prisma.empty}
        ${city?Prisma.sql`AND strpos(${lower(cityValue)},${city})>0`:Prisma.empty}
        ${team?Prisma.sql`AND strpos(${lower(teamValue)},${team})>0`:Prisma.empty}
        ${search.length?Prisma.sql`AND ${Prisma.join(search.map(term=>Prisma.sql`strpos(${lower(searchable)},${term})>0`),' AND ')}`:Prisma.empty}
        ${query.garage==='1'?Prisma.sql`AND garage.total>0`:Prisma.empty}
        ${query.verified==='external'?Prisma.sql`AND ${has('results')} AND EXISTS (
          SELECT 1 FROM "User" u JOIN "ExternalAchievement" a ON a."userId"=u.id
          WHERE u."participantId"=p.id AND u."isActive" AND a.status='APPROVED' AND a.publish
        )`:Prisma.empty}
    ), matching AS NOT MATERIALIZED (
      SELECT * FROM candidate WHERE true
        ${directionId||query.appearances==='usd'?Prisma.sql`AND "hasUsdAppearances" IS TRUE`:Prisma.empty}
        ${!directionId&&query.appearances==='community'?Prisma.sql`AND "hasUsdAppearances" IS FALSE`:Prisma.empty}
    )
    SELECT id, "hasUsdAppearances" FROM matching
    ${cursor?Prisma.sql`WHERE coalesce(("orderCars","orderCity","lastName","firstName",id) >
      (SELECT "orderCars","orderCity","lastName","firstName",id FROM matching WHERE id=${cursor}),TRUE)`:Prisma.empty}
    ORDER BY "orderCars","orderCity","lastName","firstName",id LIMIT ${limit}
  `;
}
