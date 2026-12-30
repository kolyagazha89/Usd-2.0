import { quoteEntryFee, type EntryFeeQuoteInput } from './entry-fee-quote';

function input(): EntryFeeQuoteInput {
  return {
    stageId: 'stage-1', seasonId: 'season-1', carId: 'car-1',
    seriesCode: 'INT', hostCountryCode: 'KZ',
    currency: { code: 'KZT', exponent: 2 },
    classIds: ['spl', 'bass-race'],
    eligibleClasses: [
      { stageId: 'stage-1', classId: 'spl', isEligible: true },
      { stageId: 'stage-1', classId: 'bass-race', isEligible: true },
      { stageId: 'stage-1', classId: 'front', isEligible: true },
    ],
    countryPolicy: {
      kind: 'COUNTRY', countryCode: 'KZ', id: 'tariff-country-1', revision: 1,
      enabled: true, currency: { code: 'KZT', exponent: 2 },
      baseMinor: 500000, additionalClassMinor: 200000,
    },
  };
}

describe('entry fee quote (not a payment)', () => {
  it('charges base plus each additional unique class, irrespective of BassRace numbering', () => {
    const quote = quoteEntryFee(input());
    expect(quote).toMatchObject({
      version: 1, totalMinor: 700000, status: 'PAYMENT_REQUIRED', currency: {code:'KZT',exponent:2},
      classIds: ['bass-race', 'spl'], lines: [
        { kind:'BASE', quantity:1, unitMinor:500000, totalMinor:500000 },
        { kind:'ADDITIONAL_CLASS', quantity:1, unitMinor:200000, totalMinor:200000 },
      ],
      policy: {kind:'COUNTRY', id:'tariff-country-1', revision:1},
    });
    expect(quote.digest).toMatch(/^[a-f0-9]{64}$/);
    expect(quoteEntryFee({...input(),classIds:['front']}).totalMinor).toBe(500000);
    expect(quoteEntryFee({...input(),classIds:['front','spl','bass-race']}).totalMinor).toBe(900000);
  });

  it('is deterministic independent of selected and eligible class ordering', () => {
    const original = input();
    expect(quoteEntryFee({...original,classIds:[...original.classIds].reverse(),eligibleClasses:[...original.eligibleClasses].reverse()})).toEqual(quoteEntryFee(original));
  });

  it.each([
    {stageId:'stage-other', eligibleClasses:[{stageId:'stage-other',classId:'spl',isEligible:true},{stageId:'stage-other',classId:'bass-race',isEligible:true}]},
    {seasonId:'season-other'}, {carId:'car-other'}, {seriesCode:'KZ'},
    {classIds:['front','spl']},
  ])('binds distinct scope/participation %j into digest', patch => {
    expect(quoteEntryFee({...input(),...patch}).digest).not.toBe(quoteEntryFee(input()).digest);
  });

  it('binds policy revision and amounts, even when total unchanged', () => {
    const original = input();
    const policy = original.countryPolicy!;
    expect(quoteEntryFee({...original,countryPolicy:{...policy,id:'different-policy'}}).digest).not.toBe(quoteEntryFee(original).digest);
    expect(quoteEntryFee({...original,countryPolicy:{...policy,revision:2}}).digest).not.toBe(quoteEntryFee(original).digest);
    expect(quoteEntryFee({...original,countryPolicy:{...policy,baseMinor:600000,additionalClassMinor:100000}}).digest).not.toBe(quoteEntryFee(original).digest);
  });

  it('selects a complete stage override rather than merging with country amounts', () => {
    const original = input();
    const override = {kind:'STAGE' as const,stageId:original.stageId,countryCode:'KZ',id:'override',revision:4,enabled:true,currency:{code:'KZT',exponent:2},baseMinor:10,additionalClassMinor:5};
    expect(quoteEntryFee({...original,stagePolicy:override})).toMatchObject({totalMinor:15,policy:{kind:'STAGE',id:'override',revision:4}});
    expect(quoteEntryFee({...original,countryPolicy:undefined,stagePolicy:override}).totalMinor).toBe(15);
    expect(() => quoteEntryFee({...original,stagePolicy:{...override,enabled:false}})).toThrow('FEE_POLICY_DISABLED');
    expect(() => quoteEntryFee({...original,stagePolicy:{...override,stageId:'wrong'}})).toThrow('FEE_POLICY_SCOPE');
    expect(() => quoteEntryFee({...original,stagePolicy:{...override,currency:{code:'RUB',exponent:2}}})).toThrow('FEE_CURRENCY_CONFLICT');
    expect(() => quoteEntryFee({...original,stagePolicy:{...override,additionalClassMinor:undefined as never}})).toThrow('FEE_POLICY_INVALID');
  });

  it('supports an explicit zero tariff without marking it as money received', () => {
    const original = input();
    const result = quoteEntryFee({...original,countryPolicy:{...original.countryPolicy!,baseMinor:0,additionalClassMinor:0}});
    expect(result).toMatchObject({totalMinor:0,status:'NO_PAYMENT_REQUIRED'});
    expect(result).not.toHaveProperty('paid');
    expect(quoteEntryFee({...original,countryPolicy:{...original.countryPolicy!,baseMinor:0,additionalClassMinor:10}})).toMatchObject({totalMinor:10,status:'PAYMENT_REQUIRED'});
  });

  it('fails closed for missing or disabled policy, and does not infer a RU legacy price', () => {
    expect(() => quoteEntryFee({...input(),countryPolicy:undefined})).toThrow('FEE_POLICY_MISSING');
    expect(() => quoteEntryFee({...input(),countryPolicy:{...input().countryPolicy!,enabled:false}})).toThrow('FEE_POLICY_DISABLED');
    expect(() => quoteEntryFee({...input(),hostCountryCode:null as never,countryPolicy:undefined})).toThrow('FEE_SCOPE_INVALID');
  });

  it.each([[], ['spl','spl'], [' spl'], ['spl',null], [''], 'spl', new Array(101).fill('spl')].map(value => [value]))('rejects invalid selected classes %j', classIds => {
    expect(() => quoteEntryFee({...input(),classIds:classIds as never})).toThrow('FEE_CLASS_SELECTION_INVALID');
  });

  it('rejects foreign, inactive and duplicate eligible rows', () => {
    const original = input();
    expect(() => quoteEntryFee({...original,classIds:['spl','other']})).toThrow('FEE_CLASS_INELIGIBLE');
    expect(() => quoteEntryFee({...original,eligibleClasses:[{stageId:'other',classId:'spl',isEligible:true},original.eligibleClasses[1]]})).toThrow('FEE_CLASS_SCOPE');
    expect(() => quoteEntryFee({...original,eligibleClasses:[{...original.eligibleClasses[0],isEligible:false},original.eligibleClasses[1]]})).toThrow('FEE_CLASS_INELIGIBLE');
    expect(() => quoteEntryFee({...original,eligibleClasses:[...original.eligibleClasses,original.eligibleClasses[0]]})).toThrow('FEE_CLASS_CATALOG_INVALID');
  });

  it.each([-1,1.1,NaN,Infinity,Number.MAX_SAFE_INTEGER+1,'2000',null])('rejects invalid minor amount %j', amount => {
    expect(() => quoteEntryFee({...input(),countryPolicy:{...input().countryPolicy!,baseMinor:amount as never}})).toThrow('FEE_POLICY_INVALID');
  });

  it('rejects aggregate overflow before returning a quote', () => {
    expect(() => quoteEntryFee({...input(),countryPolicy:{...input().countryPolicy!,baseMinor:Number.MAX_SAFE_INTEGER,additionalClassMinor:1}})).toThrow('FEE_AMOUNT_OVERFLOW');
    expect(() => quoteEntryFee({...input(),classIds:['front','spl','bass-race'],countryPolicy:{...input().countryPolicy!,baseMinor:0,additionalClassMinor:Number.MAX_SAFE_INTEGER}})).toThrow('FEE_AMOUNT_OVERFLOW');
  });

  it('rejects mismatched host country, code or currency exponent and malformed currency', () => {
    expect(() => quoteEntryFee({...input(),countryPolicy:{...input().countryPolicy!,countryCode:'RU'}})).toThrow('FEE_POLICY_SCOPE');
    expect(() => quoteEntryFee({...input(),countryPolicy:{...input().countryPolicy!,currency:{code:'RUB',exponent:2}}})).toThrow('FEE_CURRENCY_CONFLICT');
    expect(() => quoteEntryFee({...input(),countryPolicy:{...input().countryPolicy!,currency:{code:'KZT',exponent:0}}})).toThrow('FEE_CURRENCY_CONFLICT');
    expect(() => quoteEntryFee({...input(),currency:{code:'kzt',exponent:2}})).toThrow('FEE_CURRENCY_INVALID');
  });

  it.each([0,-1,1.5,NaN,Infinity,'1',Number.MAX_SAFE_INTEGER+1])('rejects malformed policy revision %j', revision => {
    expect(() => quoteEntryFee({...input(),countryPolicy:{...input().countryPolicy!,revision:revision as never}})).toThrow('FEE_POLICY_INVALID');
  });

  it.each([-1,1.5,5,NaN,'2'])('rejects malformed currency exponent %j', exponent => {
    expect(() => quoteEntryFee({...input(),currency:{code:'KZT',exponent:exponent as never}})).toThrow('FEE_CURRENCY_INVALID');
  });

  it('accepts a configured zero-exponent currency and does not scale integer minor amounts', () => {
    const original = input();
    expect(quoteEntryFee({...original,hostCountryCode:'JP',seriesCode:'JPNATIONAL',currency:{code:'JPY',exponent:0},
      countryPolicy:{...original.countryPolicy!,countryCode:'JP',currency:{code:'JPY',exponent:0}},
    })).toMatchObject({totalMinor:700000,currency:{code:'JPY',exponent:0}});
  });

  it('accepts a configured fourth country and distinct national series code without hardcoding FX', () => {
    const original = input();
    expect(quoteEntryFee({...original,hostCountryCode:'BY',seriesCode:'BELARUS',currency:{code:'BYN',exponent:2},
      countryPolicy:{...original.countryPolicy!,countryCode:'BY',currency:{code:'BYN',exponent:2}},
    })).toMatchObject({totalMinor:700000,currency:{code:'BYN',exponent:2}});
  });
});
