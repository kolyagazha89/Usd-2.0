-- Experimental unmounted N-stage journal, no policy or activation.
CREATE TABLE "CountrySubsequentOfficialProtocolPublication" (
 "operationId" uuid PRIMARY KEY,
 "stageId" text NOT NULL UNIQUE REFERENCES "Stage"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 "seasonId" text NOT NULL,
 "countryCode" varchar(2) NOT NULL,
 "seriesCode" varchar(32) NOT NULL,
 ordinal integer NOT NULL CHECK(ordinal BETWEEN 3 AND 32),
 "priorOperationId" uuid NOT NULL UNIQUE,
 "priorReceiptDigest" char(64) NOT NULL CHECK("priorReceiptDigest"~'^[a-f0-9]{64}$'),
 "priorHistoryDigest" char(64) NOT NULL CHECK("priorHistoryDigest"~'^[a-f0-9]{64}$'),
 transitions jsonb NOT NULL CHECK(jsonb_typeof(transitions)='array' AND jsonb_array_length(transitions) BETWEEN 1 AND 100),
 "closeOperationId" uuid NOT NULL UNIQUE REFERENCES "CountryPartnerStageRegistrationOperation"("operationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
 "calendarPublicationOperationId" uuid NOT NULL UNIQUE REFERENCES "CountryPartnerStageCalendarPublication"("operationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
 "actorId" text NOT NULL REFERENCES "User"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 "previousRevision" timestamptz(3) NOT NULL,
 revision timestamptz(3) NOT NULL,
 "grantOperationId" uuid NOT NULL,
 "grantReceiptDigest" char(64) NOT NULL,
 "legalEvidenceDigest" char(64) NOT NULL,
 "policyDigest" char(64) NOT NULL,
 "releaseSha" char(40) NOT NULL,
 "planDigest" char(64) NOT NULL,
 results jsonb NOT NULL,
 "receiptDigest" char(64) NOT NULL,
 UNIQUE("seriesCode",ordinal),
 CHECK("operationId"::text~'^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$' AND "priorOperationId"::text~'^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$' AND "closeOperationId"::text~'^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$' AND "calendarPublicationOperationId"::text~'^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$' AND "grantOperationId"::text~'^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'),
 CHECK("actorId"~'^[A-Za-z0-9_-]{1,128}$' AND "stageId"~'^[A-Za-z0-9_-]{1,128}$' AND "seasonId"~'^[A-Za-z0-9_-]{1,128}$' AND "countryCode"~'^[A-Z]{2}$' AND "countryCode"<>'RU' AND "seriesCode"~'^[A-Z][A-Z0-9_-]{1,31}$' AND "seriesCode" NOT IN ('RU','INT')),
 CHECK(isfinite("previousRevision") AND isfinite(revision) AND revision>"previousRevision"),
 CHECK("grantReceiptDigest"~'^[a-f0-9]{64}$' AND "legalEvidenceDigest"~'^[a-f0-9]{64}$' AND "policyDigest"~'^[a-f0-9]{64}$' AND "releaseSha"~'^[a-f0-9]{40}$' AND "planDigest"~'^[a-f0-9]{64}$' AND "receiptDigest"~'^[a-f0-9]{64}$'),
 CHECK(jsonb_typeof(results)='array' AND jsonb_array_length(results) BETWEEN 1 AND 100)
);
CREATE INDEX "CountrySubsequentOfficialProtocolPublication_actorId_idx" ON "CountrySubsequentOfficialProtocolPublication"("actorId");
CREATE FUNCTION usd_country_subsequent_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'subsequent protocol receipt immutable: erasure policy required' USING ERRCODE='23514'; END; $$;
CREATE TRIGGER "CountrySubsequentOfficialProtocolPublication_immutable" BEFORE UPDATE OR DELETE ON "CountrySubsequentOfficialProtocolPublication" FOR EACH ROW EXECUTE FUNCTION usd_country_subsequent_immutable();
CREATE TRIGGER "CountrySubsequentOfficialProtocolPublication_no_truncate" BEFORE TRUNCATE ON "CountrySubsequentOfficialProtocolPublication" FOR EACH STATEMENT EXECUTE FUNCTION usd_country_subsequent_immutable();

-- All fields hashed here are constrained ASCII identifiers/digests, integers,
-- or canonical timestamps. Removing JSON formatting spaces is therefore safe;
-- no free-form text is hashed by this routine. Unlike first publication, the
-- second actor identity is included and retained; deletion is held until an
-- explicit reviewed anonymization lifecycle exists.
CREATE FUNCTION usd_country_subsequent_official_protocol_receipt_hash(r "CountrySubsequentOfficialProtocolPublication") RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT encode(sha256(convert_to(replace(json_build_array('usd-country-subsequent-official-protocol-receipt',1,r.ordinal,r."operationId"::text,r."stageId",r."seasonId",r."countryCode",r."seriesCode",r."priorOperationId"::text,r."priorReceiptDigest"::text,r."priorHistoryDigest"::text,r."actorId",r."closeOperationId"::text,r."calendarPublicationOperationId"::text,to_char(r."previousRevision" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),to_char(r.revision AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),r."grantOperationId"::text,r."grantReceiptDigest"::text,r."legalEvidenceDigest"::text,r."policyDigest"::text,r."releaseSha"::text,r."planDigest"::text,
  (SELECT json_agg(json_build_array(x->>'resultId',x->>'registrationClassId',x->>'measurementOperationId',x->>'receiptDigest',x->>'admissionReceiptDigest',(x->>'place')::integer,x->>'recordId') ORDER BY ord) FROM jsonb_array_elements(r.results) WITH ORDINALITY AS j(x,ord)),
  (SELECT json_agg(json_build_array(x->>'classId',x->>'kind',x->>'oldRecordId',x->>'oldResultId',x->>'newRecordId',x->>'newResultId') ORDER BY ord) FROM jsonb_array_elements(r.transitions) WITH ORDINALITY AS j(x,ord)))::text,' ',''),'UTF8')),'hex');
$$;

CREATE FUNCTION usd_country_chain_stage_graph(sid text,seid text,nation text,series text,items jsonb,acts jsonb) RETURNS boolean LANGUAGE sql STABLE AS $$
 WITH requested AS (
  SELECT x,ord::int FROM jsonb_array_elements(items) WITH ORDINALITY j(x,ord)
 ), proved AS (
  SELECT q.ord,q.x,z.id,z.value,z.unit,z.place,rc."classId",reg.id AS "registrationId",reg."participantId",reg."carId",m."operationId" AS "measurementOperationId",rec.id AS "recordId"
  FROM requested q
  JOIN "Result" z ON z.id=q.x->>'resultId'
  JOIN "Registration" reg ON reg.id=z."registrationId" AND reg."stageId"=sid AND reg.status='ACTIVE'
  JOIN "RegistrationClass" rc ON rc.id=z."registrationClassId" AND rc.id=q.x->>'registrationClassId' AND rc."registrationId"=reg.id
  JOIN "RegistrationNumber" rn ON rn.id=rc."numberId" AND rn."registrationId"=reg.id AND rn."stageId"=reg."stageId"
  JOIN "StageClass" sc ON sc."stageId"=reg."stageId" AND sc."classId"=rc."classId" AND sc."isActive"
  JOIN "Class" cl ON cl.id=rc."classId" AND cl."isActive" AND cl.unit=z.unit
  JOIN "Direction" d ON d.id=cl."directionId" AND d."isActive"
  JOIN "Inspection" i ON i."registrationId"=reg.id AND i.status='PASSED'
  JOIN "CountryNationalAdmissionWitness" ad ON ad."registrationId"=reg.id AND ad."stageId"=sid AND ad."seasonId"=seid AND ad."countryCode"=nation AND ad."seriesCode"=series AND ad."receiptDigest"=q.x->>'admissionReceiptDigest' AND usd_country_national_admission_safe(ad)
  JOIN "EntryFeeAssessment" fee ON fee.id=ad."assessmentId" AND fee."cycleId"=ad."cycleId"
  JOIN "CountryJudgeMeasurementCandidateV2" m ON m."operationId"::text=q.x->>'measurementOperationId' AND m."receiptDigest"=q.x->>'receiptDigest' AND m."stageId"=sid AND m."countryCode"=nation AND m."seriesCode"=series AND m."registrationId"=reg.id AND m."registrationClassId"=rc.id AND m."classId"=rc."classId" AND m."numberId"=rn.id AND m."participantId"=reg."participantId" AND m."inspectionId"=i.id AND m.value=z.value AND m.unit=z.unit AND m."actorId"=z."createdByUserId"
  LEFT JOIN "Record" rec ON rec."resultId"=z.id
  WHERE z.value::text~'^(0|[1-9][0-9]{0,6})\.[0-9]{3}$' AND reg."carId"~'^[A-Za-z0-9_-]{1,128}$'
    AND NOT EXISTS(SELECT 1 FROM unnest(ARRAY[m."actorId",m."subjectUserId",m."participantId",m."registrationId",m."registrationClassId",m."classId",m."numberId",m."inspectionId",m."stageId"]) x WHERE x!~'^[A-Za-z0-9_-]{1,128}$')
    AND m."receiptDigest"=usd_country_repeat_measurement_digest(m)
    AND (SELECT count(*) FROM "AuditLog" a WHERE a.action='COUNTRY_JUDGE_V2_PRIVATE_MEASUREMENT_CAPTURED' AND a.entity='CountryJudgeMeasurementCandidateV2' AND a."entityId"=m."operationId"::text AND a."userId"=m."actorId" AND a.metadata->>'receiptDigest'=m."receiptDigest" AND a.metadata->>'operationId'=m."operationId"::text)=1
    AND EXISTS(SELECT 1 FROM "CountryJudgeAssignmentOperation" a WHERE a."operationId"=m."authorityOperationId" AND a."assignmentId"=m."assignmentId" AND a."receiptDigest"=m."authorityReceiptDigest" AND a."receiptDigest"=usd_country_repeat_assignment_digest(a) AND a."userId"=m."actorId" AND a."countryCode"=nation AND a."seriesCode"=series AND (a."stageId" IS NULL OR a."stageId"=sid) AND a.kind='ACTIVE_JUDGE_CALENDAR' AND a."createdAt"<=m."createdAt" AND NOT EXISTS(SELECT 1 FROM "CountryJudgeAssignmentOperation" later WHERE later."assignmentId"=a."assignmentId" AND later.generation>a.generation AND later."createdAt"<=m."createdAt"))
    AND NOT z."isHistorical" AND z."verificationStatus"='NOT_REQUIRED' AND z.unit IN ('DB','MPS') AND z.place=(q.x->>'place')::integer AND z."isBest"=(q.x->>'recordId' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(acts) a WHERE a->>'kind'='SUPERSEDE' AND a->>'oldResultId'=z.id)) AND z.notes IS NULL AND z."verifiedByUserId" IS NULL AND z."verifiedAt" IS NULL
    AND (SELECT COALESCE(SUM(CASE WHEN f.kind='COLLECTION' THEN f."amountMinor" ELSE -f."amountMinor" END),0) FROM "EntryFeeReceipt" f WHERE f."cycleId"=ad."cycleId")=fee."totalMinor"
    AND NOT EXISTS(SELECT 1 FROM "EntryFeeReceipt" f WHERE f."cycleId"=ad."cycleId" AND f.kind='COLLECTION' AND (f.tender IS NULL OR f.tender NOT IN ('CASH','BANK_TRANSFER')))
    AND NOT EXISTS(SELECT 1 FROM unnest(ARRAY[cl.name,cl.code,d.name]) AS labels(label) WHERE usd_country_repeat_bassrace_label(label))
    AND NOT EXISTS(SELECT 1 FROM "Disqualification" dq WHERE dq."participantId"=reg."participantId" AND dq.status='ACTIVE' AND (dq.scope='FORMAT' OR dq.scope='SEASON' AND dq."seasonId"=seid OR dq.scope='STAGE' AND dq."stageId"=sid))
    AND (z.place=1 AND rec.id=q.x->>'recordId' AND rec."seriesCode"=series AND rec."seasonId"=seid AND rec."stageId"=sid AND rec."classId"=rc."classId" AND rec."participantId"=reg."participantId" AND rec."carId"=reg."carId" AND rec.value=z.value AND rec.unit=z.unit AND rec."achievedAt"=(SELECT st.date FROM "Stage" st WHERE st.id=reg."stageId") AND rec."isCurrent"=(NOT EXISTS(SELECT 1 FROM jsonb_array_elements(acts) a WHERE a->>'kind'='SUPERSEDE' AND a->>'oldRecordId'=rec.id)) AND NOT rec."isManualOverride" AND rec.notes IS NULL OR rec.id IS NULL AND q.x->'recordId'='null'::jsonb)
 ), ranks AS (
  SELECT p.*,row_number() OVER(PARTITION BY p."classId" ORDER BY p.value DESC) AS expected_place,row_number() OVER(ORDER BY p."classId" COLLATE "C",p.place) AS expected_order FROM proved p
 ) SELECT
  (SELECT count(*) FROM proved)=jsonb_array_length(items)
  AND NOT EXISTS(SELECT 1 FROM ranks WHERE place<>expected_place OR ord<>expected_order)
  AND NOT EXISTS(SELECT 1 FROM proved GROUP BY "classId",value HAVING count(*)>1)
  AND NOT EXISTS(SELECT 1 FROM proved GROUP BY id HAVING count(*)>1)
  AND NOT EXISTS(SELECT 1 FROM proved GROUP BY "measurementOperationId" HAVING count(*)>1)
  AND (SELECT count(*) FROM "RegistrationClass" rc JOIN "Registration" reg ON reg.id=rc."registrationId" WHERE reg."stageId"=sid AND reg.status='ACTIVE')=jsonb_array_length(items)
  AND NOT EXISTS(SELECT 1 FROM "Registration" reg WHERE reg."stageId"=sid AND (reg.status<>'ACTIVE' OR NOT EXISTS(SELECT 1 FROM "RegistrationClass" rc WHERE rc."registrationId"=reg.id)))
  AND NOT EXISTS(SELECT 1 FROM "StageClass" sc WHERE sc."stageId"=sid AND (NOT sc."isActive" OR NOT EXISTS(SELECT 1 FROM proved p WHERE p."classId"=sc."classId")))
  AND (SELECT count(*) FROM "CountryJudgeMeasurementCandidateV2" m WHERE m."stageId"=sid OR EXISTS(SELECT 1 FROM "RegistrationClass" rc JOIN "Registration" reg ON reg.id=rc."registrationId" WHERE rc.id=m."registrationClassId" AND reg."stageId"=sid))=jsonb_array_length(items)
  AND (SELECT count(*) FROM "Result" z JOIN "Registration" reg ON reg.id=z."registrationId" WHERE reg."stageId"=sid)=jsonb_array_length(items)
  AND (SELECT count(*) FROM "Result" z JOIN "RegistrationClass" rc ON rc.id=z."registrationClassId" JOIN "Registration" reg ON reg.id=rc."registrationId" WHERE reg."stageId"=sid)=jsonb_array_length(items);
$$;



-- The common view preserves old receipt domains; it never manufactures
-- a transition for first publication or re-hashes historical receipts.
CREATE VIEW usd_country_official_chain_receipts AS
 SELECT 1 AS ordinal,p."operationId",p."stageId",p."seasonId",p."countryCode",p."seriesCode",NULL::uuid AS "priorOperationId",NULL::char(64) AS "priorReceiptDigest",NULL::char(64) AS "priorHistoryDigest",p."closeOperationId",p."calendarPublicationOperationId",p."actorId",p."previousRevision",p.revision,p."grantOperationId",p."grantReceiptDigest",p."legalEvidenceDigest",p."policyDigest",p."releaseSha",p."planDigest",p.results,'[]'::jsonb AS transitions,p."receiptDigest",p."receiptDigest"=usd_country_first_official_protocol_receipt_hash(p) AS "hashSafe" FROM "CountryFirstOfficialProtocolPublication" p
 UNION ALL
 SELECT 2,p."operationId",p."stageId",p."seasonId",p."countryCode",p."seriesCode",p."priorOperationId",p."priorReceiptDigest",NULL::char(64),p."closeOperationId",p."calendarPublicationOperationId",p."actorId",p."previousRevision",p.revision,p."grantOperationId",p."grantReceiptDigest",p."legalEvidenceDigest",p."policyDigest",p."releaseSha",p."planDigest",p.results,p.transitions,p."receiptDigest",p."receiptDigest"=usd_country_second_official_protocol_receipt_hash(p) FROM "CountrySecondOfficialProtocolPublication" p
 UNION ALL
 SELECT p.ordinal,p."operationId",p."stageId",p."seasonId",p."countryCode",p."seriesCode",p."priorOperationId",p."priorReceiptDigest",p."priorHistoryDigest",p."closeOperationId",p."calendarPublicationOperationId",p."actorId",p."previousRevision",p.revision,p."grantOperationId",p."grantReceiptDigest",p."legalEvidenceDigest",p."policyDigest",p."releaseSha",p."planDigest",p.results,p.transitions,p."receiptDigest",p."receiptDigest"=usd_country_subsequent_official_protocol_receipt_hash(p) FROM "CountrySubsequentOfficialProtocolPublication" p;

-- Recompute the same canonical application prefix digest even after later
-- supersession: flags are the historical projection at that prefix ordinal.
CREATE FUNCTION usd_country_official_prefix_digest(nation text,series text,prefix integer) RETURNS text LANGUAGE sql STABLE SET timezone TO 'UTC' AS $$
 WITH p AS (SELECT * FROM usd_country_official_chain_receipts WHERE "seriesCode"=series AND "countryCode"=nation AND ordinal<=prefix),
 acts AS (SELECT x FROM p CROSS JOIN LATERAL jsonb_array_elements(p.transitions) x),
 entries AS (
  SELECT p.ordinal,q.ord,z.id AS rid,q.x->>'recordId' AS recid,z.place,r."participantId",r."carId",
   json_build_array(p."stageId",p."seasonId",p."countryCode",p."seriesCode",r.id,z."registrationClassId",rc."classId",q.x->>'measurementOperationId',q.x->>'receiptDigest',q.x->>'admissionReceiptDigest',z.value::text,z.unit::text) AS measured,
   q.x->>'recordId' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM acts a WHERE a.x->>'kind'='SUPERSEDE' AND a.x->>'oldResultId'=z.id) AS best
  FROM p CROSS JOIN LATERAL jsonb_array_elements(p.results) WITH ORDINALITY q(x,ord)
  JOIN "Result" z ON z.id=q.x->>'resultId' JOIN "Registration" r ON r.id=z."registrationId" JOIN "RegistrationClass" rc ON rc.id=z."registrationClassId"
 ), pubs AS (
  SELECT json_agg(json_build_array(p.ordinal,p."operationId"::text,p."receiptDigest"::text,to_char(st."startsAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),(SELECT json_agg(json_build_array(e.rid,e.recid,e.place,e.best,e."participantId",e."carId",e.measured) ORDER BY e.ord) FROM entries e WHERE e.ordinal=p.ordinal)) ORDER BY p.ordinal) AS body
  FROM p JOIN "Stage" st ON st.id=p."stageId"
 ), records AS (
  SELECT json_agg(json_build_array(rec.id,rec."resultId",rec."stageId",rec."seasonId",rec."classId",rec."participantId",rec."carId",rec.value::text,rec.unit::text,NOT EXISTS(SELECT 1 FROM acts a WHERE a.x->>'kind'='SUPERSEDE' AND a.x->>'oldRecordId'=rec.id),rec."isManualOverride") ORDER BY rec.id COLLATE "C") AS body FROM "Record" rec JOIN entries e ON e.recid=rec.id
 )
 SELECT encode(sha256(convert_to(replace(json_build_array('usd-national-official-chain-evidence',1,nation,series,(SELECT body FROM pubs),(SELECT body FROM records))::text,' ',''),'UTF8')),'hex')
$$;
-- Whole retained graph: reconstruct every transition against the record
-- current at that ordinal, not merely the last stage's winners.
CREATE FUNCTION usd_country_official_chain_graph(nation text,series text,allow_pending boolean) RETURNS boolean LANGUAGE sql STABLE SET timezone TO 'UTC' AS $$
 WITH p AS MATERIALIZED (
  SELECT x.* FROM usd_country_official_chain_receipts x LEFT JOIN "Stage" st ON st.id=x."stageId" LEFT JOIN "Season" s ON s.id=st."seasonId" LEFT JOIN "Season" sd ON sd.id=x."seasonId"
  WHERE x."seriesCode"=series OR s."seriesCode"=series OR sd."seriesCode"=series
  ORDER BY x.ordinal,x."operationId" LIMIT 33
 ), head AS (SELECT count(*)::int AS n,max(ordinal) AS ord,COALESCE(sum(jsonb_array_length(results)),0) AS entries FROM p),
 ordered AS (
  SELECT p.*,lag("operationId") OVER(ORDER BY ordinal) AS prev_op,lag("receiptDigest") OVER(ORDER BY ordinal) AS prev_digest,
  lag(revision) OVER(ORDER BY ordinal) AS prev_revision,lag(st."startsAt") OVER(ORDER BY ordinal) AS prev_start,st."startsAt",row_number() OVER(ORDER BY ordinal) AS expected_ordinal
  FROM p JOIN "Stage" st ON st.id=p."stageId"
 ), acts AS (SELECT COALESCE(jsonb_agg(x),'[]'::jsonb) AS all_acts FROM p CROSS JOIN LATERAL jsonb_array_elements(p.transitions) x),
 entries AS (
  SELECT p.ordinal,p."stageId",q.x->>'resultId' AS rid,q.x->>'recordId' AS recid,z.value,z.unit,z.place,rc."classId",q.x->>'measurementOperationId' AS measure_id,q.x->>'receiptDigest' AS measure_digest,z."registrationClassId"
  FROM p CROSS JOIN LATERAL jsonb_array_elements(p.results) WITH ORDINALITY q(x,ord)
  JOIN "Result" z ON z.id=q.x->>'resultId' JOIN "RegistrationClass" rc ON rc.id=z."registrationClassId"
 ), issued AS (SELECT * FROM entries WHERE recid IS NOT NULL),
 pair_keys AS (
  SELECT DISTINCT p.ordinal,i."classId" FROM p JOIN issued i ON i.ordinal<p.ordinal WHERE p.ordinal>1
  UNION SELECT ordinal,"classId" FROM entries WHERE ordinal>1 AND place=1
 ), pairs AS (
  SELECT k.ordinal,k."classId" AS cid,o.rid AS oldrid,o.recid AS oldrec,o.value AS oldvalue,o.unit AS oldunit,n.rid AS newrid,n.recid AS newrec,n.value AS newvalue,n.unit AS newunit
  FROM pair_keys k LEFT JOIN LATERAL(SELECT i.* FROM issued i WHERE i.ordinal<k.ordinal AND i."classId"=k."classId" ORDER BY i.ordinal DESC LIMIT 1) o ON true
  LEFT JOIN entries n ON n.ordinal=k.ordinal AND n."classId"=k."classId" AND n.place=1
 ), expected AS (
  SELECT ordinal,jsonb_agg(jsonb_build_object('classId',cid,'kind',CASE WHEN oldrid IS NULL THEN 'CREATE' WHEN newrid IS NULL OR oldvalue>newvalue THEN 'RETAIN' ELSE 'SUPERSEDE' END,'oldRecordId',oldrec,'oldResultId',oldrid,'newRecordId',CASE WHEN oldrid IS NULL OR newvalue>oldvalue THEN newrec ELSE NULL END,'newResultId',CASE WHEN oldrid IS NULL OR newvalue>oldvalue THEN newrid ELSE NULL END) ORDER BY cid COLLATE "C") AS transitions FROM pairs GROUP BY ordinal
 ) SELECT
  (SELECT n BETWEEN 2 AND 32 AND n=ord AND entries BETWEEN 1 AND 1000 FROM head) IS TRUE
  AND (SELECT count(*) FROM ordered)=(SELECT n FROM head)
  AND (SELECT count(DISTINCT "operationId")=count(*) AND count(DISTINCT "stageId")=count(*) AND count(DISTINCT "closeOperationId")=count(*) AND count(DISTINCT "calendarPublicationOperationId")=count(*) FROM p)
  AND NOT EXISTS(SELECT 1 FROM p WHERE EXISTS(SELECT 1 FROM unnest(ARRAY["operationId","closeOperationId","calendarPublicationOperationId","grantOperationId"]) AS keyid WHERE keyid::text!~'^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$') OR "priorOperationId" IS NOT NULL AND "priorOperationId"::text!~'^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$' OR "actorId" IS NOT NULL AND "actorId"!~'^[A-Za-z0-9_-]{1,128}$')
  AND NOT EXISTS(SELECT 1 FROM ordered WHERE ordinal<>expected_ordinal OR NOT "hashSafe" OR "seriesCode"<>series OR "countryCode"<>nation OR "startsAt" IS NULL OR ordinal=1 AND ("priorOperationId" IS NOT NULL OR "priorReceiptDigest" IS NOT NULL) OR ordinal>1 AND ("priorOperationId" IS DISTINCT FROM prev_op OR "priorReceiptDigest" IS DISTINCT FROM prev_digest OR revision<=prev_revision OR "startsAt"<=prev_start))
  AND NOT EXISTS(SELECT 1 FROM p WHERE NOT EXISTS(
   SELECT 1 FROM "Stage" st JOIN "Season" s ON s.id=st."seasonId" JOIN "CompetitionSeries" cs ON cs.code=s."seriesCode" JOIN "Country" c ON c.code=cs."countryCode"
   JOIN "CountryPartnerStageCalendarPublication" pub ON pub."operationId"=p."calendarPublicationOperationId" AND pub."stageId"=st.id
   JOIN "CountryPartnerStageRegistrationOperation" close ON close."operationId"=p."closeOperationId" AND close."stageId"=st.id AND close.action='CLOSE' AND close."publicationOperationId"=pub."operationId"
   JOIN "CountryPartnerStageRegistrationOperation" opened ON opened."stageId"=st.id AND opened.action='OPEN' AND opened."publicationOperationId"=pub."operationId"
   WHERE st.id=p."stageId" AND st."seasonId"=p."seasonId" AND cs.kind='NATIONAL' AND cs."isEnabled" AND c."isEnabled" AND cs.code=series AND c.code=nation AND st."hostCountryCode"=nation AND NOT st."isDeleted" AND NOT st."registrationOpen" AND
   (st.status='COMPLETED' AND st."resultsPublishedAt"=p.revision AND st."updatedAt"=p.revision OR allow_pending AND p.ordinal=(SELECT ord FROM head) AND st.status='PUBLISHED' AND st."resultsPublishedAt" IS NULL AND st."updatedAt"=p."previousRevision") AND
   close.revision=p."previousRevision" AND close."legalEvidenceDigest"=p."legalEvidenceDigest" AND close."previousRevision"=opened.revision AND opened."previousRevision"=pub.revision AND
   (close."rulesSnapshot",close.classes,close."registrationStartsAt",close."registrationEndsAt",close."legalEvidenceDigest") IS NOT DISTINCT FROM (opened."rulesSnapshot",opened.classes,opened."registrationStartsAt",opened."registrationEndsAt",opened."legalEvidenceDigest") AND
   st."rulesSnapshot"=close."rulesSnapshot" AND st."registrationStartsAt"=close."registrationStartsAt" AND st."registrationEndsAt"=close."registrationEndsAt" AND usd_country_stage_registration_catalog(st.id)=close.classes AND (SELECT count(*) FROM "StageClass" sc WHERE sc."stageId"=st.id)=jsonb_array_length(close.classes)
   AND (st."seasonId",st."hostCountryCode",st."stageNumber",st.name,st.city,st.date,st."eventTimeZone",st."startsAt") IS NOT DISTINCT FROM (pub."seasonId",pub."countryCode",pub."stageNumber",pub.name,pub.city,pub."calendarDate"::timestamp+interval '12 hours',pub."timeZone",pub."startsAt")
   AND NOT EXISTS(SELECT 1 FROM "StageMetadata" m WHERE m."stageId"=st.id AND m.kind<>'REGULAR') AND NOT EXISTS(SELECT 1 FROM "SeasonActiveFinal" f WHERE f."stageId"=st.id) AND NOT EXISTS(SELECT 1 FROM "VenueSyncAuthorization" v WHERE v."stageId"=st.id) AND NOT EXISTS(SELECT 1 FROM "VenueReturnReview" v WHERE v."stageId"=st.id) AND NOT EXISTS(SELECT 1 FROM "ImportJob" j WHERE j."stageId"=st.id) AND NOT EXISTS(SELECT 1 FROM "CountryPartnerStageCalendarWithdrawal" w WHERE w."stageId"=st.id)
  ))
  AND NOT EXISTS(SELECT 1 FROM p WHERE ordinal>=3 AND "priorHistoryDigest" IS DISTINCT FROM usd_country_official_prefix_digest(nation,series,ordinal-1))
  AND NOT EXISTS(SELECT 1 FROM p WHERE usd_country_chain_stage_graph(p."stageId",p."seasonId",p."countryCode",p."seriesCode",p.results,(SELECT all_acts FROM acts)) IS DISTINCT FROM true)
  AND (SELECT count(*) FROM entries)=(SELECT entries FROM head)
  AND (SELECT count(DISTINCT "classId") FROM entries) BETWEEN 1 AND 100
  AND (SELECT count(DISTINCT rid)=count(*) AND count(DISTINCT measure_id)=count(*) AND count(DISTINCT measure_digest)=count(*) AND count(DISTINCT "registrationClassId")=count(*) FROM entries)
  AND (SELECT count(DISTINCT recid)=count(*) FROM issued)
  AND NOT EXISTS(SELECT 1 FROM entries WHERE ordinal=1 AND (place=1)<>(recid IS NOT NULL))
  AND NOT EXISTS(SELECT 1 FROM pairs WHERE oldrid IS NOT NULL AND (oldrec IS NULL OR newrid IS NOT NULL AND (oldunit<>newunit OR oldvalue=newvalue)) OR (oldrid IS NULL OR newvalue>oldvalue) AND newrec IS NULL OR oldrid IS NOT NULL AND newvalue<oldvalue AND newrec IS NOT NULL)
  AND NOT EXISTS(SELECT 1 FROM p LEFT JOIN expected e ON e.ordinal=p.ordinal WHERE p.ordinal>1 AND p.transitions IS DISTINCT FROM e.transitions)
  AND NOT EXISTS(SELECT 1 FROM "Stage" st JOIN "Season" s ON s.id=st."seasonId" WHERE s."seriesCode"=series AND NOT EXISTS(SELECT 1 FROM p WHERE p."stageId"=st.id) AND (st."resultsPublishedAt" IS NOT NULL OR st.status='COMPLETED' OR EXISTS(SELECT 1 FROM "AuditLog" a WHERE a.entity='Stage' AND a."entityId"=st.id AND a.action IN ('STAGE_RESULTS_PUBLISHED','COUNTRY_FIRST_OFFICIAL_PROTOCOL_PUBLISHED','COUNTRY_SECOND_OFFICIAL_PROTOCOL_PUBLISHED','COUNTRY_SUBSEQUENT_OFFICIAL_PROTOCOL_PUBLISHED'))))
  AND NOT EXISTS(SELECT 1 FROM "Result" z JOIN "Registration" reg ON reg.id=z."registrationId" JOIN "Stage" st ON st.id=reg."stageId" JOIN "Season" s ON s.id=st."seasonId" JOIN "RegistrationClass" rc ON rc.id=z."registrationClassId" JOIN "Registration" other ON other.id=rc."registrationId" JOIN "Stage" st2 ON st2.id=other."stageId" JOIN "Season" s2 ON s2.id=st2."seasonId" WHERE (s."seriesCode"=series OR s2."seriesCode"=series) AND NOT EXISTS(SELECT 1 FROM entries e WHERE e.rid=z.id))
  AND NOT EXISTS(SELECT 1 FROM "Record" rec LEFT JOIN "Stage" st ON st.id=rec."stageId" LEFT JOIN "Season" ss ON ss.id=st."seasonId" LEFT JOIN "Season" sd ON sd.id=rec."seasonId" LEFT JOIN "Result" z ON z.id=rec."resultId" LEFT JOIN "Registration" reg ON reg.id=z."registrationId" LEFT JOIN "Stage" st2 ON st2.id=reg."stageId" LEFT JOIN "Season" ss2 ON ss2.id=st2."seasonId" LEFT JOIN "RegistrationClass" rc ON rc.id=z."registrationClassId" LEFT JOIN "Registration" other ON other.id=rc."registrationId" LEFT JOIN "Stage" st3 ON st3.id=other."stageId" LEFT JOIN "Season" ss3 ON ss3.id=st3."seasonId" WHERE series IN(rec."seriesCode",ss."seriesCode",sd."seriesCode",ss2."seriesCode",ss3."seriesCode") AND NOT EXISTS(SELECT 1 FROM issued i WHERE i.recid=rec.id))
$$;
CREATE FUNCTION usd_country_subsequent_official_protocol_append() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st "Stage"%ROWTYPE; close_row "CountryPartnerStageRegistrationOperation"%ROWTYPE; pub "CountryPartnerStageCalendarPublication"%ROWTYPE; item jsonb;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext('usd-first-national-protocol:'||NEW."seriesCode"));
 PERFORM pg_advisory_xact_lock(hashtext(NEW."stageId"));
 LOCK TABLE "Stage","StageMetadata","SeasonActiveFinal","Season","CompetitionSeries","Country","Result","Record","Registration","RegistrationClass","RegistrationNumber","StageClass","Class","Direction","AuditLog","CountryJudgeAssignmentOperation","CountryFirstOfficialProtocolPublication","CountrySecondOfficialProtocolPublication","CountrySubsequentOfficialProtocolPublication" IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 IF EXISTS(SELECT 1 FROM usd_country_official_chain_receipts WHERE "operationId"=NEW."operationId" OR "stageId"=NEW."stageId") OR (SELECT max(ordinal) FROM usd_country_official_chain_receipts WHERE "seriesCode"=NEW."seriesCode") IS DISTINCT FROM NEW.ordinal-1 OR usd_country_official_chain_graph(NEW."countryCode",NEW."seriesCode",false) IS DISTINCT FROM true OR NEW."priorHistoryDigest" IS DISTINCT FROM usd_country_official_prefix_digest(NEW."countryCode",NEW."seriesCode",NEW.ordinal-1) OR NOT EXISTS(SELECT 1 FROM usd_country_official_chain_receipts p JOIN "Stage" oldst ON oldst.id=p."stageId" JOIN "Stage" newst ON newst.id=NEW."stageId" WHERE p.ordinal=NEW.ordinal-1 AND p."operationId"=NEW."priorOperationId" AND p."receiptDigest"=NEW."priorReceiptDigest" AND p."countryCode"=NEW."countryCode" AND p."seriesCode"=NEW."seriesCode" AND oldst."startsAt"<newst."startsAt" AND p.revision<NEW.revision) THEN RAISE EXCEPTION 'exact previous national protocol chain required' USING ERRCODE='23514'; END IF;
 SELECT * INTO st FROM "Stage" WHERE id=NEW."stageId" FOR UPDATE;
 SELECT * INTO close_row FROM "CountryPartnerStageRegistrationOperation" WHERE "operationId"=NEW."closeOperationId" AND "stageId"=NEW."stageId" AND action='CLOSE';
 SELECT * INTO pub FROM "CountryPartnerStageCalendarPublication" WHERE "operationId"=NEW."calendarPublicationOperationId" AND "stageId"=NEW."stageId";
 IF st.id IS NULL OR close_row."operationId" IS NULL OR pub."operationId" IS NULL OR close_row."publicationOperationId"<>pub."operationId" OR NEW."legalEvidenceDigest"<>close_row."legalEvidenceDigest" OR NEW."previousRevision"<>close_row.revision OR st."updatedAt"<>close_row.revision OR st.status<>'PUBLISHED' OR st."isDeleted" OR st."registrationOpen" OR st."resultsPublishedAt" IS NOT NULL OR st."startsAt" IS NULL OR st."startsAt">CURRENT_TIMESTAMP OR st."rulesSnapshot" IS DISTINCT FROM close_row."rulesSnapshot" OR st."registrationStartsAt" IS DISTINCT FROM close_row."registrationStartsAt" OR st."registrationEndsAt" IS DISTINCT FROM close_row."registrationEndsAt" OR usd_country_stage_registration_catalog(st.id)<>close_row.classes OR (st."seasonId",st."hostCountryCode",st."stageNumber",st.name,st.city,st.date,st."eventTimeZone",st."startsAt") IS DISTINCT FROM (pub."seasonId",pub."countryCode",pub."stageNumber",pub.name,pub.city,pub."calendarDate"::timestamp+interval '12 hours',pub."timeZone",pub."startsAt") OR (NEW."seasonId",NEW."countryCode",NEW."seriesCode") IS DISTINCT FROM (pub."seasonId",pub."countryCode",pub."seriesCode") OR EXISTS(SELECT 1 FROM "StageMetadata" m WHERE m."stageId"=st.id AND m.kind<>'REGULAR') OR EXISTS(SELECT 1 FROM "SeasonActiveFinal" f WHERE f."stageId"=st.id) OR NOT EXISTS(SELECT 1 FROM "Season" se JOIN "CompetitionSeries" cs ON cs.code=se."seriesCode" JOIN "Country" c ON c.code=cs."countryCode" WHERE se.id=NEW."seasonId" AND se.status='ACTIVE' AND se."isActive" AND cs.kind='NATIONAL' AND cs."isEnabled" AND c."isEnabled" AND cs.code=NEW."seriesCode" AND c.code=NEW."countryCode") OR NOT EXISTS(SELECT 1 FROM "CountryPartnerAdminAuthority" a JOIN "User" u ON u.id=a."userId" WHERE a."operationId"=NEW."grantOperationId" AND a."receiptDigest"=NEW."grantReceiptDigest" AND a."userId"=NEW."actorId" AND a.kind='ACTIVE_COUNTRY_ADMIN' AND a."countryCode"=NEW."countryCode" AND a."seriesCode"=NEW."seriesCode" AND u.role='PARTICIPANT' AND u."sportAuthorityMode"='SCOPED' AND u."customRoleId" IS NULL AND u."isActive" AND u."emailVerifiedAt" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "CountryPartnerAdminAuthority" n WHERE n."userId"=a."userId" AND n.generation>a.generation)) THEN
  RAISE EXCEPTION 'first official protocol authority or stage closure invalid' USING ERRCODE='23514';
 END IF;
 FOR item IN SELECT jsonb_array_elements(NEW.results) LOOP
  IF jsonb_typeof(item)<>'object' OR (SELECT count(*) FROM jsonb_object_keys(item))<>7 OR NOT item ?& ARRAY['resultId','registrationClassId','measurementOperationId','receiptDigest','admissionReceiptDigest','place','recordId'] OR jsonb_typeof(item->'resultId')<>'string' OR jsonb_typeof(item->'registrationClassId')<>'string' OR jsonb_typeof(item->'measurementOperationId')<>'string' OR jsonb_typeof(item->'receiptDigest')<>'string' OR jsonb_typeof(item->'admissionReceiptDigest')<>'string' OR jsonb_typeof(item->'place')<>'number' OR NOT (item->>'resultId'~'^[A-Za-z0-9_-]{1,128}$' AND item->>'registrationClassId'~'^[A-Za-z0-9_-]{1,128}$' AND item->>'measurementOperationId'~'^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$' AND item->>'receiptDigest'~'^[a-f0-9]{64}$' AND item->>'admissionReceiptDigest'~'^[a-f0-9]{64}$' AND item->>'place'~'^[1-9][0-9]{0,2}$' AND (item->'recordId'='null'::jsonb OR jsonb_typeof(item->'recordId')='string' AND item->>'recordId'~'^[A-Za-z0-9_-]{1,128}$')) THEN RAISE EXCEPTION 'invalid official protocol result map' USING ERRCODE='23514'; END IF;
 END LOOP;
 FOR item IN SELECT jsonb_array_elements(NEW.transitions) LOOP
  IF jsonb_typeof(item)<>'object' OR (SELECT count(*) FROM jsonb_object_keys(item))<>6 OR NOT item ?& ARRAY['classId','kind','oldRecordId','oldResultId','newRecordId','newResultId'] OR jsonb_typeof(item->'classId')<>'string' OR item->>'classId'!~'^[A-Za-z0-9_-]{1,128}$' OR item->>'kind' NOT IN ('CREATE','RETAIN','SUPERSEDE') OR EXISTS(SELECT 1 FROM unnest(ARRAY['oldRecordId','oldResultId','newRecordId','newResultId']) k WHERE NOT (item->k='null'::jsonb OR jsonb_typeof(item->k)='string' AND item->>k~'^[A-Za-z0-9_-]{1,128}$')) THEN RAISE EXCEPTION 'invalid second protocol transition map' USING ERRCODE='23514'; END IF;
 END LOOP;
 IF NEW."receiptDigest"<>usd_country_subsequent_official_protocol_receipt_hash(NEW) THEN RAISE EXCEPTION 'official protocol result graph or receipt mismatch' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "CountrySubsequentOfficialProtocolPublication_append" BEFORE INSERT ON "CountrySubsequentOfficialProtocolPublication" FOR EACH ROW EXECUTE FUNCTION usd_country_subsequent_official_protocol_append();
CREATE TRIGGER "CountrySubsequentOfficialProtocolPublication_00_authority_lock" BEFORE INSERT ON "CountrySubsequentOfficialProtocolPublication" FOR EACH ROW EXECUTE FUNCTION usd_country_official_append_lock_authority();

CREATE OR REPLACE FUNCTION usd_country_official_global_operation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT pg_try_advisory_xact_lock(hashtext('usd-official-protocol-operation'),hashtext(NEW."operationId"::text)) THEN RAISE EXCEPTION 'protocol operation is locked' USING ERRCODE='55P03'; END IF;
 IF EXISTS(SELECT 1 FROM "CountryFirstOfficialProtocolPublication" WHERE "operationId"=NEW."operationId") OR EXISTS(SELECT 1 FROM "CountrySecondOfficialProtocolPublication" WHERE "operationId"=NEW."operationId") OR EXISTS(SELECT 1 FROM "CountrySubsequentOfficialProtocolPublication" WHERE "operationId"=NEW."operationId") THEN RAISE EXCEPTION 'official protocol operation UUID already used' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "CountrySubsequentOfficialProtocolPublication_0_global_operation" BEFORE INSERT ON "CountrySubsequentOfficialProtocolPublication" FOR EACH ROW EXECUTE FUNCTION usd_country_official_global_operation();
CREATE TRIGGER "CountrySubsequentOfficialProtocolPublication_sanction_epoch" BEFORE INSERT ON "CountrySubsequentOfficialProtocolPublication" FOR EACH ROW EXECUTE FUNCTION usd_country_official_publication_epoch();
CREATE FUNCTION usd_country_subsequent_official_protocol_completed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM "Stage" st WHERE st.id=NEW."stageId" AND st.status='COMPLETED' AND NOT st."isDeleted" AND NOT st."registrationOpen" AND st."resultsPublishedAt"=NEW.revision AND st."updatedAt"=NEW.revision AND st."seasonId"=NEW."seasonId" AND st."hostCountryCode"=NEW."countryCode") OR usd_country_official_chain_graph(NEW."countryCode",NEW."seriesCode",false) IS DISTINCT FROM true OR NEW."priorHistoryDigest" IS DISTINCT FROM usd_country_official_prefix_digest(NEW."countryCode",NEW."seriesCode",NEW.ordinal-1) THEN RAISE EXCEPTION 'unconsumed official protocol receipt' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE CONSTRAINT TRIGGER "CountrySubsequentOfficialProtocolPublication_completed" AFTER INSERT ON "CountrySubsequentOfficialProtocolPublication" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION usd_country_subsequent_official_protocol_completed();

CREATE OR REPLACE FUNCTION usd_country_first_official_protocol_stage_preserve() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r "CountryFirstOfficialProtocolPublication"%ROWTYPE; s "CountrySecondOfficialProtocolPublication"%ROWTYPE; n "CountrySubsequentOfficialProtocolPublication"%ROWTYPE;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM "CountryPartnerStageRegistrationOperation" o WHERE o."stageId"=OLD.id) THEN RETURN NEW; END IF;
 SELECT * INTO r FROM "CountryFirstOfficialProtocolPublication" WHERE "stageId"=OLD.id;
 IF r."operationId" IS NULL THEN
  SELECT * INTO s FROM "CountrySecondOfficialProtocolPublication" WHERE "stageId"=OLD.id;
  IF s."operationId" IS NOT NULL THEN
    IF OLD.status='PUBLISHED' AND OLD."updatedAt"=s."previousRevision" AND OLD."resultsPublishedAt" IS NULL AND NEW.status='COMPLETED' AND NEW."resultsPublishedAt"=s.revision AND NEW."updatedAt"=s.revision AND (to_jsonb(OLD)-'status'-'resultsPublishedAt'-'updatedAt')=(to_jsonb(NEW)-'status'-'resultsPublishedAt'-'updatedAt') THEN RETURN NEW; END IF;
    IF to_jsonb(OLD)=to_jsonb(NEW) THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'terminal second protocol stage immutable' USING ERRCODE='23514';
  END IF;
  SELECT * INTO n FROM "CountrySubsequentOfficialProtocolPublication" WHERE "stageId"=OLD.id;
  IF n."operationId" IS NOT NULL THEN
    IF OLD.status='PUBLISHED' AND OLD."updatedAt"=n."previousRevision" AND OLD."resultsPublishedAt" IS NULL AND NEW.status='COMPLETED' AND NEW."resultsPublishedAt"=n.revision AND NEW."updatedAt"=n.revision AND (to_jsonb(OLD)-'status'-'resultsPublishedAt'-'updatedAt')=(to_jsonb(NEW)-'status'-'resultsPublishedAt'-'updatedAt') THEN RETURN NEW; END IF;
    IF to_jsonb(OLD)=to_jsonb(NEW) THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'terminal subsequent protocol stage immutable' USING ERRCODE='23514';
  END IF;
  IF NEW.status='COMPLETED' OR NEW."resultsPublishedAt" IS NOT NULL THEN RAISE EXCEPTION 'operated national stage needs official protocol receipt' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF OLD.status='PUBLISHED' AND OLD."updatedAt"=r."previousRevision" AND OLD."resultsPublishedAt" IS NULL AND NEW.status='COMPLETED' AND NEW."resultsPublishedAt"=r.revision AND NEW."updatedAt"=r.revision AND (to_jsonb(OLD)-'status'-'resultsPublishedAt'-'updatedAt')=(to_jsonb(NEW)-'status'-'resultsPublishedAt'-'updatedAt') THEN RETURN NEW; END IF;
 IF to_jsonb(OLD)=to_jsonb(NEW) THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'terminal national protocol stage immutable; correction lifecycle required' USING ERRCODE='23514';
END; $$;

CREATE FUNCTION usd_country_subsequent_pending_mutation(t text,op text,old_row jsonb,new_row jsonb) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(
  SELECT 1 FROM "CountrySubsequentOfficialProtocolPublication" p JOIN "Stage" s ON s.id=p."stageId" WHERE s.status='PUBLISHED' AND s."resultsPublishedAt" IS NULL AND s."updatedAt"=p."previousRevision"
   AND ((t='Result' AND op='INSERT' AND EXISTS(SELECT 1 FROM jsonb_array_elements(p.results) x WHERE x->>'resultId'=new_row->>'id' AND x->>'registrationClassId'=new_row->>'registrationClassId'))
    OR (t='Record' AND op='INSERT' AND EXISTS(SELECT 1 FROM jsonb_array_elements(p.results) x WHERE x->>'recordId'=new_row->>'id' AND x->>'resultId'=new_row->>'resultId'))
    OR (t='Result' AND op='UPDATE' AND old_row-'isBest'-'updatedAt'=new_row-'isBest'-'updatedAt' AND old_row->'isBest'='true'::jsonb AND new_row->'isBest'='false'::jsonb AND EXISTS(SELECT 1 FROM jsonb_array_elements(p.transitions) x WHERE x->>'kind'='SUPERSEDE' AND x->>'oldResultId'=old_row->>'id'))
    OR (t='Record' AND op='UPDATE' AND old_row-'isCurrent'-'updatedAt'=new_row-'isCurrent'-'updatedAt' AND old_row->'isCurrent'='true'::jsonb AND new_row->'isCurrent'='false'::jsonb AND EXISTS(SELECT 1 FROM jsonb_array_elements(p.transitions) x WHERE x->>'kind'='SUPERSEDE' AND x->>'oldRecordId'=old_row->>'id')))
 );
$$;
CREATE OR REPLACE FUNCTION usd_country_official_guard_graph() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE old_row JSONB; new_row JSONB; row_item JSONB; ids TEXT[]:=ARRAY[]::TEXT[]; sid TEXT; rid TEXT; rcid TEXT; marker TEXT:=current_setting('usd.country_judge_assignment_v2_erase_user',true); key TEXT;
 retained BOOLEAN:=false; erasure BOOLEAN:=false; cleared BOOLEAN:=false; fields TEXT[];
BEGIN
 IF TG_OP<>'INSERT' THEN old_row:=to_jsonb(OLD); END IF;
 IF TG_OP<>'DELETE' THEN new_row:=to_jsonb(NEW); END IF;
 FOREACH row_item IN ARRAY ARRAY[old_row,new_row] LOOP
  IF row_item IS NULL THEN CONTINUE; END IF;
  sid:=row_item->>'stageId'; rid:=row_item->>'registrationId'; rcid:=row_item->>'registrationClassId';
  IF TG_TABLE_NAME='Registration' THEN rid:=row_item->>'id'; END IF;
  IF sid IS NOT NULL THEN ids:=array_append(ids,sid); END IF;
  IF rid IS NOT NULL THEN ids:=ids||ARRAY(SELECT r."stageId" FROM "Registration" r WHERE r.id=rid); END IF;
  IF rcid IS NOT NULL THEN ids:=ids||ARRAY(SELECT r."stageId" FROM "RegistrationClass" rc JOIN "Registration" r ON r.id=rc."registrationId" WHERE rc.id=rcid); END IF;
  IF TG_TABLE_NAME='RegistrationClass' OR TG_TABLE_NAME='Result' THEN
   ids:=ids||ARRAY(SELECT rn."stageId" FROM "RegistrationNumber" rn WHERE rn.id=row_item->>'numberId');
  END IF;
  IF TG_TABLE_NAME='Record' AND row_item->>'resultId' IS NOT NULL THEN
   ids:=ids||ARRAY(SELECT r."stageId" FROM "Result" x JOIN "Registration" r ON r.id=x."registrationId" WHERE x.id=row_item->>'resultId');
  END IF;
  IF TG_TABLE_NAME='EntryFeeReceipt' OR TG_TABLE_NAME='EntryFeeAssessment' OR TG_TABLE_NAME='EntryFeeCycleState' THEN
   ids:=ids||ARRAY(SELECT c."stageId" FROM "EntryFeeParticipationCycle" c WHERE c.id=row_item->>'cycleId');
  END IF;
 END LOOP;
 -- Stage revision is changed by first publication. A stale Serializable
 -- graph writer fails to lock a newly terminal stage, even when its old
 -- snapshot has not yet observed the receipt; RU stages are unchanged.
 PERFORM st.id FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" WHERE st.id=ANY(ids) AND se."seriesCode" IS NOT NULL AND se."seriesCode"<>'RU' FOR SHARE OF st NOWAIT;
 retained:=EXISTS(SELECT 1 FROM "CountryFirstOfficialProtocolPublication" p WHERE p."stageId"=ANY(ids)) OR EXISTS(SELECT 1 FROM "CountrySecondOfficialProtocolPublication" p WHERE p."stageId"=ANY(ids)) OR EXISTS(SELECT 1 FROM "CountrySubsequentOfficialProtocolPublication" p WHERE p."stageId"=ANY(ids));
 -- No detached/manual record may silently replace the first official record
 -- for that national series. Later legitimate demotion/supersession requires
 -- an exact protocol revision and record reconciliation writer.
 IF TG_TABLE_NAME='Record' AND NOT retained THEN
  IF (old_row->>'seriesCode' IS NOT NULL AND old_row->>'seriesCode'<>'RU') OR (new_row->>'seriesCode' IS NOT NULL AND new_row->>'seriesCode'<>'RU') THEN
   PERFORM usd_country_official_touch_sanction_epoch();
  END IF;
  retained:=EXISTS(SELECT 1 FROM "CountryFirstOfficialProtocolPublication" p WHERE p."seriesCode" IN (old_row->>'seriesCode',new_row->>'seriesCode') OR p."seasonId" IN (old_row->>'seasonId',new_row->>'seasonId'));
 END IF;
 -- Backstop receipt IDs protect even if legacy graph lineage is malformed.
 IF TG_TABLE_NAME IN ('Result','Record','RegistrationClass') AND NOT retained AND cardinality(ids)=0 THEN
  retained:=EXISTS(SELECT 1 FROM (SELECT results FROM "CountryFirstOfficialProtocolPublication" UNION ALL SELECT results FROM "CountrySecondOfficialProtocolPublication" UNION ALL SELECT results FROM "CountrySubsequentOfficialProtocolPublication") p CROSS JOIN LATERAL jsonb_array_elements(p.results) item WHERE CASE TG_TABLE_NAME WHEN 'Result' THEN item->>'resultId' WHEN 'Record' THEN item->>'recordId' ELSE item->>'registrationClassId' END IN (old_row->>'id',new_row->>'id'));
 END IF;
 IF retained AND TG_TABLE_NAME IN ('Result','Record') AND (usd_country_second_pending_mutation(TG_TABLE_NAME,TG_OP,old_row,new_row) OR usd_country_subsequent_pending_mutation(TG_TABLE_NAME,TG_OP,old_row,new_row)) THEN RETURN NEW; END IF;
 IF NOT retained THEN IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW; END IF;
 -- Confirmed operator erasure uses the existing transaction-local marker;
 -- only the matching nullable actor references may clear. No score, state,
 -- notes, number, financial evidence or results lineage may change.
 IF TG_OP='UPDATE' AND marker IS NOT NULL AND marker<>'' THEN
  fields:=CASE TG_TABLE_NAME WHEN 'Result' THEN ARRAY['createdByUserId','verifiedByUserId'] WHEN 'Inspection' THEN ARRAY['createdByUserId','checkedByUserId'] WHEN 'RegistrationClassInspection' THEN ARRAY['createdByUserId','checkedByUserId'] WHEN 'ParticipantStageInspection' THEN ARRAY['createdByUserId','checkedByUserId'] WHEN 'Registration' THEN ARRAY['consentCapturedByUserId'] ELSE ARRAY[]::TEXT[] END;
  IF cardinality(fields)>0 AND old_row-fields-'updatedAt'=new_row-fields-'updatedAt' THEN
   erasure:=true;
   FOREACH key IN ARRAY fields LOOP
    IF old_row->key IS DISTINCT FROM new_row->key THEN
      IF (old_row->>key=marker AND new_row->key='null'::jsonb) IS TRUE THEN cleared:=true; ELSE erasure:=false; END IF;
    END IF;
   END LOOP;
   IF erasure AND cleared THEN RETURN NEW; END IF;
  END IF;
 END IF;
 RAISE EXCEPTION 'NATIONAL_OFFICIAL_HISTORY_RETAINED' USING ERRCODE='23514';
END; $$;

CREATE OR REPLACE FUNCTION usd_country_first_official_result_deferred() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE registration_stage text; class_stage text; old_registration_stage text; old_class_stage text;
BEGIN
 SELECT "stageId" INTO registration_stage FROM "Registration" WHERE id=NEW."registrationId";
 SELECT r."stageId" INTO class_stage FROM "RegistrationClass" rc JOIN "Registration" r ON r.id=rc."registrationId" WHERE rc.id=NEW."registrationClassId";
 IF EXISTS(SELECT 1 FROM "CountrySecondOfficialProtocolPublication" p JOIN "Stage" s ON s.id=p."stageId" WHERE s.status='COMPLETED' AND s."resultsPublishedAt"=p.revision AND (
  TG_OP='INSERT' AND registration_stage=p."stageId" AND class_stage=p."stageId" AND EXISTS(SELECT 1 FROM jsonb_array_elements(p.results) x WHERE x->>'resultId'=NEW.id AND x->>'registrationClassId'=NEW."registrationClassId") OR
  TG_OP='UPDATE' AND OLD."isBest" AND NOT NEW."isBest" AND to_jsonb(OLD)-'isBest'-'updatedAt'=to_jsonb(NEW)-'isBest'-'updatedAt' AND EXISTS(SELECT 1 FROM jsonb_array_elements(p.transitions) x WHERE x->>'kind'='SUPERSEDE' AND x->>'oldResultId'=NEW.id))) THEN RETURN NEW; END IF;
 IF EXISTS(SELECT 1 FROM "CountrySubsequentOfficialProtocolPublication" p JOIN "Stage" s ON s.id=p."stageId" WHERE s.status='COMPLETED' AND s."resultsPublishedAt"=p.revision AND (
  TG_OP='INSERT' AND registration_stage=p."stageId" AND class_stage=p."stageId" AND EXISTS(SELECT 1 FROM jsonb_array_elements(p.results) x WHERE x->>'resultId'=NEW.id AND x->>'registrationClassId'=NEW."registrationClassId") OR
  TG_OP='UPDATE' AND OLD."isBest" AND NOT NEW."isBest" AND to_jsonb(OLD)-'isBest'-'updatedAt'=to_jsonb(NEW)-'isBest'-'updatedAt' AND EXISTS(SELECT 1 FROM jsonb_array_elements(p.transitions) x WHERE x->>'kind'='SUPERSEDE' AND x->>'oldResultId'=NEW.id))) THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' THEN
  SELECT "stageId" INTO old_registration_stage FROM "Registration" WHERE id=OLD."registrationId";
  SELECT r."stageId" INTO old_class_stage FROM "RegistrationClass" rc JOIN "Registration" r ON r.id=rc."registrationId" WHERE rc.id=OLD."registrationClassId";
  IF EXISTS(SELECT 1 FROM "CountryPartnerStageRegistrationOperation" WHERE "stageId" IN (old_registration_stage,old_class_stage)) AND to_jsonb(OLD)<>to_jsonb(NEW) THEN RAISE EXCEPTION 'published national result corrections require dedicated lifecycle' USING ERRCODE='23514'; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM "CountryPartnerStageRegistrationOperation" WHERE "stageId" IN (registration_stage,class_stage)) AND (registration_stage IS DISTINCT FROM class_stage OR NOT EXISTS(SELECT 1 FROM "CountryFirstOfficialProtocolPublication" p JOIN "Stage" st ON st.id=p."stageId" WHERE p."stageId"=registration_stage AND st.status='COMPLETED' AND st."resultsPublishedAt"=p.revision AND EXISTS(SELECT 1 FROM jsonb_array_elements(p.results) x WHERE x->>'resultId'=NEW.id AND x->>'registrationClassId'=NEW."registrationClassId"))) THEN
  RAISE EXCEPTION 'national result requires consumed official receipt' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END; $$;
CREATE OR REPLACE FUNCTION usd_country_first_official_record_deferred() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE result_stage text; old_result_stage text;
BEGIN
 SELECT r."stageId" INTO result_stage FROM "Result" z JOIN "Registration" r ON r.id=z."registrationId" WHERE z.id=NEW."resultId";
 IF EXISTS(SELECT 1 FROM "CountrySecondOfficialProtocolPublication" p JOIN "Stage" s ON s.id=p."stageId" WHERE s.status='COMPLETED' AND s."resultsPublishedAt"=p.revision AND (
  TG_OP='INSERT' AND NEW."stageId"=p."stageId" AND result_stage=p."stageId" AND EXISTS(SELECT 1 FROM jsonb_array_elements(p.results) x WHERE x->>'recordId'=NEW.id AND x->>'resultId'=NEW."resultId") OR
  TG_OP='UPDATE' AND OLD."isCurrent" AND NOT NEW."isCurrent" AND to_jsonb(OLD)-'isCurrent'-'updatedAt'=to_jsonb(NEW)-'isCurrent'-'updatedAt' AND EXISTS(SELECT 1 FROM jsonb_array_elements(p.transitions) x WHERE x->>'kind'='SUPERSEDE' AND x->>'oldRecordId'=NEW.id))) THEN RETURN NEW; END IF;
 IF EXISTS(SELECT 1 FROM "CountrySubsequentOfficialProtocolPublication" p JOIN "Stage" s ON s.id=p."stageId" WHERE s.status='COMPLETED' AND s."resultsPublishedAt"=p.revision AND (
  TG_OP='INSERT' AND NEW."stageId"=p."stageId" AND result_stage=p."stageId" AND EXISTS(SELECT 1 FROM jsonb_array_elements(p.results) x WHERE x->>'recordId'=NEW.id AND x->>'resultId'=NEW."resultId") OR
  TG_OP='UPDATE' AND OLD."isCurrent" AND NOT NEW."isCurrent" AND to_jsonb(OLD)-'isCurrent'-'updatedAt'=to_jsonb(NEW)-'isCurrent'-'updatedAt' AND EXISTS(SELECT 1 FROM jsonb_array_elements(p.transitions) x WHERE x->>'kind'='SUPERSEDE' AND x->>'oldRecordId'=NEW.id))) THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' THEN
  SELECT r."stageId" INTO old_result_stage FROM "Result" z JOIN "Registration" r ON r.id=z."registrationId" WHERE z.id=OLD."resultId";
  IF EXISTS(SELECT 1 FROM "CountryPartnerStageRegistrationOperation" WHERE "stageId" IN (OLD."stageId",old_result_stage)) AND to_jsonb(OLD)<>to_jsonb(NEW) THEN RAISE EXCEPTION 'published national record reconciliation requires dedicated lifecycle' USING ERRCODE='23514'; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM "CountryPartnerStageRegistrationOperation" WHERE "stageId" IN (NEW."stageId",result_stage)) AND (NEW."stageId" IS DISTINCT FROM result_stage OR NOT EXISTS(SELECT 1 FROM "CountryFirstOfficialProtocolPublication" p JOIN "Stage" st ON st.id=p."stageId" WHERE p."stageId"=result_stage AND st.status='COMPLETED' AND st."resultsPublishedAt"=p.revision AND p."seriesCode"=NEW."seriesCode" AND EXISTS(SELECT 1 FROM jsonb_array_elements(p.results) x WHERE x->>'recordId'=NEW.id AND x->>'resultId'=NEW."resultId"))) THEN
  RAISE EXCEPTION 'national record requires consumed official receipt' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END; $$;

CREATE OR REPLACE FUNCTION usd_country_repeat_final_metadata_retained() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE oldsid text; newsid text;
BEGIN
 IF TG_OP<>'INSERT' THEN oldsid:=OLD."stageId"; END IF;
 IF TG_OP<>'DELETE' THEN newsid:=NEW."stageId"; END IF;
 -- Row-level freshness fence: an older RR snapshot cannot silently change
 -- independent final metadata after Stage becomes terminal.
 PERFORM st.id FROM "Stage" st WHERE st.id IN(oldsid,newsid) FOR SHARE OF st NOWAIT;
 IF EXISTS(SELECT 1 FROM "CountryFirstOfficialProtocolPublication" WHERE "stageId" IN(oldsid,newsid)) OR EXISTS(SELECT 1 FROM "CountrySecondOfficialProtocolPublication" WHERE "stageId" IN(oldsid,newsid)) OR EXISTS(SELECT 1 FROM "CountrySubsequentOfficialProtocolPublication" WHERE "stageId" IN(oldsid,newsid)) THEN RAISE EXCEPTION 'official national stage final classification retained' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END; $$;
CREATE OR REPLACE FUNCTION usd_country_repeat_metadata_truncate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'national final metadata retained' USING ERRCODE='23514'; END IF;
 LOCK TABLE "CountryFirstOfficialProtocolPublication","CountrySecondOfficialProtocolPublication","CountrySubsequentOfficialProtocolPublication" IN SHARE MODE NOWAIT;
 IF EXISTS(SELECT 1 FROM usd_country_official_chain_receipts) THEN RAISE EXCEPTION 'national final metadata retained' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END; $$;

-- Refine only future appends of earlier receipt versions to the same actual
-- REGULAR contract; old immutable receipts are not rewritten.
CREATE FUNCTION usd_country_official_regular_kind_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM st.id FROM "Stage" st WHERE st.id=NEW."stageId" FOR SHARE OF st NOWAIT;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM "StageMetadata" m WHERE m."stageId"=NEW."stageId" AND m.kind<>'REGULAR') OR EXISTS(SELECT 1 FROM "SeasonActiveFinal" f WHERE f."stageId"=NEW."stageId") THEN RAISE EXCEPTION 'actual regular national stage required' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "CountryFirstOfficialProtocolPublication_regular_kind" BEFORE INSERT ON "CountryFirstOfficialProtocolPublication" FOR EACH ROW EXECUTE FUNCTION usd_country_official_regular_kind_guard();
CREATE TRIGGER "CountrySecondOfficialProtocolPublication_regular_kind" BEFORE INSERT ON "CountrySecondOfficialProtocolPublication" FOR EACH ROW EXECUTE FUNCTION usd_country_official_regular_kind_guard();
CREATE TRIGGER "CountrySubsequentOfficialProtocolPublication_regular_kind" BEFORE INSERT ON "CountrySubsequentOfficialProtocolPublication" FOR EACH ROW EXECUTE FUNCTION usd_country_official_regular_kind_guard();

-- Destructive TRUNCATE must consult fresh retained history, including when
-- its transaction snapshot predates the first publication. SHARE NOWAIT
-- fences concurrent journal appends without waiting behind graph mutation.
CREATE OR REPLACE FUNCTION usd_country_official_guard_truncate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN
  RAISE EXCEPTION 'NATIONAL_OFFICIAL_HISTORY_RETAINED' USING ERRCODE='23514';
 END IF;
 LOCK TABLE "CountryFirstOfficialProtocolPublication","CountrySecondOfficialProtocolPublication","CountrySubsequentOfficialProtocolPublication" IN SHARE MODE NOWAIT;
 IF TG_TABLE_NAME='Disqualification' THEN
  PERFORM usd_country_official_touch_sanction_epoch();
  IF EXISTS(SELECT 1 FROM "Disqualification" d WHERE d.status='ACTIVE' AND usd_non_ru_sanction_history(d."participantId",d.scope::text,d."stageId",d."seasonId")) THEN
   RAISE EXCEPTION 'NATIONAL_OFFICIAL_SANCTION_RECONCILIATION_REQUIRED' USING ERRCODE='23514'; END IF;
 ELSE
  IF EXISTS(SELECT 1 FROM usd_country_official_chain_receipts) THEN
   RAISE EXCEPTION 'NATIONAL_OFFICIAL_HISTORY_RETAINED' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NULL;
END; $$;
