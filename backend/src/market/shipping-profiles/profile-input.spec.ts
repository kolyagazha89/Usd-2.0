import { BadRequestException } from '@nestjs/common';
import { originInput, packageInput } from './profile-input';
const measured = {
  expectedRevision: 0,
  packageMode: 'SEALED_UNIT',
  grossWeightGrams: 650,
  lengthCm: 30,
  widthCm: 20,
  heightCm: 6,
};
describe('Measured shipping setup', () => {
  it('only accepts complete measurements of a sealed unit, never dimensions of clothing', () => {
    expect(packageInput(measured)).toMatchObject({
      expected: 0,
      data: { packageMode: 'SEALED_UNIT', lengthCm: 30 },
    });
    for (const delta of [
      { grossWeightGrams: 0 },
      { widthCm: 0.1 },
      { heightCm: '7' },
      { lengthCm: 3001 },
      { packageMode: 'APPAREL_SIZE' },
      { expectedRevision: 2147483647 },
      { feeMinor: 0 },
    ]) {
      expect(() => packageInput({ ...measured, ...delta })).toThrow(
        BadRequestException,
      );
    }
  });
  it('clears a withdrawn profile without suggesting guessed measurements', () => {
    expect(
      packageInput({ expectedRevision: 3, packageMode: 'UNMEASURED' }).data,
    ).toEqual({
      packageMode: 'UNMEASURED',
      grossWeightGrams: null,
      lengthCm: null,
      widthCm: null,
      heightCm: null,
    });
    expect(() =>
      packageInput({ ...measured, packageMode: 'UNMEASURED' }),
    ).toThrow(BadRequestException);
  });
  it('keeps drop-off and private courier addresses mutually exclusive', () => {
    const drop = {
      expectedRevision: 2,
      dispatchMode: 'DROP_OFF',
      cityCode: 44,
      pointCode: 'TEST-01',
    };
    expect(originInput(drop).data).toMatchObject({
      carrier: 'CDEK',
      pointCode: 'TEST-01',
      originAddress: null,
    });
    expect(() =>
      originInput({ ...drop, originAddress: 'Synthetic street' }),
    ).toThrow(BadRequestException);
    expect(() => originInput({ ...drop, cityCode: '44' })).toThrow(
      BadRequestException,
    );
    expect(() => originInput({ ...drop, pointCode: '   ' })).toThrow(
      BadRequestException,
    );
    expect(
      originInput({ expectedRevision: 4, dispatchMode: 'DISABLED' }).data,
    ).toEqual({
      carrier: 'CDEK',
      dispatchMode: 'DISABLED',
      cityCode: null,
      pointCode: null,
      originAddress: null,
    });
  });
  it('counts Unicode code points as PostgreSQL does, including astral characters', () => {
    const draft = {
      expectedRevision: 0,
      dispatchMode: 'COURIER_PICKUP',
      cityCode: 44,
      originAddress: '😀😀😀',
    };
    expect(() => originInput(draft)).toThrow(BadRequestException);
    expect(
      originInput({ ...draft, originAddress: '😀😀😀12' }).data.originAddress,
    ).toBe('😀😀😀12');
  });
});
