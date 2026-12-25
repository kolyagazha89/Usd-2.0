export { isBassRaceClass as isRecordClassExcluded } from '../common/bassrace-class';

export function recordClassVisibility(catalogs: unknown): Record<string, unknown> {
  const visibility = catalogs && typeof catalogs === 'object'
    ? (catalogs as {recordVisibility?: unknown}).recordVisibility : null;
  return visibility && typeof visibility === 'object' ? visibility as Record<string, unknown> : {};
}
