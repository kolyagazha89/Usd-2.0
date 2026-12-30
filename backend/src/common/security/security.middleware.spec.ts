import { jest } from '@jest/globals';
import { withApprovedUsdApexOrigin } from './public-origin-policy';
import { SecurityMiddleware } from './security.middleware';

describe('SecurityMiddleware', () => {
  const createResponse = () => {
    const headers = new Map<string, string | number>();
    return {
      setHeader: jest.fn((name: string, value: string | number) => {
        headers.set(name, value);
      }),
      vary: jest.fn().mockReturnThis(),
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
      headers,
    } as any;
  };

  const createRequest = (ip: string, path = '/api') =>
    ({
      ip,
      socket: { remoteAddress: ip },
      path,
      originalUrl: path,
    }) as any;

  it('prevents caching private requests, including mixed-case routes', () => {
    const middleware = new SecurityMiddleware();
    for (const path of ['/AUTH/me/', '/Admin/users', '/participants/me']) {
      const response = createResponse();
      const request = createRequest('192.0.2.1', path);
      if (path === '/participants/me') request.headers = { authorization: 'Bearer synthetic' };
      middleware.use(request, response, jest.fn());
      expect(response.headers.get('Cache-Control')).toContain('no-store');
    }
  });

  it('only exposes public settings wait time to the exact approved site, without changing budgets', () => {
    const site = 'https://app.usd-russia.ru';
    const apex = 'https://usd-russia.ru';
    const middleware = new SecurityMiddleware(withApprovedUsdApexOrigin([site], true));
    const seen = jest.fn();
    const request = (origin?:string, method='GET', path='/site-settings/public') => ({
      ...createRequest('203.0.113.15', path),
      method, headers: { origin },
    });

    for (let i=0; i<180; ++i) middleware.use(request(site), createResponse(), seen);
    expect(seen).toHaveBeenCalledTimes(180);
    for (const origin of [site, apex]) {
      const response = createResponse();
      middleware.use(request(origin), response, seen);
      expect(response.status).toHaveBeenCalledWith(429);
      expect(response.headers.get('Retry-After')).toBeGreaterThan(0);
      expect(response.headers.get('Retry-After')).toBeLessThanOrEqual(60);
      expect(response.vary).toHaveBeenCalledWith('Origin');
      expect(response.headers.get('Access-Control-Allow-Origin')).toBe(origin);
      expect(response.headers.get('Access-Control-Allow-Credentials')).toBe('true');
      expect(response.headers.get('Access-Control-Expose-Headers')).toBe('Retry-After');
    }
    for (const input of [
      request(undefined), request('null'), request('*'), request('https://market.usd-russia.ru'),
      request('https://example.invalid'), request(site, 'OPTIONS'), request(site, 'POST'),
      request(site, 'GET', '/records/current'), request(site, 'GET', '/market/orders/me'),
    ]) {
      const response = createResponse();
      middleware.use(input, response, seen);
      expect(response.status).toHaveBeenCalledWith(429);
      expect(response.headers.get('Retry-After')).toBeGreaterThan(0);
      expect(response.headers.has('Access-Control-Allow-Origin')).toBe(false);
      expect(response.headers.has('Access-Control-Allow-Credentials')).toBe(false);
      expect(response.headers.has('Access-Control-Expose-Headers')).toBe(false);
    }
    expect(seen).toHaveBeenCalledTimes(180);
  });

  it('limits repeated requests from one client', () => {
    const middleware = new SecurityMiddleware();
    const next = jest.fn();

    for (let i = 0; i < 180; i += 1) {
      middleware.use(createRequest('203.0.113.10'), createResponse(), next);
    }

    const response = createResponse();
    middleware.use(
      createRequest('203.0.113.10'),
      response,
      next,
    );

    expect(response.status).toHaveBeenCalledWith(429);
    expect(response.json).toHaveBeenCalled();
    expect(response.headers.get('Retry-After')).toBeTruthy();
  });

  it('uses a stricter window for authentication endpoints', () => {
    const middleware = new SecurityMiddleware();
    const next = jest.fn();

    for (let i = 0; i < 60; i += 1) {
      middleware.use(
        createRequest('203.0.113.11', '/auth/login'),
        createResponse(),
        next,
      );
    }

    const response = createResponse();
    middleware.use(
      createRequest('203.0.113.11', '/auth/login'),
      response,
      next,
    );

    expect(response.status).toHaveBeenCalledWith(429);
  });

  it('does not allow shared-venue refresh requests to consume the login budget', () => {
    const middleware = new SecurityMiddleware();
    const next = jest.fn();
    for (let i = 0; i < 100; i += 1) {
      middleware.use(createRequest('203.0.113.12','/auth/refresh'),createResponse(),next);
    }
    const response = createResponse();
    middleware.use(createRequest('203.0.113.12','/auth/login'),response,next);
    expect(response.status).not.toHaveBeenCalledWith(429);
  });

  it.each(['/AUTH/LOGIN', '/auth/login/', '/Auth/Login/'])(
    'shares the login budget with the Express route variant %s',
    (path) => {
      const middleware = new SecurityMiddleware();
      const next = jest.fn();
      for (let i = 0; i < 60; i += 1) {
        middleware.use(createRequest('203.0.113.13', '/auth/login'), createResponse(), next);
      }
      const response = createResponse();
      middleware.use(createRequest('203.0.113.13', path), response, next);
      expect(response.status).toHaveBeenCalledWith(429);
    },
  );

  it('applies the recovery quota to mixed-case routes with a trailing slash', () => {
    const middleware = new SecurityMiddleware();
    const next = jest.fn();
    for (let i = 0; i < 60; i += 1) {
      middleware.use(createRequest('203.0.113.14', '/AUTH/FORGOT-PASSWORD/'), createResponse(), next);
    }
    const response = createResponse();
    middleware.use(createRequest('203.0.113.14', '/auth/reset-password'), response, next);
    expect(response.status).toHaveBeenCalledWith(429);
  });
  it('reserves the general operations quota when 15 live spectators behind one NAT poll every five seconds', () => {
    const middleware = new SecurityMiddleware();
    const ip = '192.0.2.1';
    const next = jest.fn();
    const request = (path: string, method = 'GET') => ({
      ...createRequest(ip, path), method,
    });
    // 15 spectators × 12 requests/minute reaches the exact existing limit.
    for (let poll = 0; poll < 12; ++poll) {
      for (let spectator = 0; spectator < 15; ++spectator) {
        middleware.use(request('/results/stage/stage-one'), createResponse(), next);
      }
    }
    const limited = createResponse();
    middleware.use(request('/results/stage/stage-two'), limited, next);
    expect(limited.status).toHaveBeenCalledWith(429);
    expect(limited.headers.get('Retry-After')).toBeTruthy();
    for (const path of ['/results', '/registrations']) {
      const response = createResponse();
      middleware.use({...request(path, 'POST'), headers: {authorization: 'Bearer synthetic'}}, response, next);
      expect(response.status).not.toHaveBeenCalled();
      expect(response.headers.get('X-RateLimit-Limit')).toBe(180);
    }
    expect(next).toHaveBeenCalledTimes(182);
  });

  it('uses one bounded live-read bucket across stage ids, route spellings, and implicit HEAD requests', () => {
    const middleware = new SecurityMiddleware();
    const ip = '192.0.2.2';
    const next = jest.fn();
    const request = (path: string, method = 'GET') => ({
      ...createRequest(ip, path), method, originalUrl: path + '?screen=one',
    });
    for (let i = 0; i < 180; ++i) middleware.use(request('/results/stage/stage-one'), createResponse(), next);
    for (const [path, method] of [
      ['/results/stage/stage-two', 'GET'],
      ['/RESULTS/STAGE/stage-one/', 'GET'],
      ['/results/stage/stage-one', 'HEAD'],
      ['/results/venue-live', 'GET'],
    ]) {
      const response = createResponse();
      middleware.use(request(path, method), response, next);
      expect(response.status).toHaveBeenCalledWith(429);
    }
    const anotherIp = createResponse();
    middleware.use({...request('/results/stage/stage-one'), ip: '192.0.2.3'}, anotherIp, next);
    expect(anotherIp.status).not.toHaveBeenCalled();
  });

  it('does not exempt arbitrary reads, writes, or bearer headers from the existing global budget', () => {
    const middleware = new SecurityMiddleware();
    const ip = '192.0.2.4';
    const next = jest.fn();
    const request = (path: string, method = 'GET') => ({
      ...createRequest(ip, path), method, headers: {authorization: 'Bearer unverified'},
    });
    for (let i = 0; i < 180; ++i) middleware.use(request('/records/current'), createResponse(), next);
    for (const [path, method] of [
      ['/results/stage/stage-one', 'POST'],
      ['/results/venue-live', 'PATCH'],
      ['/results/stage/stage-one/extra', 'GET'],
      ['/results/admin/stage/stage-one', 'GET'],
      ['/results/registration/reg-one', 'GET'],
      ['/results/season-board', 'GET'],
      ['/results', 'POST'],
    ]) {
      const response = createResponse();
      middleware.use(request(path, method), response, next);
      expect(response.status).toHaveBeenCalledWith(429);
    }
    const live = createResponse();
    middleware.use(request('/results/stage/stage-one'), live, next);
    expect(live.status).not.toHaveBeenCalled();
    const login = createResponse();
    middleware.use(request('/auth/login', 'POST'), login, next);
    expect(login.status).not.toHaveBeenCalled();
  });

});
