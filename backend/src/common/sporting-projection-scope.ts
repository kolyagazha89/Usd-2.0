import type { Prisma } from '../generated/prisma/client';
import { russianResultWhere, russianStageWhere } from './sporting-scope';

/** A record must have a proven Russian source and no contradictory foreign link.
 * Report readers with an explicitly scoped season can separately retain legacy
 * unattributed records (the historical report contract). */
export function russianRecordProjectionWhere(): Prisma.RecordWhereInput {
  return {AND: [
    {OR: [{seriesCode: 'RU'}, {seriesCode: null}]},
    {OR: [{resultId: null}, {result: russianResultWhere()}]},
    {OR: [{stageId: null}, {stage: russianStageWhere()}]},
    {OR: [{result: russianResultWhere()}, {stage: russianStageWhere()}]},
  ]};
}
