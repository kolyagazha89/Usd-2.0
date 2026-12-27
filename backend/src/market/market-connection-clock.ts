import type {Prisma} from '../generated/prisma/client';

// Prisma timestamp binds and the database clock must describe the same instant.
export async function marketConnectionUsesUtc(tx:Prisma.TransactionClient) {
 const [row]=await tx.$queryRaw<{zone:string}[]>`SELECT current_setting('TimeZone') AS zone`;
 return !!row&&['UTC','Etc/UTC','GMT','Etc/GMT','UCT','Etc/UCT','Universal','Zulu'].includes(row.zone);
}
