export function rubAmount(minor: number): string {
  if (!Number.isSafeInteger(minor) || minor <= 0) throw new RangeError('Expected positive integer kopecks');
  return `${Math.floor(minor / 100)}.${String(minor % 100).padStart(2, '0')}`;
}
