import { deliveryPrepaymentReceipt, type FiscalSnapshot, fiscalRegistration, handoffReceipt, prepaymentReceipt, refundWithReceipt } from './market-fiscal-policy';

const input = {
  email: 'buyer@example.test',
  totalMinor: 17501,
  currency: 'RUB',
  lines: [
    { id: 'stickers', name: 'Наклейка USD', quantity: 2, priceMinor: 5000, vatCode: 1, marking: 'UNMARKED' },
    { id: 'keyring', name: 'Брелок USD', quantity: 1, priceMinor: 7501, vatCode: 2, marking: 'UNMARKED' },
  ],
};

test('prepayment receipt uses unit prices and a stable order of fiscal lines', () => {
  const receipt = prepaymentReceipt(input);
  expect(receipt.customer.email).toBe(input.email);
  expect(receipt.items).toEqual([
    expect.objectContaining({ description: 'Брелок USD', quantity: 1, amount: { value: '75.01', currency: 'RUB' }, vat_code: 2, payment_mode: 'full_prepayment' }),
    expect.objectContaining({ description: 'Наклейка USD', quantity: 2, amount: { value: '50.00', currency: 'RUB' }, vat_code: 1, payment_mode: 'full_prepayment' }),
  ]);
  expect(prepaymentReceipt({ ...input, lines: [...input.lines].reverse() })).toEqual(receipt);
});

test('partial handoff offsets the exact value of the handed-out items, not the full order', () => {
  const result = handoffReceipt(input, 'provider-payment', [{ lineId: 'stickers', quantity: 1 }], 5000);
  expect(result).toMatchObject({
    type: 'payment', payment_id: 'provider-payment', send: true,
    settlements: [{ type: 'prepayment', amount: { value: '50.00', currency: 'RUB' } }],
    items: [{ description: 'Наклейка USD', quantity: 1, payment_mode: 'full_payment' }],
  });
});

test('full and partial refund requests follow different receipt rules', () => {
  const part = refundWithReceipt(input, 'provider-payment', [{ lineId: 'stickers', quantity: 1 }], 5000, 0);
  expect(part).toMatchObject({
    amount: { value: '50.00', currency: 'RUB' }, payment_id: 'provider-payment',
    receipt: { items: [{ quantity: 1, payment_mode: 'full_prepayment' }] },
  });
  const all = refundWithReceipt(input, 'provider-payment', [{ lineId: 'stickers', quantity: 2 }, { lineId: 'keyring', quantity: 1 }], 17501, 0);
  expect(all).toEqual({ amount: { value: '175.01', currency: 'RUB' }, payment_id: 'provider-payment' });
  expect(() => refundWithReceipt(input, 'provider-payment', [{ lineId: 'stickers', quantity: 1 }], 5000, 13000)).toThrow();
});

test('does not guess taxes, buyer contact, or whether the merchandise needs marking', () => {
  for (const change of [{ vatCode: 0 }, { marking: 'MARKED' }, { marking: undefined }, { priceMinor: 1.1 }, { name: '' }]) {
    expect(() => prepaymentReceipt({ ...input, lines: [{ ...input.lines[0], ...change }, input.lines[1]] })).toThrow();
  }
  expect(() => prepaymentReceipt({ ...input, email: 'not-an-email' })).toThrow();
  expect(() => prepaymentReceipt({ ...input, totalMinor: 17500 })).toThrow();
  expect(() => prepaymentReceipt({ ...input, currency: 'USD' })).toThrow();
});

test('rejects duplicate, excessive, unknown, or stale quantities', () => {
  for (const selection of [
    [{ lineId: 'stickers', quantity: 1 }, { lineId: 'stickers', quantity: 1 }],
    [{ lineId: 'stickers', quantity: 3 }],
    [{ lineId: 'something-else', quantity: 1 }],
    [{ lineId: 'stickers', quantity: 0 }],
  ]) expect(() => handoffReceipt(input, 'provider-payment', selection, 5000)).toThrow();
  expect(() => handoffReceipt(input, 'provider-payment', [{ lineId: 'stickers', quantity: 1 }], 4999)).toThrow();
});

test('payment result cannot substitute for receipt registration', () => {
  expect(fiscalRegistration(undefined)).toBe('UNKNOWN');
  expect(fiscalRegistration('pending')).toBe('PENDING');
  expect(fiscalRegistration('succeeded')).toBe('REGISTERED');
  expect(fiscalRegistration('canceled')).toBe('FAILED');
  expect(fiscalRegistration(true)).toBe('UNKNOWN');
});

test('delivery prepayment keeps merchandise and the separately approved service apart',()=>{
 const snapshot:FiscalSnapshot={email:'buyer@example.test',currency:'RUB',totalMinor:100000,
  lines:[{id:'m1',name:'Мерч',quantity:1,priceMinor:100000,marking:'UNMARKED',vatCode:1}]};
 const result=deliveryPrepaymentReceipt(snapshot,{currency:'RUB',feeMinor:45015},
  {confirmed:true,model:'SELLER_SERVICE',description:'Доставка в пункт выдачи',vatCode:11},145015);
 expect(result.amount).toEqual({value:'1450.15',currency:'RUB'});
 expect(result.receipt.items).toEqual([
  expect.objectContaining({description:'Мерч',amount:{value:'1000.00',currency:'RUB'},payment_subject:'commodity',vat_code:1}),
  {description:'Доставка в пункт выдачи',quantity:1,amount:{value:'450.15',currency:'RUB'},payment_subject:'service',vat_code:11,payment_mode:'full_prepayment'},
 ]);
 expect(snapshot.totalMinor).toBe(100000);
});

test.each([
 {profile:null,total:145000,fee:45000,currency:'RUB'},
 {profile:{confirmed:false,model:'SELLER_SERVICE',description:'Доставка',vatCode:1},total:145000,fee:45000,currency:'RUB'},
 {profile:{confirmed:true,model:'AGENT',description:'Доставка',vatCode:1},total:145000,fee:45000,currency:'RUB'},
 {profile:{confirmed:true,model:'SELLER_SERVICE',description:'Доставка',vatCode:0},total:145000,fee:45000,currency:'RUB'},
 {profile:{confirmed:true,model:'SELLER_SERVICE',description:'Доставка',vatCode:1},total:145001,fee:45000,currency:'RUB'},
 {profile:{confirmed:true,model:'SELLER_SERVICE',description:'Доставка',vatCode:1},total:145000,fee:45000,currency:'USD'},
 {profile:{confirmed:true,model:'SELLER_SERVICE',description:'Доставка',vatCode:1},total:100000,fee:0,currency:'RUB'},
])('does not prepare a paid delivery receipt for unapproved or inconsistent parameters %#',({profile,total,fee,currency})=>{
 const snapshot:FiscalSnapshot={email:'buyer@example.test',currency:'RUB',totalMinor:100000,
  lines:[{id:'m1',name:'Мерч',quantity:1,priceMinor:100000,marking:'UNMARKED',vatCode:1}]};
 expect(()=>deliveryPrepaymentReceipt(snapshot,{currency,feeMinor:fee},profile,total)).toThrow();
});
