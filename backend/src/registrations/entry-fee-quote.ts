import { createHash } from 'node:crypto';
import { MAX_REGISTRATION_CLASS_IDS } from './registration-class-numbering';

/** Authoritative catalog data, not a currency/amount supplied by a registration client. */
export type EntryFeeCurrency = Readonly<{ code: string; exponent: number }>;

type PolicyFields = Readonly<{
  id: string;
  revision: number;
  countryCode: string;
  enabled: boolean;
  currency: EntryFeeCurrency;
  baseMinor: number;
  additionalClassMinor: number;
}>;

export type CountryEntryFeePolicy = PolicyFields & { readonly kind: 'COUNTRY' };
export type StageEntryFeePolicy = PolicyFields & { readonly kind: 'STAGE'; readonly stageId: string };
export type EntryFeePolicy = CountryEntryFeePolicy | StageEntryFeePolicy;

export type EntryFeeQuoteInput = Readonly<{
  stageId: string;
  seasonId: string;
  carId: string;
  seriesCode: string;
  hostCountryCode: string;
  currency: EntryFeeCurrency;
  classIds: readonly string[];
  /** Loaded from the actual stage, after normal class/direction/registration admission checks. */
  eligibleClasses: readonly Readonly<{ stageId: string; classId: string; isEligible: boolean }>[];
  countryPolicy?: CountryEntryFeePolicy | null;
  stagePolicy?: StageEntryFeePolicy | null;
}>;

type FeeLine = Readonly<{
  kind: 'BASE' | 'ADDITIONAL_CLASS';
  quantity: number;
  unitMinor: number;
  totalMinor: number;
}>;

export type EntryFeeQuote = Readonly<{
  version: 1;
  stageId: string;
  seasonId: string;
  carId: string;
  seriesCode: string;
  hostCountryCode: string;
  currency: EntryFeeCurrency;
  classIds: readonly string[];
  /** Full frozen tariff, including rates not used by this selection. */
  policy: EntryFeePolicy;
  lines: readonly FeeLine[];
  totalMinor: number;
  status: 'PAYMENT_REQUIRED' | 'NO_PAYMENT_REQUIRED';
  digest: string;
}>;

export type EntryFeeQuoteErrorCode =
  | 'FEE_SCOPE_INVALID' | 'FEE_CURRENCY_INVALID' | 'FEE_CURRENCY_CONFLICT'
  | 'FEE_POLICY_MISSING' | 'FEE_POLICY_DISABLED' | 'FEE_POLICY_INVALID' | 'FEE_POLICY_SCOPE'
  | 'FEE_CLASS_SELECTION_INVALID' | 'FEE_CLASS_CATALOG_INVALID' | 'FEE_CLASS_SCOPE'
  | 'FEE_CLASS_INELIGIBLE' | 'FEE_AMOUNT_OVERFLOW';

export class EntryFeeQuoteError extends Error {
  constructor(public readonly code: EntryFeeQuoteErrorCode) {
    super(code);
    this.name = 'EntryFeeQuoteError';
  }
}

function fail(code: EntryFeeQuoteErrorCode): never {
  throw new EntryFeeQuoteError(code);
}

function validId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 256 &&
    value === value.trim() && !/[\s\x00-\x1f\x7f]/u.test(value);
}

function validCode(value: unknown, pattern: RegExp): value is string {
  return typeof value === 'string' && value === value.trim() && pattern.test(value);
}

function validateCurrency(value: EntryFeeCurrency): void {
  // Code/exponent is supplied by the approved host-country catalog. No FX and no
  // ISO/currency inference from the competition series or legacy null fields.
  if (!value || !validCode(value.code, /^[A-Z]{3}$/) ||
      !Number.isInteger(value.exponent) || value.exponent < 0 || value.exponent > 4 ||
      Object.is(value.exponent, -0)) {
    fail('FEE_CURRENCY_INVALID');
  }
}

function validMinor(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) &&
    value >= 0 && !Object.is(value, -0);
}

function validatePolicy(input: EntryFeeQuoteInput, policy: EntryFeePolicy, kind: EntryFeePolicy['kind']): void {
  if (!policy || policy.kind !== kind || !validId(policy.id) ||
      !Number.isSafeInteger(policy.revision) || policy.revision < 1 ||
      typeof policy.enabled !== 'boolean' || !validMinor(policy.baseMinor) ||
      !validMinor(policy.additionalClassMinor)) {
    fail('FEE_POLICY_INVALID');
  }
  if (policy.countryCode !== input.hostCountryCode ||
      (policy.kind === 'STAGE' && policy.stageId !== input.stageId)) {
    fail('FEE_POLICY_SCOPE');
  }
  validateCurrency(policy.currency);
  if (policy.currency.code !== input.currency.code || policy.currency.exponent !== input.currency.exponent) {
    fail('FEE_CURRENCY_CONFLICT');
  }
}

/**
 * Calculates an assessment estimate, never a receipt. A caller must reload the
 * actual stage, eligible classes and policy under the registration lock and
 * compare the digest before persisting a frozen cycle. A digest is NOT a MAC,
 * proof of payment, permission check, or substitute for admission validation.
 */
export function quoteEntryFee(input: EntryFeeQuoteInput): EntryFeeQuote {
  if (!input || !validId(input.stageId) || !validId(input.seasonId) || !validId(input.carId) ||
      !validCode(input.seriesCode, /^[A-Z][A-Z0-9_-]{1,31}$/) ||
      !validCode(input.hostCountryCode, /^[A-Z]{2}$/)) {
    fail('FEE_SCOPE_INVALID');
  }
  validateCurrency(input.currency);

  // A stage override is a complete policy revision, not a partial merge. A
  // disabled override explicitly prevents fallback to a country default.
  if (input.countryPolicy != null) validatePolicy(input, input.countryPolicy, 'COUNTRY');
  if (input.stagePolicy != null) validatePolicy(input, input.stagePolicy, 'STAGE');
  const selected = input.stagePolicy ?? input.countryPolicy;
  if (!selected) fail('FEE_POLICY_MISSING');
  if (!selected.enabled) fail('FEE_POLICY_DISABLED');

  if (!Array.isArray(input.classIds) || input.classIds.length === 0 ||
      input.classIds.length > MAX_REGISTRATION_CLASS_IDS) {
    fail('FEE_CLASS_SELECTION_INVALID');
  }
  const ids = new Set<string>();
  for (const id of input.classIds) {
    if (!validId(id) || ids.has(id)) fail('FEE_CLASS_SELECTION_INVALID');
    ids.add(id);
  }

  if (!Array.isArray(input.eligibleClasses)) fail('FEE_CLASS_CATALOG_INVALID');
  const eligible = new Map<string, boolean>();
  for (const row of input.eligibleClasses) {
    if (!row || !validId(row.classId) || typeof row.isEligible !== 'boolean' ||
        eligible.has(row.classId)) fail('FEE_CLASS_CATALOG_INVALID');
    if (row.stageId !== input.stageId) fail('FEE_CLASS_SCOPE');
    eligible.set(row.classId, row.isEligible);
  }
  for (const id of ids) {
    if (eligible.get(id) !== true) fail('FEE_CLASS_INELIGIBLE');
  }

  const classIds = [...ids].sort();
  const additionalQuantity = classIds.length - 1;
  const additionalTotal = selected.additionalClassMinor * additionalQuantity;
  const totalMinor = selected.baseMinor + additionalTotal;
  if (!Number.isSafeInteger(additionalTotal) || !Number.isSafeInteger(totalMinor)) {
    fail('FEE_AMOUNT_OVERFLOW');
  }

  const currency = { code: input.currency.code, exponent: input.currency.exponent };
  const sharedPolicy = {
    id: selected.id, revision: selected.revision, countryCode: selected.countryCode,
    enabled: selected.enabled, currency: { ...currency },
    baseMinor: selected.baseMinor, additionalClassMinor: selected.additionalClassMinor,
  };
  const policy: EntryFeePolicy = selected.kind === 'STAGE'
    ? { kind: 'STAGE', stageId: selected.stageId, ...sharedPolicy }
    : { kind: 'COUNTRY', ...sharedPolicy };
  // Lines are grouped, never assigning the base to an arbitrary class or sticker.
  const lines: FeeLine[] = [{ kind: 'BASE', quantity: 1, unitMinor: policy.baseMinor, totalMinor: policy.baseMinor }];
  if (additionalQuantity > 0) lines.push({
    kind: 'ADDITIONAL_CLASS', quantity: additionalQuantity,
    unitMinor: policy.additionalClassMinor, totalMinor: additionalTotal,
  });
  const assessment = {
    version: 1 as const, stageId: input.stageId, seasonId: input.seasonId, carId: input.carId,
    seriesCode: input.seriesCode, hostCountryCode: input.hostCountryCode,
    currency, classIds, policy, lines, totalMinor,
    status: totalMinor === 0 ? 'NO_PAYMENT_REQUIRED' as const : 'PAYMENT_REQUIRED' as const,
  };
  // Domain-separated, stable canonical tuple: no object key ordering assumptions
  // or caller-controlled properties can influence this versioned digest.
  const canonical = [
    'usd.entry-fee-quote', assessment.version, assessment.stageId, assessment.seasonId,
    assessment.carId, assessment.seriesCode, assessment.hostCountryCode,
    currency.code, currency.exponent, classIds, policy.kind, policy.id, policy.revision,
    policy.baseMinor, policy.additionalClassMinor, totalMinor,
  ];
  return { ...assessment, digest: createHash('sha256').update(JSON.stringify(canonical)).digest('hex') };
}
