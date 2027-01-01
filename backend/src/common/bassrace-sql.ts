import {Prisma} from '../generated/prisma/client';

// PostgreSQL 18's built-in deterministic pg_c_utf8 collation supplies Unicode
// alpha/alnum boundaries and case matching even when the database locale is C.
// Keep in step with isBassRaceClass(): a generic direction may contain an
// imported class whose own name or code carries the discipline label.
const BASSRACE_LABEL='(?:^|[^[:alnum:]])(?:bass[^[:alnum:]]*race|басс?[^[:alnum:]]*рейс)(?![[:alpha:]])';
export function bassRaceClassSql(direction:Prisma.Sql,name:Prisma.Sql,code:Prisma.Sql){
  const match=(label:Prisma.Sql)=>Prisma.sql`COALESCE(((${label}) COLLATE "pg_c_utf8") ~* ${BASSRACE_LABEL},FALSE)`;
  return Prisma.sql`(${match(direction)} OR ${match(name)} OR ${match(code)})`;
}
