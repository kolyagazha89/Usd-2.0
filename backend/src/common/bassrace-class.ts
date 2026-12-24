import {Prisma} from '../generated/prisma/client';

type CompetitionClassLabel = {code?: unknown; name?: unknown; direction?: {name?: unknown} | null};

/** Imported BassRace classes can retain a generic direction; do not identify
 * them by a numeric range, which is not unique to this discipline. */
export function isBassRaceClass(cls?: CompetitionClassLabel | null): boolean {
  return [cls?.direction?.name, cls?.code, cls?.name].some(label =>
    // Keep boundaries around the discipline itself. A compacted substring
    // would mistake "Bass Racer" / "Бас-рейсер" and "NotBassRace" for it.
    // The following token may start with a numeric class limit (BassRace129.9).
    typeof label === 'string' && /(?:^|[^\p{L}\p{N}])(?:bass[^\p{L}\p{N}]*race|басс?[^\p{L}\p{N}]*рейс)(?!\p{L})/iu.test(label),
  );
}

type ProtectedProgramme={protectedBassRaceClassIdsV2?:unknown}|null|undefined;
export function protectedBassRaceClassIds(metadata:ProtectedProgramme):string[]{
 const ids=metadata?.protectedBassRaceClassIdsV2;
 return Array.isArray(ids)?ids.filter((id):id is string=>typeof id==='string'):[];
}
export function isProtectedBassRaceClass(metadata:ProtectedProgramme,classId:unknown):boolean{
 return typeof classId==='string'&&protectedBassRaceClassIds(metadata).includes(classId);
}

// PostgreSQL POSIX counterpart of the TypeScript token boundary above.
// Keep every field independent; adjacent metadata fields cannot create a label.
const sqlDiscipline='(?:^|[^[:alnum:]])(?:bass[^[:alnum:]]*race|басс?[^[:alnum:]]*рейс)(?:$|[^[:alpha:]])';
export function bassRaceClassSql(name:Prisma.Sql,code:Prisma.Sql,direction:Prisma.Sql):Prisma.Sql{
 // C database defaults do not classify Cyrillic as letters in POSIX regexes.
 // PG18 ships a deterministic built-in Unicode collation; explicitly select
 // it on each field so title eligibility does not depend on host/DB locale.
 const matches=(value:Prisma.Sql)=>Prisma.sql`(${value} COLLATE pg_catalog."pg_unicode_fast") ~* ${sqlDiscipline}`;
 return Prisma.sql`(${matches(name)} OR ${matches(code)} OR ${matches(direction)})`;
}
