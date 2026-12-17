import { planDeliveryFiscalEvent, type DeliveryFiscalState } from './market-fiscal-policy';

const state: DeliveryFiscalState = {
  goods: {
    email: 'buyer@example.test', currency: 'RUB', totalMinor: 17501,
    lines: [
      { id: 'stickers', name: 'Наклейка USD', quantity: 2, priceMinor: 5000, vatCode: 1, marking: 'UNMARKED' },
      { id: 'keyring', name: 'Брелок USD', quantity: 1, priceMinor: 7501, vatCode: 2, marking: 'UNMARKED' },
    ],
  },
  delivery: { currency: 'RUB', feeMinor: 45015 },
  sellerProfile: { confirmed: true, model: 'SELLER_SERVICE', vatCode: 11, description: 'Доставка' },
  chargeMinor: 62516, paymentId: 'provider-payment', prepayment: 'REGISTERED',
  physicalStatus: 'UNPERFORMED_CONFIRMED', handoff: 'NONE', refunds: [],
};
const serviceRefund = { kind: 'REFUND_PREPAYMENT', goods: [], includeDelivery: true, expectedMinor: 45015 } as const;
const oneSticker = [{ lineId: 'stickers', quantity: 1 }];
const stickerRefund = { kind: 'REFUND_PREPAYMENT', goods: oneSticker, includeDelivery: false, expectedMinor: 5000 } as const;
const settlement = { kind: 'OFFSET_PREPAYMENT' } as const;

test('only confirmed handover can offset the whole parcel and separate service', () => {
  expect(() => planDeliveryFiscalEvent(state, settlement)).toThrow();
  expect(planDeliveryFiscalEvent({ ...state, physicalStatus: 'HANDED_OVER_CONFIRMED' }, settlement)).toMatchObject({
    type: 'payment', payment_id: 'provider-payment', send: true,
    settlements: [{ type: 'prepayment', amount: { value: '625.16', currency: 'RUB' } }],
    items: [
      { payment_subject: 'commodity', quantity: 1, payment_mode: 'full_payment' },
      { payment_subject: 'commodity', quantity: 2, payment_mode: 'full_payment' },
      { payment_subject: 'service', quantity: 1, payment_mode: 'full_payment', vat_code: 11 },
    ],
  });
});
test('pre-handover goods and the unperformed service can be refunded separately', () => {
  const prior = { status: 'CONFIRMED', goods: oneSticker, includeDelivery: false, amountMinor: 5000 } as const;
  expect(planDeliveryFiscalEvent(state, stickerRefund)).toMatchObject({
    amount: { value: '50.00' }, receipt: { items: [{ payment_subject: 'commodity', quantity: 1 }] },
  });
  const result = planDeliveryFiscalEvent({ ...state, refunds: [prior] }, serviceRefund);
  expect(result).toMatchObject({ amount: { value: '450.15' }, receipt: { items: [
    { payment_subject: 'service', quantity: 1, payment_mode: 'full_prepayment', vat_code: 11 },
  ] } });
});
test('only a single full refund of the original payment can rely on the automatic receipt', () => {
  const all = { ...serviceRefund, goods: [{ lineId: 'stickers', quantity: 2 }, { lineId: 'keyring', quantity: 1 }], expectedMinor: 62516 };
  expect(planDeliveryFiscalEvent(state, all)).toEqual({ payment_id: 'provider-payment', amount: { value: '625.16', currency: 'RUB' } });
  expect(planDeliveryFiscalEvent({ ...state, refunds: [{ status: 'CONFIRMED', goods: oneSticker, includeDelivery: false, amountMinor: 5000 }] },
    { ...all, goods: [{ lineId: 'stickers', quantity: 1 }, { lineId: 'keyring', quantity: 1 }], expectedMinor: 57516 },
  )).toHaveProperty('receipt');
});
test('fails closed on overlapping, uncertain or inconsistent fiscal facts', () => {
  const done = { status: 'CONFIRMED', goods: oneSticker, includeDelivery: true, amountMinor: 50015 } as const;
  for (const flags of [
    { prepayment: 'PENDING' }, { prepayment: 'UNKNOWN' }, { prepayment: 'FAILED' }, { handoff: 'PENDING' }, { handoff: 'CONFIRMED' },
    { physicalStatus: 'UNKNOWN' }, { physicalStatus: 'HANDED_OVER_CONFIRMED' },
    { refunds: [{ ...done, status: 'PENDING' }] }, { refunds: [{ ...done, status: 'UNKNOWN' }] }, { refunds: [done] },
    { refunds: [{ ...done, amountMinor: 50014 }] },
  ] as const) {
    expect(() => planDeliveryFiscalEvent({ ...state, ...flags }, serviceRefund)).toThrow();
  }
  expect(() => planDeliveryFiscalEvent({ ...state, refunds: [done] }, {
    ...stickerRefund, goods: [{ lineId: 'stickers', quantity: 2 }], expectedMinor: 10000,
  })).toThrow();
  expect(() => planDeliveryFiscalEvent({ ...state, refunds: [done], physicalStatus: 'HANDED_OVER_CONFIRMED' }, settlement)).toThrow();
  expect(() => planDeliveryFiscalEvent(state, { ...serviceRefund, expectedMinor: 45014 })).toThrow();
});
