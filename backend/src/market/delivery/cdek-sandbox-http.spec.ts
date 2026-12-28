import { jest } from '@jest/globals';
import { boundedJson, sandboxTokenSource } from './cdek-sandbox-http';
it('only requests test-host form grants and coalesces them until renewal', async () => {
  let now = 1000;
  const http = jest.fn<typeof fetch>().mockImplementation(async () =>
    Response.json({
      token_type: 'bearer',
      access_token: 'synthetic',
      expires_in: 60,
    }),
  );
  const token = sandboxTokenSource('sandbox', 'test-secret', http, () => now);
  expect(await Promise.all([token(), token()])).toEqual([
    'synthetic',
    'synthetic',
  ]);
  expect(await token()).toBe('synthetic');
  expect(http).toHaveBeenCalledTimes(1);
  const [url, req] = http.mock.calls[0];
  expect(url).toBe('https://api.edu.cdek.ru/v2/oauth/token');
  expect(req?.redirect).toBe('error');
  expect(String(req?.body)).toBe(
    'grant_type=client_credentials&client_id=sandbox&client_secret=test-secret',
  );
  now = 31_000;
  await token();
  expect(http).toHaveBeenCalledTimes(2);
});
it('does not retain an invalid grant or expose provider error body', async () => {
  const http = jest
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ error: 'secret-provider-text' }))
    .mockResolvedValueOnce(
      Response.json({
        token_type: 'bearer',
        access_token: 'success',
        expires_in: 60,
      }),
    );
  const token = sandboxTokenSource('sandbox', 'test-secret', http);
  await expect(token()).rejects.toThrow('INVALID_RESPONSE');
  await expect(token()).resolves.toBe('success');
});
it('bounds chunked responses independently of declared length', async () => {
  const content = new ReadableStream<Uint8Array>({
    start(ctrl) {
      ctrl.enqueue(new Uint8Array(800));
      ctrl.enqueue(new Uint8Array(800));
      ctrl.close();
    },
  });
  await expect(boundedJson(new Response(content), 1024)).rejects.toThrow(
    'INVALID_RESPONSE',
  );
});
