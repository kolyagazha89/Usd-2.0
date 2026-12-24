type CompetitionClassLabel = {code?: unknown; name?: unknown; direction?: {name?: unknown} | null};

/** Imported BassRace classes can retain a generic direction; do not identify
 * them by a numeric range, which is not unique to this discipline. */
export function isBassRaceClass(cls?: CompetitionClassLabel | null): boolean {
  return [cls?.direction?.name, cls?.code, cls?.name].some(label =>
    // Keep boundaries around the discipline itself. A compacted substring
    // would mistake "Bass Racer" / "Бас-рейсер" and "NotBassRace" for it.
    // The following token may start with a numeric class limit (BassRace129.9).
    typeof label === 'string' && /(?:^|[^\p{L}\p{N}])(?:bass[^\p{L}\p{N}]*race|басс?[^\p{L}\p{N}]*рейс)(?!\p{L})/iu.test(label),
  );
}
