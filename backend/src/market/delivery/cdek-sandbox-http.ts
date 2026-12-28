import { clean, DeliveryError, integer } from './delivery-contract';
export const CDEK_SANDBOX = 'https://api.edu.cdek.ru/v2';
/** Limit decompressed bytes, even if the response omits Content-Length or uses chunked transfer. */
export async function boundedJson(
  res: Response,
  maxBytes: number,
): Promise<unknown> {
  if (!res.ok) {
    await res.body?.cancel();
    throw new DeliveryError('UNAVAILABLE');
  }
  const reader = res.body?.getReader();
  if (!reader) throw new DeliveryError('INVALID_RESPONSE');
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const r = await reader.read();
      if (r.done) break;
      length += r.value.byteLength;
      if (length > maxBytes) {
        await reader.cancel();
        throw new DeliveryError('INVALID_RESPONSE');
      }
      chunks.push(r.value);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } finally {
    reader.releaseLock();
  }
}
/** Test credentials only. No endpoint override; no data is logged or persisted. Collapses concurrent grants. */
export function sandboxTokenSource(
  clientId: string,
  secret: string,
  http: typeof fetch = fetch,
  clock: () => number = Date.now,
): () => Promise<string> {
  if (!clean(clientId, 256) || !clean(secret, 1024))
    throw new DeliveryError('INPUT');
  let cache: { token: string; usableUntil: number } | undefined;
  let flight: Promise<string> | undefined;
  async function grant() {
    try {
      const start = clock();
      const body = await boundedJson(
        await http(`${CDEK_SANDBOX}/oauth/token`, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(6000),
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: new URLSearchParams({
            grant_type: 'client_credentials',
            client_id: clientId,
            client_secret: secret,
          }),
        }),
        32 * 1024,
      );
      if (
        !body ||
        typeof body !== 'object' ||
        !('access_token' in body) ||
        !clean(body.access_token, 8192) ||
        /\s/.test(body.access_token) ||
        !('token_type' in body) ||
        typeof body.token_type !== 'string' ||
        body.token_type.toLowerCase() !== 'bearer' ||
        !('expires_in' in body) ||
        !integer(body.expires_in, 1, 366 * 86400)
      )
        throw new DeliveryError('INVALID_RESPONSE');
      cache = {
        token: body.access_token,
        usableUntil: start + Math.max(0, body.expires_in - 30) * 1000,
      };
      return body.access_token;
    } catch (e) {
      if (e instanceof DeliveryError) throw e;
      throw new DeliveryError('UNAVAILABLE');
    }
  }
  return async () => {
    if (cache && clock() < cache.usableUntil) return cache.token;
    flight ??= grant().finally(() => {
      flight = undefined;
    });
    return flight;
  };
}
