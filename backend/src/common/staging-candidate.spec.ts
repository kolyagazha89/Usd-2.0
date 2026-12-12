import { assertSyntheticCandidate, SYNTHETIC_ORIGIN } from './staging-candidate';

const syntheticEnv = (): NodeJS.ProcessEnv => ({
  NODE_ENV: 'production',
  USD_SYNTHETIC_CANDIDATE: 'true',
  FRONTEND_URL: 'https://usd-staging.invalid',
  API_PUBLIC_URL: 'https://usd-staging.invalid/__staging_api',
  PUBLIC_API_URL: 'https://usd-staging.invalid/__staging_api',
  CORS_ORIGINS: 'https://usd-staging.invalid',
  CSRF_TRUSTED_ORIGINS: 'https://usd-staging.invalid',
  DATABASE_URL: 'postgresql://usd_candidate:private-secret@stage-db:5432/usd_candidate?schema=public',
  AUTH_COOKIE_NAME: 'usd_candidate_refresh',
  AUTH_COOKIE_SECURE: 'true',
  JWT_ISSUER: 'usd-candidate-api',
  JWT_AUDIENCE: 'usd-candidate-client',
  S3_ENDPOINT: 'http://stage-storage:9000',
  S3_BUCKET: 'usd-candidate-media',
  S3_FORCE_PATH_STYLE: 'true',
  PUSH_ENABLED: 'false',
  MAIL_PROVIDER: 'smtp',
  MAIL_ACCOUNT_ONLY: 'true',
  SMTP_EGRESS_ALLOWED: 'false',
  MAIL_CRITICAL_STAGE_NOTICES_ENABLED: 'false',
});

describe('synthetic candidate API startup policy', () => {
  it('accepts only the independent predefined candidate runtime', () => {
    expect(SYNTHETIC_ORIGIN).toBe('https://usd-staging.invalid');
    expect(assertSyntheticCandidate(syntheticEnv())).toBe(true);
    expect(assertSyntheticCandidate({NODE_ENV: 'production'})).toBe(false);
  });

  it.each([
    ['NODE_ENV', 'development'], ['USD_VENUE_LAN_MODE', 'true'],
    ['FRONTEND_URL', 'https://app.usd-russia.ru'], ['CORS_ORIGINS', 'https://usd-staging.invalid,https://usd-russia.ru'],
    ['CSRF_TRUSTED_ORIGINS', '*'], ['PUBLIC_API_URL', 'https://api.usd-russia.ru'],
    ['DATABASE_URL', 'postgresql://usd_candidate:secret@stage-db:5432/usd_candidate?schema=another'],
    ['DATABASE_URL', 'postgresql://usd_candidate:secret@db:5432/usd_candidate?schema=public'],
    ['DATABASE_URL', 'postgresql://root:secret@stage-db:5432/usd_candidate?schema=public'],
    ['DATABASE_URL', 'postgresql://usd_candidate:secret@stage-db:5432/usd_candidate?schema=public&host=remote'],
    ['S3_ENDPOINT', 'https://storage.example'], ['S3_BUCKET', 'usd-media'],
    ['AUTH_COOKIE_NAME', 'usd_refresh_token'], ['AUTH_COOKIE_SECURE', 'false'],
    ['PUSH_ENABLED', 'true'], ['SMTP_EGRESS_ALLOWED', 'true'], ['MAIL_CRITICAL_STAGE_NOTICES_ENABLED', 'true'],
    ['SMTP_HOST', 'smtp.example'], ['GOOGLE_CLIENT_SECRET', 'hidden-marker'], ['VENUE_SIGNING_PRIVATE_KEY', 'private'],
  ])('refuses an unsafe %s override without echoing its value', (name, value) => {
    try {
      assertSyntheticCandidate({...syntheticEnv(), [name]: value});
      throw new Error('test expected rejection');
    } catch (error) {
      expect((error as Error).message).toMatch(/^USD synthetic candidate refused: /);
      if (value.length > 8) expect((error as Error).message).not.toContain(value);
    }
  });
});
