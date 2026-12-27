import { BadRequestException, NotFoundException } from '@nestjs/common';

const ref = /^[a-z0-9_-]{1,128}$/i;
const uuid4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const bad = () => new BadRequestException('Некорректные данные операции.');
export const commercialOperatorNotFound = () => new NotFoundException('Заказ или операция не найдены.');

function exactObject(input: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(key => !keys.includes(key))) throw bad();
  return input as Record<string, unknown>;
}
export function parseOperatorEmpty(input: unknown) {
  if (input !== undefined) exactObject(input, []);
}
export function commercialOperatorRef(input: unknown): string {
  if (typeof input !== 'string' || !ref.test(input)) throw bad();
  return input;
}
export function commercialOperatorId(input: unknown): string {
  if (typeof input !== 'string' || !uuid4.test(input)) throw commercialOperatorNotFound();
  return input.toLowerCase();
}
function requestKey(input: unknown) {
  if (typeof input !== 'string' || !uuid4.test(input)) throw bad();
  return input.toLowerCase();
}
const location = (body: Record<string, unknown>) => ({
  warehouseId: commercialOperatorRef(body.warehouseId),
  stageId: body.stageId === null ? null : commercialOperatorRef(body.stageId),
});
function quantities(input: unknown) {
  if (!Array.isArray(input) || input.length === 0 || input.length > 80) throw bad();
  const ids = new Set<string>();
  return input.map(value => {
    const row = exactObject(value, ['lineId', 'quantity']);
    const lineId = commercialOperatorId(row.lineId);
    if (ids.has(lineId) || typeof row.quantity !== 'number' || !Number.isSafeInteger(row.quantity) ||
        row.quantity < 1 || row.quantity > 999) throw bad();
    ids.add(lineId);
    return { lineId, quantity: row.quantity };
  });
}
function scannedProof(body: Record<string, unknown>) {
  if (typeof body.proof !== 'string' || !/^[a-z0-9_-]{43}$/i.test(body.proof) ||
      body.sportsToken !== undefined && (typeof body.sportsToken !== 'string' || !/^[0-9a-f]{48}$/.test(body.sportsToken))) throw bad();
  return { proof: body.proof, ...(typeof body.sportsToken === 'string' ? { sportsToken: body.sportsToken } : {}) };
}
export function parseOperatorScope(input: unknown) {
  return location(exactObject(input, ['warehouseId', 'stageId']));
}
export function parseOperatorAssemble(input: unknown) {
  const body = exactObject(input, ['warehouseId', 'stageId', 'lines']);
  return { scope: location(body), lines: quantities(body.lines) };
}
export function parseOperatorPreview(input: unknown) {
  const body = exactObject(input, ['warehouseId', 'stageId', 'proof', 'sportsToken']);
  return { scope: location(body), ...scannedProof(body) };
}
export function parseOperatorHandover(input: unknown) {
  const body = exactObject(input, ['warehouseId', 'stageId', 'requestKey', 'proof', 'sportsToken', 'lines', 'physicalHandoverConfirmed']);
  if (body.physicalHandoverConfirmed !== true) throw bad();
  return {
    scope: location(body),
    request: { requestKey: requestKey(body.requestKey), ...scannedProof(body), lines: quantities(body.lines), physicalHandoverConfirmed: true as const },
  };
}
export function parseOperatorCancel(input: unknown): {requestKey:string;reason:'CUSTOMER_CANCEL'|'LATE_PAYMENT'} {
  const body = exactObject(input, ['requestKey', 'reason']);
  if (body.reason !== 'CUSTOMER_CANCEL' && body.reason !== 'LATE_PAYMENT') throw bad();
  return { requestKey: requestKey(body.requestKey), reason: body.reason };
}
export function parseOperatorIntake(input: unknown): {requestKey:string;reason:'CUSTOMER_RETURN'|'DAMAGED';lines:ReturnType<typeof quantities>;physicalReceived:true} {
  const body = exactObject(input, ['requestKey', 'reason', 'lines', 'physicalReceived']);
  if (body.physicalReceived !== true || (body.reason !== 'CUSTOMER_RETURN' && body.reason !== 'DAMAGED')) throw bad();
  return { requestKey: requestKey(body.requestKey), reason: body.reason, lines: quantities(body.lines), physicalReceived: true as const };
}
export type OperatorCourierReturnInput = {
  requestKey: string;
  warehouseId: string;
  reverseTracking: string;
  physicalReceived: true;
  reason: 'CUSTOMER_RETURN' | 'DAMAGED' | 'REFUSAL';
  lines: ReturnType<typeof quantities>;
};
export function parseOperatorCourierReturn(input: unknown): OperatorCourierReturnInput {
  const body = exactObject(input, ['requestKey','warehouseId','reverseTracking','physicalReceived','reason','lines']);
  if (body.physicalReceived !== true || typeof body.reverseTracking !== 'string' || !/^\d{5,24}$/.test(body.reverseTracking) ||
      (body.reason !== 'CUSTOMER_RETURN' && body.reason !== 'DAMAGED' && body.reason !== 'REFUSAL')) throw bad();
  return {requestKey:requestKey(body.requestKey),warehouseId:commercialOperatorRef(body.warehouseId),reverseTracking:body.reverseTracking,
    physicalReceived:true,reason:body.reason,lines:quantities(body.lines)};
}
export function parseOperatorDisposition(input: unknown): {requestKey:string;action:'RESTOCK'|'SCRAP'} {
  const body = exactObject(input, ['requestKey', 'action']);
  if (body.action !== 'RESTOCK' && body.action !== 'SCRAP') throw bad();
  return { requestKey: requestKey(body.requestKey), action: body.action };
}
export function parseOperatorReadback(input: unknown) {
  const body = exactObject(input, ['action', 'refundId', 'lineId']);
  const action = body.action;
  if (action === 'RESTOCK' || action === 'SCRAP') {
    if (body.refundId === undefined || body.lineId === undefined) throw bad();
    return { action, refundId: commercialOperatorId(body.refundId), lineId: commercialOperatorId(body.lineId) };
  }
  if ((action !== 'HANDOVER' && action !== 'CANCEL_BEFORE_ISSUE' && action !== 'RETURN_INTAKE') ||
      body.refundId !== undefined || body.lineId !== undefined) throw bad();
  return { action };
}
