export type EntryFeeBalanceStatus='UNPAID'|'PARTIALLY_PAID'|'PAID'|'CREDIT'|'NO_PAYMENT_REQUIRED';

/** Net minor units = collections minus actual recorded corrections/refunds.
 * Never infer a paid state from registration/PASS or a missing assessment.
 * Gross over many correction cycles may exceed Number.MAX_SAFE_INTEGER;
 * use SQL numeric SUM and BigInt for arithmetic, never floating point.
 */
export function entryFeeBalance(assessedMinor:bigint,netMinor:bigint) {
  const max=BigInt(Number.MAX_SAFE_INTEGER);
  if(typeof assessedMinor!=='bigint'||typeof netMinor!=='bigint'||assessedMinor<0n||netMinor<0n||assessedMinor>max||netMinor>max)
    throw new Error('ENTRY_FEE_BALANCE_INCONSISTENT');
  const due=assessedMinor>netMinor?assessedMinor-netMinor:0n;
  const credit=netMinor>assessedMinor?netMinor-assessedMinor:0n;
  const status:EntryFeeBalanceStatus=credit>0n?'CREDIT':assessedMinor===0n?'NO_PAYMENT_REQUIRED':
    due===0n?'PAID':netMinor===0n?'UNPAID':'PARTIALLY_PAID';
  return {status,assessedMinor:assessedMinor.toString(),collectedMinor:netMinor.toString(),dueMinor:due.toString(),creditMinor:credit.toString()};
}
