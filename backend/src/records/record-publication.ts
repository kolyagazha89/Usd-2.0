type RecordClass = {code?: unknown; name?: unknown; direction?: {name?: unknown} | null};

export function isRecordClassExcluded(classItem?: RecordClass | null): boolean {
  const normalize = (value: unknown) => String(value ?? '').trim().toLocaleUpperCase('ru-RU').replace(/[\s_-]/g, '');
  return [classItem?.direction?.name, classItem?.code, classItem?.name]
    .some(value => normalize(value).includes('BASSRACE'));
}

export function recordClassVisibility(catalogs: unknown): Record<string, unknown> {
  const visibility = catalogs && typeof catalogs === 'object'
    ? (catalogs as {recordVisibility?: unknown}).recordVisibility : null;
  return visibility && typeof visibility === 'object' ? visibility as Record<string, unknown> : {};
}
