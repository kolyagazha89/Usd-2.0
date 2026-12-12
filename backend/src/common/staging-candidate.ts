/** Internal CI fixture, not a configurable production or tester host. */
export const SYNTHETIC_ORIGIN = 'https://usd-staging.invalid';
export const SYNTHETIC_API = SYNTHETIC_ORIGIN + '/__staging_api';

const policy: Readonly<Record<string, string>> = {
  NODE_ENV: 'production',
  FRONTEND_URL: SYNTHETIC_ORIGIN,
  API_PUBLIC_URL: SYNTHETIC_API,
  PUBLIC_API_URL: SYNTHETIC_API,
  CORS_ORIGINS: SYNTHETIC_ORIGIN,
  CSRF_TRUSTED_ORIGINS: SYNTHETIC_ORIGIN,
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
};
const forbidden = /^(?:GMAIL_|GOOGLE_|RESEND_|PUSH_VAPID_|SMTP_(?!EGRESS_ALLOWED$)|VENUE_)/;

function refuse(reason: string): never {
  // No raw configuration, credentials or URLs in error messages.
  throw new Error('USD synthetic candidate refused: ' + reason);
}

export function assertSyntheticCandidate(env: NodeJS.ProcessEnv): boolean {
  if (env.USD_SYNTHETIC_CANDIDATE !== 'true') return false;
  for (const [name, expected] of Object.entries(policy)) {
    if (env[name] !== expected) refuse(name);
  }
  if (env.USD_VENUE_LAN_MODE === 'true' || Object.keys(env).some(name => forbidden.test(name) && env[name])) {
    refuse('external or venue integration is configured');
  }

  let database: URL;
  try {
    database = new URL(env.DATABASE_URL ?? '');
  } catch {
    return refuse('DATABASE_URL');
  }
  if (database.protocol !== 'postgresql:' || database.hostname !== 'stage-db' ||
      database.port !== '5432' || database.username !== 'usd_candidate' || !database.password ||
      database.pathname !== '/usd_candidate' || database.search !== '?schema=public' || database.hash) {
    refuse('DATABASE_URL');
  }
  return true;
}
