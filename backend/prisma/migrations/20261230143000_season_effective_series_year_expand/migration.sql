-- Expand-only key. Legacy NULL is treated as Russian until provenance is
-- explicitly reconciled. The current global Season_year_key stays in place.
-- Prisma cannot express this PostgreSQL expression index; manage by migration.
CREATE UNIQUE INDEX "Season_effectiveSeries_year_key"
  ON "Season" (COALESCE("seriesCode", 'RU'), "year");
