import { PrismaPg } from '@prisma/adapter-pg';
import type { ClientBase } from 'pg';

// PrismaPg 7.10.1 formats Date bind parameters as UTC clock text without
// an offset and normalizes returned timestamptz by replacing its offset.
// A non-UTC physical session can silently shift both persisted instants and
// reads. pg-pool 3.14.0 awaits onConnect before leasing every new client.
// Keep the incoming connection string opaque: all SSL, socket, options,
// search_path and credential behavior remains node-postgres's own parsing.
async function initializeUtcSession(client: ClientBase): Promise<void> {
  // node-postgres supports this per-query timeout in runtime, although its
  // public QueryConfig declaration does not currently list the option.
  const query = {
    text: "SELECT pg_catalog.set_config('TimeZone','UTC',false) AS timezone",
    query_timeout: 5000,
  };
  const result = await client.query<{timezone: string}>(query);
  if (result.rows.length !== 1 || result.rows[0].timezone !== 'UTC') {
    throw new Error('USD database UTC session initialization failed');
  }
}

export function createUtcPrismaAdapter(connectionString: string): PrismaPg {
  return new PrismaPg({ connectionString, onConnect: initializeUtcSession });
}
