import { LoginAttemptLimiter } from './login-attempt-limiter';
import { passwordPolicyError } from './password-policy';
import { permitsAuthOrigin } from '../common/security/auth-origin';

describe('auth hardening', () => {
  it('blocks a normalized account after five attempts, including concurrent requests', () => {
    let now = 0;
    const limiter = new LoginAttemptLimiter(() => now);
    for (let i = 0; i < 5; i++) expect(limiter.reserve(' Driver@example.com ')).not.toBeNull();
    expect(limiter.reserve('driver@EXAMPLE.com')).toBeNull();
    expect(limiter.reserve('other@example.com')).not.toBeNull();
    now = 15 * 60 * 1000;
    expect(limiter.reserve('driver@example.com')).not.toBeNull();
  });

  it('clears the account budget after successful password verification', () => {
    const limiter = new LoginAttemptLimiter();
    for (let i = 0; i < 4; i++) limiter.reserve('driver@example.com');
    const ticket = limiter.reserve('driver@example.com');
    expect(ticket).not.toBeNull();
    if (ticket) limiter.succeeded(ticket);
    expect(limiter.reserve('driver@example.com')).not.toBeNull();
  });

  it('requires eight-character new passwords and avoids bcrypt byte truncation', () => {
    expect(passwordPolicyError('Ab7!xyZ')).not.toBeNull();
    expect(passwordPolicyError('Ab7!xyZ9')).toBeNull();
    expect(passwordPolicyError('12345678')).not.toBeNull();
    expect(passwordPolicyError('password1')).not.toBeNull();
    expect(passwordPolicyError('123456789012345')).not.toBeNull();
    expect(passwordPolicyError('я'.repeat(40))).not.toBeNull();
    expect(passwordPolicyError('river-copper-lantern-42')).toBeNull();
  });

  it('rejects untrusted browser origins for cookie-changing auth requests', () => {
    const trusted = ['https://usd-russia.ru', 'https://app.usd-russia.ru'];
    expect(permitsAuthOrigin('POST', '/AUTH/LOGIN/', 'https://evil.example', 'cross-site', trusted)).toBe(false);
    expect(permitsAuthOrigin('POST', '/auth/refresh', 'https://usd-russia.ru', 'same-site', trusted)).toBe(true);
    expect(permitsAuthOrigin('POST', '/auth/logout', undefined, 'cross-site', trusted)).toBe(false);
    expect(permitsAuthOrigin('POST', '/auth/login', undefined, undefined, trusted)).toBe(true);
    expect(permitsAuthOrigin('POST', '/auth/login', 'null', 'cross-site', trusted)).toBe(false);
    expect(permitsAuthOrigin('GET', '/auth/build-info', 'https://evil.example', 'cross-site', trusted)).toBe(true);
  });
});
