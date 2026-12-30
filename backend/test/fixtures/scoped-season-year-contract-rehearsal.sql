-- CONTRACT CANDIDATE. Independently reviewed maintenance deployment only:
-- foreign season writes stay OFF until the rollback window has closed.
-- A single DO statement is atomic even when the migration runner does not
-- automatically wrap migrations in a transaction. No data rewrite or CASCADE.
DO $season_year_contract$
DECLARE
  target oid;
  schema_name text := pg_catalog.current_schema();
  year_att smallint;
  id_att smallint;
  normalized_count integer := 0;
  old_count integer := 0;
  primary_count integer := 0;
  legacy_count integer := 0;
  entry record;
  timeout_ms integer;
  duplicate_seasons boolean;
BEGIN
  -- Fail closed unless the runner already bounded this statement before
  -- PostgreSQL started executing it. SET inside DO would not retroactively
  -- arm a timeout for the current statement. The unit is ms in PostgreSQL.
  SELECT setting::integer INTO STRICT timeout_ms
    FROM pg_catalog.pg_settings WHERE name='statement_timeout' AND unit='ms';
  IF timeout_ms<=0 OR timeout_ms>30000 THEN
    RAISE EXCEPTION 'Season year contract: runner must set statement_timeout between 1ms and 30s before migration';
  END IF;
  IF schema_name IS NULL OR schema_name LIKE 'pg_%' OR schema_name='information_schema' THEN
    RAISE EXCEPTION 'Season year contract: ordinary application schema required';
  END IF;
  PERFORM pg_catalog.set_config('lock_timeout', '3s', true);
  -- Serialize evidence, duplicate checks and the drop with all Season DML
  -- and schema changes. An unavailable lock is a migration failure, not retry.
  EXECUTE pg_catalog.format('LOCK TABLE %I."Season" IN ACCESS EXCLUSIVE MODE', schema_name);
  SELECT c.oid INTO STRICT target FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname=schema_name AND c.relname='Season' AND c.relkind='r';
  SELECT attnum INTO STRICT year_att FROM pg_catalog.pg_attribute WHERE attrelid=target AND attname='year' AND NOT attisdropped AND attnotnull;
  SELECT attnum INTO STRICT id_att FROM pg_catalog.pg_attribute WHERE attrelid=target AND attname='id' AND NOT attisdropped AND attnotnull;

  FOR entry IN
    SELECT i.relname AS name, am.amname AS method, x.*, pg_catalog.pg_get_indexdef(x.indexrelid) AS definition,
      pg_catalog.pg_get_indexdef(x.indexrelid,1,true) AS key1,
      CASE WHEN x.indnkeyatts>1 THEN pg_catalog.pg_get_indexdef(x.indexrelid,2,true) END AS key2,
      pg_catalog.pg_get_expr(x.indexprs,x.indrelid,true) AS expression
    FROM pg_catalog.pg_index x JOIN pg_catalog.pg_class i ON i.oid=x.indexrelid JOIN pg_catalog.pg_am am ON am.oid=i.relam
    WHERE x.indrelid=target AND (x.indisunique OR i.relname IN ('Season_year_key','Season_effectiveSeries_year_key'))
  LOOP
    IF (entry.indisunique AND entry.indimmediate AND NOT entry.indisexclusion AND entry.indislive AND entry.indisvalid AND entry.indisready AND entry.method='btree'
       AND entry.indpred IS NULL AND entry.indnatts=entry.indnkeyatts AND NOT entry.indnullsnotdistinct) IS NOT TRUE THEN
      RAISE EXCEPTION 'Season year contract: unexpected unique index structure: %', entry.name;
    END IF;
    IF entry.name='Season_effectiveSeries_year_key' THEN
      IF (NOT entry.indisprimary AND entry.indnkeyatts=2 AND entry.indkey[0]=0 AND entry.indkey[1]=year_att
         AND entry.key1='COALESCE("seriesCode", ''RU''::character varying)' AND entry.key2='year'
         AND entry.expression='COALESCE("seriesCode", ''RU''::character varying)'
         AND entry.definition LIKE '% USING btree (COALESCE("seriesCode", ''RU''::character varying), year)') IS NOT TRUE THEN
        RAISE EXCEPTION 'Season year contract: normalized unique index does not match';
      END IF;
      normalized_count := normalized_count+1;
    ELSIF entry.name='Season_year_key' THEN
      IF (NOT entry.indisprimary AND entry.indnkeyatts=1 AND entry.indkey[0]=year_att
         AND entry.indexprs IS NULL AND entry.definition LIKE '% USING btree (year)') IS NOT TRUE THEN
        RAISE EXCEPTION 'Season year contract: old unique index does not match';
      END IF;
      old_count := old_count+1;
    ELSIF entry.name='Season_pkey' AND entry.indisprimary AND entry.indnkeyatts=1
       AND entry.indkey[0]=id_att AND entry.indexprs IS NULL AND entry.definition LIKE '% USING btree (id)' THEN
      primary_count := primary_count+1;
    ELSIF entry.name='Season_legacyId_key' AND NOT entry.indisprimary AND entry.indnkeyatts=1
       AND entry.indexprs IS NULL AND entry.definition LIKE '% USING btree ("legacyId")' THEN
      legacy_count := legacy_count+1;
    ELSE
      RAISE EXCEPTION 'Season year contract: unknown unique index %', entry.name;
    END IF;
  END LOOP;
  IF normalized_count<>1 OR old_count<>1 OR primary_count<>1 OR legacy_count<>1 THEN
    RAISE EXCEPTION 'Season year contract: exact old and normalized indexes required';
  END IF;
  IF EXISTS(SELECT 1 FROM pg_catalog.pg_constraint WHERE contype='f' AND confrelid=target
    AND confkey IS DISTINCT FROM ARRAY[id_att]::smallint[]) THEN
    RAISE EXCEPTION 'Season year contract: foreign key references a non-id key';
  END IF;
  -- Use precisely the locked application's schema for both data scans.
  -- An identically named temporary relation must never influence evidence.
  EXECUTE pg_catalog.format(
    'SELECT EXISTS (SELECT 1 FROM %I."Season" GROUP BY COALESCE("seriesCode",''RU''),"year" HAVING count(*)>1)
      OR EXISTS (SELECT 1 FROM %I."Season" GROUP BY "year" HAVING count(*)>1)',
    schema_name, schema_name) INTO STRICT duplicate_seasons;
  IF duplicate_seasons THEN
    RAISE EXCEPTION 'Season year contract: duplicate seasons; no automatic reconciliation';
  END IF;
  EXECUTE pg_catalog.format('DROP INDEX %I."Season_year_key" RESTRICT', schema_name);
END
$season_year_contract$;
