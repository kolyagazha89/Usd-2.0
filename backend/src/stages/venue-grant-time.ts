import type { Prisma } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';

// PrismaPg binds DateTime in session-local timestamp form. UTC keeps the
// signed timestamp and the actual timestamptz instant aligned. SET LOCAL
// never changes pooled sessions or other product timestamps.
export async function withUtcVenueGrant<T>(
 prisma:Pick<PrismaService,'$transaction'>,
 operation:(tx:Prisma.TransactionClient)=>Promise<T>,
):Promise<T>{
 return prisma.$transaction(async tx=>{
  await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
  return operation(tx);
 });
}
