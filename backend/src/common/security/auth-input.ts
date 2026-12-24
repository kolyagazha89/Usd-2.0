/** Validate the envelope before DTO conversion. Empty requests are valid
 * for session renewal and logout. Never choose between duplicate cookies. */
export function validAuthInput(
  path: string, body: unknown, cookie: string | undefined, cookieName: string,
): boolean {
  const route = path.toLowerCase().replace(/\/+$/, '');
  if (!route.startsWith('/auth/')) return true;
  if (body !== undefined && (body === null || typeof body !== 'object' || Array.isArray(body))) return false;
  if (!cookie || !['/auth/refresh', '/auth/logout'].includes(route)) return true;
  let seen = false;
  for (const pair of cookie.split(';')) {
    const i = pair.indexOf('=');
    if (i < 0 || pair.slice(0, i).trim() !== cookieName) continue;
    if (seen) return false;
    seen = true;
  }
  return true;
}
