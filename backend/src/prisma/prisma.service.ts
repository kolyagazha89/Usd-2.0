import 'dotenv/config';
import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import type { ClientBase } from 'pg';
import { PrismaClient } from '../generated/prisma/client';

// PrismaPg 7.10.1 formats Date bind parameters as UTC clock text without
// an offset and normalizes returned timestamptz by replacing its offset.
// A non-UTC physical session can silently shift both persisted instants and
// reads. pg-pool 3.14.0 awaits onConnect before leasing every new client.
// Keep the incoming connection string opaque: all SSL, socket, options,
// search_path and credential behavior remains node-postgres's own parsing.
async function initializeUtcSession(client:ClientBase):Promise<void>{
  const query={text:"SELECT pg_catalog.set_config('TimeZone','UTC',false) AS timezone",query_timeout:5000};
  const result=await client.query<{timezone:string}>(query);
  if(result.rows.length!==1||result.rows[0].timezone!=='UTC')throw new Error('USD database UTC session initialization failed');
}

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor() {
    const adapter = new PrismaPg({
      connectionString: process.env.DATABASE_URL!,
      onConnect: initializeUtcSession,
    });

    super({ adapter });
  }

  async onModuleInit() {
    await this.$connect();
    // Prisma's pool is lazy. Force and verify the first correctly initialized
    // physical connection before claiming the Nest module is ready.
    const zone=await this.$queryRaw<{timezone:string}[]>`SELECT pg_catalog.current_setting('TimeZone') AS timezone`;
    if(zone.length!==1||zone[0].timezone!=='UTC')throw new Error('USD database UTC session initialization failed');
    // The central Ubuntu instance never sets USD_VENUE_LAN_MODE. The venue
    // instance must fail startup rather than accidentally judge using a DB
    // initialized with the historic app-as-superuser configuration.
    if (process.env.USD_VENUE_LAN_MODE === 'true') {
      const roles = await this.$queryRawUnsafe<Array<{rolsuper:boolean}>>(
        'SELECT rolsuper FROM pg_roles WHERE rolname = current_user',
      );
      if (roles.length !== 1 || roles[0].rolsuper !== false) {
        throw new Error('USD VENUE BLOCKED: DB application must not be PostgreSQL superuser');
      }
      const stageId=process.env.VENUE_STAGE_ID;
      // USD_SHARED_VENUE_STAGE: a single local database retains all stages.
      // Judging follows one root-owned active pointer, never the first Stage.
      const active=await this.$queryRawUnsafe<Array<{stageId:string}>>(
        'SELECT stage_id AS "stageId" FROM venue_private.active_stage WHERE singleton=true',
      );
      if (!stageId||active.length!==1||active[0].stageId!==stageId) {
        throw new Error('USD VENUE BLOCKED: start the selected active stage workspace');
      }
      // The journal must be installed AFTER the original signed import but
      // BEFORE any judge can submit a registration, inspection or result.
      // Abort the API entirely rather than silently losing offline writes.
      const journal = await this.$queryRawUnsafe<Array<{count:number}>>(
        "SELECT count(*)::int AS count FROM pg_trigger " +
        "WHERE tgname LIKE 'usd_venue_%_journal' AND tgenabled='O' AND NOT tgisinternal",
      );
      if (journal.length!==1 || journal[0].count!==19) {
        throw new Error('USD VENUE BLOCKED: durable operation journal is not installed');
      }
    }
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}