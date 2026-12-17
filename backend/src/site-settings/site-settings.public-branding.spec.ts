import { jest } from '@jest/globals';
import { SiteSettingsController } from './site-settings.controller';
import { SiteSettingsService } from './site-settings.service';

describe('account logo projection', () => {
  const read = jest.fn<(...args: unknown[]) => Promise<unknown>>();
  const service = new SiteSettingsService({ siteSettings: { findUnique: read } } as any);
  const controller = new SiteSettingsController(service, {} as any);

  beforeEach(() => { read.mockReset(); });

  it.each([null, {}, { branding: null }, { branding: [] }, { branding: { logoUrl: '  ' } },
    { branding: { logoUrl: { unexpected: 'do not expose' } } }])('reports no configured logo for %j', async row => {
    read.mockResolvedValue(row);
    await expect(controller.getPublicBranding()).resolves.toStrictEqual({ logoUrl: null });
    expect(read).toHaveBeenCalledWith({ where: { id: 'default' }, select: { branding: true } });
  });

  it('only returns the explicit logo, preserving upload paths and excluding other settings', async () => {
    const logoUrl = '/media/public/SITE_ASSET/branding-logoUrl';
    read.mockResolvedValue({ branding: { logoUrl, siteName: 'USD', extra: 'internal' }, news: [{ body: 'draft' }] });
    await expect(controller.getPublicBranding()).resolves.toStrictEqual({ logoUrl });
  });

  it('rewrites legacy media in the same way as other public branding reads', async () => {
    const previous = process.env.API_PUBLIC_URL;
    process.env.API_PUBLIC_URL = 'https://api.usd-russia.ru';
    try {
      const suffix = '/media/public-file/SITE_ASSET/branding-logoUrl?v=3';
      read.mockResolvedValue({ branding: { logoUrl: 'https://usd-api-production.up.railway.app' + suffix } });
      await expect(controller.getPublicBranding()).resolves.toStrictEqual({ logoUrl: process.env.API_PUBLIC_URL + suffix });
    } finally {
      if (previous === undefined) delete process.env.API_PUBLIC_URL;
      else process.env.API_PUBLIC_URL = previous;
    }
  });
});
