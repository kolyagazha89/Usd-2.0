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
  it('shares a bounded lower quota across public performance routes, not other reads', () => {
    const middleware=new SecurityMiddleware();
    const next=jest.fn(),ip='203.0.113.31';
    for(let i=0;i<30;i++){
      const path=i%2?'/Competition-Contexts/Public/Performance-V1/Records/':'/competition-contexts/public/performance-v1/results';
      const response=createResponse();middleware.use(createRequest(ip,path),response,next);
      expect(response.headers.get('X-RateLimit-Limit')).toBe(30);
      expect(response.headers.get('Cache-Control')).toContain('no-store');
    }
    const limited=createResponse();middleware.use(createRequest(ip,'/competition-contexts/public/performance-v1/records'),limited,next);
    expect(limited.status).toHaveBeenCalledWith(429);
    expect(limited.headers.get('Retry-After')).toBeGreaterThan(0);
    const ordinary=createResponse();middleware.use(createRequest(ip,'/records/current'),ordinary,next);
    expect(ordinary.headers.get('X-RateLimit-Limit')).toBe(180);
    const other=createResponse();middleware.use(createRequest('203.0.113.32','/competition-contexts/public/performance-v1/records'),other,next);
    expect(other.headers.get('X-RateLimit-Remaining')).toBe(29);
    expect(next).toHaveBeenCalledTimes(32);
  });

  it('gives the new calendar its own bounded quota without consuming performance budget',()=>{
    const middleware=new SecurityMiddleware(),next=jest.fn(),ip='203.0.113.33';
    for(let i=0;i<60;i++)middleware.use(createRequest(ip,i%2?'/competition-contexts/public/calendar-v1/catalog':'/Competition-Contexts/Public/Calendar-V1/Stages/'),createResponse(),next);
    const limited=createResponse();middleware.use(createRequest(ip,'/competition-contexts/public/calendar-v1/seasons'),limited,next);
    expect(limited.status).toHaveBeenCalledWith(429);
    const performance=createResponse();middleware.use(createRequest(ip,'/competition-contexts/public/performance-v1/results'),performance,next);
    expect(performance.headers.get('X-RateLimit-Limit')).toBe(30);
    expect(next).toHaveBeenCalledTimes(61);
  });

});
