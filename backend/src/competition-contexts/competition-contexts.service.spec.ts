import { jest } from '@jest/globals';
import { ServiceUnavailableException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';
import { CompetitionContextsService } from './competition-contexts.service';

describe('CompetitionContextsService foundation-only public contract', () => {
  const country = { code:'RU', name:'Россия', currencyCode:'RUB', locales:['ru-RU'], isEnabled:true };
  const series = { code:'RU', name:'USD Россия', kind:'NATIONAL', countryCode:'RU', isEnabled:true, country };
  function setup(row: unknown = series) {
    const findUnique = jest.fn().mockResolvedValue(row as never);
    const prisma = { competitionSeries: { findUnique } };
    return { findUnique, service:new CompetitionContextsService(prisma as unknown as PrismaService) };
  }

  it('only advertises the confirmed legacy Russian scope, not a feature-ready country switch', async () => {
    const {service, findUnique} = setup();
    await expect(service.publicCatalog()).resolves.toEqual({
      version:1, capability:'FOUNDATION_ONLY', defaultScope:'RU',
      scopes:[{code:'RU', label:'USD Россия', kind:'NATIONAL', countryCode:'RU'}],
      countries:[{code:'RU', label:'Россия', currencyCode:'RUB', locales:['ru-RU']}],
    });
    expect(findUnique).toHaveBeenCalledWith({where:{code:'RU'},include:{country:true}});
  });

  it.each([null, {...series,isEnabled:false}, {...series,country:{...country,isEnabled:false}},
    {...series,country:null}, {...series,kind:'INTERNATIONAL'}, {...series,countryCode:'KZ'}])(
    'fails closed for missing or inconsistent Russian foundation', async row => {
      const {service}=setup(row);
      await expect(service.publicCatalog()).rejects.toBeInstanceOf(ServiceUnavailableException);
    },
  );
});
