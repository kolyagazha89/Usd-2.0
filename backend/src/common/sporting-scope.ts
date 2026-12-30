import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';

// This phase introduces isolation, not activation. Database flags alone must
// never expose another series before all dependent readers and writers migrate.
export function requireRussianSportScope(query?: unknown, body?: unknown): 'RU' {
  if (query !== undefined && body !== undefined) {
    throw new BadRequestException({ code: 'SPORT_SCOPE_INVALID', message: 'Укажите спортивную серию только один раз' });
  }
  const value = query === undefined ? body : query;
  if (value === undefined || value === 'RU') return 'RU';
  if (value === 'KZ' || value === 'INT') {
    throw new NotFoundException({ code: 'SPORT_SCOPE_UNAVAILABLE', message: 'Спортивная серия пока недоступна' });
  }
  throw new BadRequestException({ code: 'SPORT_SCOPE_INVALID', message: 'Неверная спортивная серия' });
}

/** Reject ambiguous query syntax under both simple and extended Express parsers. */
export function sportScopeFromQuery(query: Record<string, unknown> = {}): unknown {
  if (Object.keys(query).some(key => key !== 'scope' && /^scope(?:$|\[|\.)/i.test(key))) {
    throw new BadRequestException({ code: 'SPORT_SCOPE_INVALID', message: 'Неверный параметр спортивной серии' });
  }
  return query.scope;
}

export function russianSeasonWhere(): Prisma.SeasonWhereInput {
  return { OR: [{ seriesCode: 'RU' }, { seriesCode: null }] };
}

export function russianStageWhere(): Prisma.StageWhereInput {
  return { season: russianSeasonWhere() };
}

export function russianRegistrationWhere(): Prisma.RegistrationWhereInput {
  return { stage: russianStageWhere() };
}

export function russianRegistrationClassWhere(): Prisma.RegistrationClassWhereInput {
  return {
    registration:russianRegistrationWhere(),
    number:{stage:russianStageWhere(),registration:russianRegistrationWhere()},
  };
}

export function russianResultWhere(): Prisma.ResultWhereInput {
  return { registration: russianRegistrationWhere(), registrationClass:russianRegistrationClassWhere() };
}
