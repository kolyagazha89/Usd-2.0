import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class CompetitionContextsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Expand-only capability. Deliberately never advertises an enabled new
   * sporting scope until all scoped readers, writers and offline contracts
   * have been migrated. In particular these rows are not the feature gate
   * for the country switch or public country-specific results.
   */
  async publicCatalog() {
    const series = await this.prisma.competitionSeries.findUnique({
      where: { code: 'RU' },
      include: { country: true },
    });
    const country = series?.country;
    if (!series?.isEnabled || series.kind !== 'NATIONAL' || series.countryCode !== 'RU' ||
        !country?.isEnabled || country.code !== 'RU' || country.currencyCode !== 'RUB') {
      throw new ServiceUnavailableException('Спортивный контекст временно недоступен');
    }
    return {
      version: 1,
      capability: 'FOUNDATION_ONLY' as const,
      defaultScope: 'RU' as const,
      scopes: [{ code: series.code, label: series.name, kind: series.kind, countryCode: country.code }],
      countries: [{ code: country.code, label: country.name, currencyCode: country.currencyCode, locales: country.locales }],
    };
  }
}
