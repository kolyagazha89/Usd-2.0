/** Browser CSRF boundary for the three endpoints that set/use auth cookies.
 * Explicitly trusted origins only. Non-browser clients that do not send
 * browser metadata can still authenticate; CORS alone is not a CSRF check. */
export function permitsAuthOrigin(
  method: string, path: string, origin: string | undefined,
  fetchSite: string | undefined, trustedOrigins: readonly string[],
): boolean {
  const normalized = path.toLowerCase().replace(/\/+$/, '');
  if (method.toUpperCase() !== 'POST' || !['/auth/login', '/auth/refresh', '/auth/logout'].includes(normalized)) return true;
  if (origin !== undefined) return trustedOrigins.includes(origin);
  return fetchSite === undefined;
}
