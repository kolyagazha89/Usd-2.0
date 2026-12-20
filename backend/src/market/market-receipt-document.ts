import {BadRequestException} from '@nestjs/common';
import {isUUID} from 'class-validator';
import type {Prisma} from '../generated/prisma/client';
import type {MarketReceiptDocumentDto} from './market-receiving.dto';
import {batchReference} from './market-receiving-policy';
import {marketKey} from './market-reservation.service';

export const documentSelect = {
  id: true, batchCode: true, receivedOn: true, createdAt: true, warehouseId: true, supplierId: true,
  supplier: {select: {name: true}}, warehouse: {select: {name: true}},
  lines: {
    orderBy: {position: 'asc' as const},
    select: {lot: {select: {
      id: true, skuId: true, quantity: true, unitCostMinor: true,
      sku: {select: {code: true, variant: true, product: {select: {title: true}}}},
    }}},
  },
} as const;
type Document = Prisma.MarketReceiptDocumentGetPayload<{select: typeof documentSelect}>;
export function documentView({lines: source, ...header}: Document) {
  const lines = source.map(({lot: {id:lotId, skuId, quantity, unitCostMinor, sku}}) =>
    ({lotId, skuId, quantity, unitCostMinor, code: sku.code, variant: sku.variant, title: sku.product.title}));
  return {...header, currency:'RUB', lineCount: lines.length, lines,
    totalQuantity: lines.reduce((sum, line) => sum + line.quantity, 0),
    totalCostMinor: lines.reduce((sum, line) => sum + BigInt(line.quantity) * BigInt(line.unitCostMinor), 0n).toString()};
}

export function documentInput(input: MarketReceiptDocumentDto) {
  if (!isUUID(input.requestKey, '4')) throw new BadRequestException('Некорректный ключ проведения документа.');
  const identity = {warehouseId:marketKey(input.warehouseId), supplierId:marketKey(input.supplierId),
    ...batchReference(input.batchCode, input.receivedOn)};
  if (!Array.isArray(input.lines) || !input.lines.length || input.lines.length > 30)
    throw new BadRequestException('В документе должно быть от 1 до 30 позиций.');
  const lines = input.lines.map((line, position) => {
    if (!line || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 1_000_000 ||
      !Number.isInteger(line.unitCostMinor) || line.unitCostMinor < 0 || line.unitCostMinor > 10_000_000)
      throw new BadRequestException('Проверьте количество и закупочную цену каждой позиции.');
    return {skuId: marketKey(line.skuId), quantity: line.quantity, unitCostMinor: line.unitCostMinor, position};
  });
  if (new Set(lines.map(line => line.skuId)).size !== lines.length)
    throw new BadRequestException('Объедините одинаковые варианты в одну позицию.');
  return {identity, lines};
}

export function sameDocument(doc: Document, {identity, lines}: ReturnType<typeof documentInput>) {
  if (doc.supplierId !== identity.supplierId || doc.warehouseId !== identity.warehouseId ||
      doc.batchCode !== identity.batchCode || doc.receivedOn !== identity.receivedOn || lines.length !== doc.lines.length) return false;
  const bySku = new Map(doc.lines.map(({lot}) => [lot.skuId, lot]));
  return lines.every(line => {
    const saved = bySku.get(line.skuId);
    return saved?.quantity === line.quantity && saved.unitCostMinor === line.unitCostMinor;
  });
}
