import type { Prisma } from '../../generated/prisma/client';

export function readOwnedHeldOrder(
  db: Pick<Prisma.TransactionClient, 'marketOrder'>,
  userId: string,
  orderId: string,
  state: 'HELD' | 'TEST_PAID' = 'HELD',
) {
  return db.marketOrder.findFirst({
    where: {
      id: orderId,
      userId,
      state,
      receivingMethod: 'COURIER',
    },
    select: {
      id: true,
      userId: true,
      state: true,
      receivingMethod: true,
      warehouseId: true,
      warehouse: { select: { isActive: true } },
      currency: true,
      totalMinor: true,
      expiresAt: true,
      lines: {
        select: {
          inventoryId: true,
          quantity: true,
          issuedQuantity: true,
          priceMinor: true,
          subtotalMinor: true,
          inventory: {
            select: {
              skuId: true,
              warehouseId: true,
              sku: {
                select: {
                  isActive: true,
                  currency: true,
                  product: { select: { isActive: true } },
                },
              },
            },
          },
        },
      },
    },
  });
}
