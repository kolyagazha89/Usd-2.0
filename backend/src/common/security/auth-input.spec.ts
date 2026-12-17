import { validAuthInput } from './auth-input';

describe('auth request envelope', () => {
  it('rejects ambiguous session cookies without restricting unrelated cookies', () => {
    for (const route of ['/Auth/Refresh/', '/auth/logout']) {
      expect(validAuthInput(route, undefined, 'sid=a; sid =b', 'sid')).toBe(false);
      expect(validAuthInput(route, {}, 'sid=a=b; other=x; other=y', 'sid')).toBe(true);
      expect(validAuthInput(route, undefined, undefined, 'sid')).toBe(true);
    }
  });

  it('accepts object DTOs and leaves non-auth batch routes alone', () => {
    for (const path of ['/auth/login', '/auth/admin/users', '/AUTH/register/']) {
      for (const value of [[], [{}], false, null, 'text']) {
        expect(validAuthInput(path, value, undefined, 'sid')).toBe(false);
      }
      expect(validAuthInput(path, { email: 'test@example.invalid' }, undefined, 'sid')).toBe(true);
    }
    expect(validAuthInput('/results', [], undefined, 'sid')).toBe(true);
  });
});
