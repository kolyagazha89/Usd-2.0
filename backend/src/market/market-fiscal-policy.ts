import { ConflictException } from '@nestjs/common';
import { rubAmount } from './market-money';

type FiscalLine = Readonly<{
  id: string; name: string; quantity: number; priceMinor: number; vatCode: number;
  // Must come from a confirmed seller configuration, never a buyer/default value.
  marking: string;
}>;
export type FiscalSnapshot = Readonly<{
  email: string; totalMinor: number; currency: string; lines: readonly FiscalLine[];
}>;
export type FiscalSelection = readonly Readonly<{ lineId: string; quantity: number }>[];
type ReceiptMode = 'full_prepayment' | 'full_payment';
const key = /^[a-z0-9_-]{1,128}$/i;
const providerKey = /^[a-z0-9_-]{1,64}$/i;
const maxMinor = 100_000_000;

// Codes are API identifiers, not a decision about the seller's tax status.
const supportedVatCodes = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);

function reject(): never {
  throw new ConflictException('Данные для чека не согласованы. Нужна проверка настроек и суммы.');
}

function money(minor: number) {
  return { value: rubAmount(minor), currency: 'RUB' as const };
}

function positive(value: number, max: number) {
  return Number.isInteger(value) && value >= 1 && value <= max;
}

function validate(input: FiscalSnapshot) {
  if (!input || input.currency !== 'RUB' || !positive(input.totalMinor, maxMinor) || !Array.isArray(input.lines) || !input.lines.length
      || input.lines.length > 30 || typeof input.email !== 'string'
      || input.email.length > 254 || !/^[^\s@<>\u0000-\u001f\u007f]+@[^\s@<>\u0000-\u001f\u007f]+\.[^\s@<>\u0000-\u001f\u007f]+$/u.test(input.email)) reject();
  const lines = new Map<string, FiscalLine>();
  let total = 0;
  for (const line of input.lines) {
    if (!line || typeof line.id !== 'string' || typeof line.name !== 'string'
        || !key.test(line.id) || lines.has(line.id) || !line.name.trim()
        || [...line.name].length > 128 || /[\u0000-\u001f\u007f]/u.test(line.name)
        || !positive(line.quantity, 25) || !positive(line.priceMinor, maxMinor)
        || !supportedVatCodes.has(line.vatCode) || line.marking !== 'UNMARKED') reject();
    lines.set(line.id, line);
    total += line.priceMinor * line.quantity;
  }
  if (total !== input.totalMinor) reject();
  return lines;
}

function receipt(input: FiscalSnapshot, selection: FiscalSelection, expectedMinor: number, mode: ReceiptMode) {
  const lines = validate(input);
  if (!selection.length || !positive(expectedMinor, input.totalMinor)) reject();
  const seen = new Set<string>();
  let subtotal = 0;
  const items = [...selection].sort((a,b) => a.lineId < b.lineId ? -1 : a.lineId > b.lineId ? 1 : 0)
    .map(({ lineId, quantity }) => {
      const row = lines.get(lineId);
      if (!row || seen.has(lineId) || !positive(quantity, row.quantity)) reject();
      seen.add(lineId);
      subtotal += quantity * row.priceMinor;
      return {
        description: row.name.trim(), quantity, amount: money(row.priceMinor),
        vat_code: row.vatCode, payment_mode: mode, payment_subject: 'commodity' as const,
      };
    });
  if (subtotal !== expectedMinor) reject();
  return { customer: { email: input.email }, items, internet: true as const };
}

/** Payload only. No cash-register calls or data persistence here. */
export function prepaymentReceipt(input: FiscalSnapshot) {
  return receipt(input, input.lines.map(line => ({ lineId: line.id, quantity: line.quantity })),
    input.totalMinor, 'full_prepayment');
}

/** Call with the exact server-approved lines in one fulfillment, not the entire basket. */
export function handoffReceipt(input: FiscalSnapshot, paymentId: string, lines: FiscalSelection, expectedMinor: number) {
  if (!providerKey.test(paymentId)) reject();
  return {
    ...receipt(input, lines, expectedMinor, 'full_payment'), type: 'payment' as const, payment_id: paymentId,
    send: true as const, settlements: [{ type: 'prepayment' as const, amount: money(expectedMinor) }],
  };
}

/**
 * Refund of a prepayment. The caller must enforce remaining quantities and refunds
 * cumulatively against the order ledger; refunds after handoff are a separate case.
 */
export function refundWithReceipt(
  input: FiscalSnapshot, paymentId: string, lines: FiscalSelection, expectedMinor: number, alreadyRefundedMinor: number,
) {
  if (!providerKey.test(paymentId) || !Number.isInteger(alreadyRefundedMinor) || alreadyRefundedMinor < 0
      || alreadyRefundedMinor + expectedMinor > input.totalMinor) reject();
  const data = receipt(input, lines, expectedMinor, 'full_prepayment');
  return {
    payment_id: paymentId, amount: money(expectedMinor),
    ...(expectedMinor === input.totalMinor ? {} : { receipt: data }),
  };
}

export type FiscalRegistration = 'PENDING' | 'FAILED' | 'UNKNOWN' | 'REGISTERED';

export function fiscalRegistration(value: unknown): FiscalRegistration {
  if (value === 'pending') return 'PENDING';
  if (value === 'succeeded') return 'REGISTERED';
  if (value === 'canceled') return 'FAILED';
  return 'UNKNOWN';
}

/** Stale or incomplete provider reads must not hide a registered receipt. */
export function mergeFiscalRegistration(
  current: FiscalRegistration | null,
  observed: FiscalRegistration,
) {
  if (observed === 'UNKNOWN' || current === 'REGISTERED'
      || (current === 'FAILED' && observed === 'PENDING')) return current;
  return observed;
}

export function readFiscalSnapshot(value: unknown): FiscalSnapshot {
  if (!value || typeof value !== 'object' || Array.isArray(value)) reject();
  const snapshot = value as FiscalSnapshot;
  validate(snapshot);
  return snapshot;
}

/**
 * Isolated payload for the confirmed model in which the seller separately
 * charges for delivery as their own service. No agent, marked merchandise,
 * handoff or refund is inferred here. Quote and profile must be server-owned.
 */
export function deliveryPrepaymentReceipt(
  goods: FiscalSnapshot,
  delivery: Readonly<{ currency: string; feeMinor: number }>,
  sellerProfile: unknown,
  expectedChargeMinor: number,
) {
  const goodsReceipt = prepaymentReceipt(goods);
  if (!sellerProfile || typeof sellerProfile !== 'object' || Array.isArray(sellerProfile)) reject();
  const { confirmed, model, vatCode, description } = sellerProfile as Record<string, unknown>;
  if (confirmed !== true || model !== 'SELLER_SERVICE' || typeof vatCode !== 'number' || !supportedVatCodes.has(vatCode)
    || typeof description !== 'string' || !description.trim() || [...description].length > 128 || /[\x00-\x1f\x7f]/u.test(description)
    || delivery.currency !== 'RUB' || !positive(delivery.feeMinor, maxMinor) || !positive(expectedChargeMinor, maxMinor)
    || expectedChargeMinor !== goods.totalMinor + delivery.feeMinor || goodsReceipt.items.length >= 30) reject();
  return {
    amount: money(expectedChargeMinor),
    receipt: { ...goodsReceipt, items: [...goodsReceipt.items, {
      description: description.trim(), quantity: 1, amount: money(delivery.feeMinor),
      vat_code: vatCode, payment_mode: 'full_prepayment' as const, payment_subject: 'service' as const,
    }] },
  };
}
