import {discoverPublishedResults, type PublicResultStage} from './discover-results.ts';

type Stage = PublicResultStage & {season?: {year?: number}|null; name?: string};
const yearOf = (stage: Stage) => String(stage.season?.year ?? new Date(stage.date ?? '').getFullYear());

/** One source for the select options, direct links and automatic discovery.
 * A year with upcoming stages is a valid choice even without any protocols. */
export function protocolScope(stages: Stage[], params: URLSearchParams) {
  const visible = stages.filter(s => s.id && !s.isDeleted && (s.status==='PUBLISHED' || s.status==='COMPLETED'));
  const rawYear = params.get('season') || '';
  const season = /^\d{4}$/.test(rawYear) ? rawYear : '';
  const years = [...new Set([...visible.map(yearOf), season].filter(y => /^\d{4}$/.test(y)))].sort().reverse();
  const options = visible.filter(s => s.resultsPublishedAt && (!season || yearOf(s)===season))
    .sort((a,b) => (Date.parse(b.date ?? '')||0) - (Date.parse(a.date ?? '')||0) || a.id.localeCompare(b.id));
  const requested = params.get('stageId');
  const stageId = options.find(s => s.id===requested)?.id ?? '';
  // Never silently substitute another protocol for a missing shared stage.
  // If an explicit year conflicts with another year's selection, the year wins.
  const sharedStage = visible.find(s => s.id===requested);
  const conflict = season && sharedStage && yearOf(sharedStage)!==season;
  const unavailable = Boolean(requested && !stageId && !conflict && options.length);
  return {season, years, options, stageId, unavailable, cleared:requested===''};
}

export type ProtocolScope = ReturnType<typeof protocolScope>;

export async function readProtocol<T>(scope: ProtocolScope, read: (id:string)=>Promise<T[]>) {
  const {stageId, options, unavailable} = scope;
  if (scope.cleared || unavailable || !options.length) return {stageId:'', rows:[]};
  const load = async (id:string) => {
    try { return await read(id); }
    catch (error) {
      if ((error as {status?:number})?.status===404) return [];
      throw error;
    }
  };
  if (stageId) return {stageId, rows:await load(stageId)};
  const rows = new Map<string,T[]>();
  const outcome = await discoverPublishedResults(options, async id => {
    const data = await load(id);
    rows.set(id, data);
    return data;
  });
  if (outcome.failedIds.length) throw Error('Protocol unavailable');
  return {stageId:outcome.stageId ?? '', rows:rows.get(outcome.stageId ?? '') ?? []};
}

export function protocolQuery(params: URLSearchParams, groups: {key:string; direction:string}[]) {
  const next = new URLSearchParams(params);
  const direction = params.get('direction');
  if (!direction || !groups.some(g => g.direction===direction)) next.delete('direction');
  const key = params.get('class');
  if (!key || !groups.some(g => g.key===key && (!next.has('direction') || g.direction===direction))) next.delete('class');
  return next;
}
