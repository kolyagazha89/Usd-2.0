import { jest } from '@jest/globals';
import { BadRequestException } from '@nestjs/common';
import { readReview, readSubmission } from './external-achievement-input';

const input = {
  format: 'Synthetic format', event: 'Synthetic event', year: 2020, eventDate: '2020-02-29',
  direction: 'SPL', className: 'Class A', result: '155 дБ', place: 1, title: 'Winner',
  evidenceUrl: 'https://example.invalid/protocol.pdf', publish: false,
};

describe('external achievement input', () => {
  it('uses the same duplicate key for a corrected result in the same classification', () => {
    const original = readSubmission(input);
    const edited = readSubmission({...input, event: '  SYNTHETIC event ', className: 'Class  A', place: 2, result: '154 дБ'});
    expect(edited.fingerprint).toBe(original.fingerprint);
    expect(readSubmission({...input, className: 'Class B'}).fingerprint).not.toBe(original.fingerprint);
  });

  it.each(['javascript:alert(1)', 'http://example.invalid', 'https://user:pass@example.invalid', '//example.invalid'])(
    'rejects unsafe confirmation URL %s',
    evidenceUrl => expect(() => readSubmission({...input, evidenceUrl})).toThrow(BadRequestException),
  );

  it('uses the same UTC boundary for optional date and year across New Year', () => {
    jest.useFakeTimers();
    try {
      jest.setSystemTime(new Date('2026-12-31T23:59:59.999Z'));
      expect(readSubmission({...input, year: 2026, eventDate: '2026-12-31'}).year).toBe(2026);
      expect(() => readSubmission({...input, year: 2027, eventDate: ''})).toThrow(BadRequestException);
      expect(() => readSubmission({...input, year: 2027, eventDate: '2027-01-01'})).toThrow(BadRequestException);
      jest.setSystemTime(new Date('2027-01-01T00:00:00.000Z'));
      expect(readSubmission({...input, year: 2027, eventDate: ''}).year).toBe(2027);
      expect(readSubmission({...input, year: 2027, eventDate: '2027-01-01'}).eventDate?.toISOString()).toBe('2027-01-01T00:00:00.000Z');
      expect(() => readSubmission({...input, year: 2027, eventDate: '2027-01-02'})).toThrow(BadRequestException);
    } finally { jest.useRealTimers(); }
  });

  it('validates real dates, explicit visibility, positive places and rejection reasons', () => {
    expect(() => readSubmission({...input, eventDate: '2020-02-30'})).toThrow(BadRequestException);
    expect(() => readSubmission({...input, publish: 'yes'})).toThrow(BadRequestException);
    expect(() => readSubmission({...input, place: 0})).toThrow(BadRequestException);
    expect(() => readReview({decision: 'REJECTED', revision: 1, reason: ' '})).toThrow(BadRequestException);
    expect(readReview({decision: 'REJECTED', revision: 1, reason: ' Recheck the protocol '}))
      .toEqual({status: 'REJECTED', revision: 1, rejectionReason: 'Recheck the protocol', confirmSeparateEvent: false});
  });
});
