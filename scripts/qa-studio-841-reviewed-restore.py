#!/usr/bin/env python3
"""Exact #841 laboratory rehearsal only; never authorizes or mutates production.

Run only on a separate trusted isolated Docker review machine with an independently
verified private archive, official PostgreSQL 18 digest, and both already signed
candidate images. No production DB URL, Docker context, activation, schema pin,
migration receipt, approval marker, deployment helper or live API is accepted.
"""
import argparse
import importlib.util
import os
from pathlib import Path
import re
import signal
import subprocess
import sys
import tempfile

_spec = importlib.util.spec_from_file_location('studio_reviewed_restore_base',
    Path(__file__).with_name('qa-studio-reviewed-restore.py'))
base = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(base)

OLD = base.OLD
NEW = 'fc80a81e9aadf204efd586481d784e51c527bb7e'
NEW_TREE = 'f922376b7a9271b198a45e5ba3e464715b0610c2'
API = 'ghcr.io/kolyagazha89/usd-2.0-api@sha256:e24da73f55fd6845d17207dc4d484a4c07ac1c9ae49ad5a84f11f10367d9d121'
FRONTEND = 'ghcr.io/kolyagazha89/usd-2.0-frontend@sha256:9b53b5a42a2d0f23228479d68b1cfb2fb52f9211429d5b831576d262ad33e580'
NEW_MANIFEST = '674505ada7719ece3a0b6322a5371219edbae2c3cfc84697785f2a8a17663a7f'
NEW_SCHEMA = '3f6ff7f24a536d5b006377f2935f13190b019277944bbe3faed44a3decddf0b4'
ADDED_MIGRATIONS = {
    '20261225200000_studio_catalog_projection':base.MIGRATION_SHA,
    '20261225210000_studio_registry_authority':'25b573ad78b490932949b39651cc327eea412eb5fb3b343a3cb9a99993f7eee4',
    '20261225220000_studio_canonical_admission':'010fbe909c15723ef9b3a0e86d62f4ca704506bcd3782932d40564db015b09b7',
    '20261225230000_studio_social_feed':'c79bdafccaef4efd12911681c2a522c57ade31c3b7ae22afd3dccc626959e296',
    '20261225235000_studio_portfolio_stage':'98fe4193299d20250470c6aa925bf8c06dad58f7554bfad48e86c7ee5ae4bc05',
    '20261226000000_studio_portfolio_authority':'7501723b8f4d1cb8467cc0f36b03c8974a32586bdd912e563f1c80b99b7e31f0',
    '20261226001000_studio_portfolio_feed':'ccc32f6ccf85e5ef425f55e631ee1ee6dca7b29c610c1539987e6652b5a92c59',
}
DORMANT_TABLES = frozenset({
    'StudioFollow','StudioPortfolioStage','StudioPortfolioStagedWork',
    'StudioPortfolioAuthority','StudioPortfolioWork','StudioPortfolioAsset',
    'StudioPortfolioWorkPhoto','StudioPortfolioOperation',
})
ADDED_TABLES = DORMANT_TABLES | {'StudioCatalogEntry','StudioRegistry','StudioFeedWork'}

# Hash complete original Prisma records (incl. timing and identity), not just
# names/checksums. Only hashes leave the local database; no rows reach logs.
HISTORICAL_ROWS_SQL = '''SELECT encode(sha256(convert_to(coalesce(string_agg(h,'' ORDER BY h COLLATE "C"),''),'UTF8')),'hex')
 FROM (SELECT encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex') AS h
 FROM public."_prisma_migrations" t WHERE migration_name<'20261225200000_studio_catalog_projection') old;'''

# Exact accepted, unambiguous owner mirror, including projection metadata and
# original JSON. The new reader must equal old catalogue with no active rows.
REGISTRY_SQL = '''WITH expected AS (
 SELECT c."studioId",a.id AS "applicationId",false AS active,c.payload AS "legacySnapshot",c.payload,
 NULL::timestamptz AS "activatedAt",c."directoryCandidate",c."publicCertified",c."verifiedOn",
 c."cityKey",c."displayCity",c."nameKey",c."searchKeys",c."sortOrder",c."publicMeta",NULL::integer AS "standalonePosition"
 FROM public."StudioCatalogEntry" c
 JOIN public."StudioApplication" a ON a."partnerId"=c."studioId" AND a.state='ACCEPTED'
 AND c."studioId"='studio-'||a.id WHERE c."unambiguous"
 ), mirror AS (
 SELECT "studioId","applicationId",active,"legacySnapshot",payload,"activatedAt","directoryCandidate",
 "publicCertified","verifiedOn","cityKey","displayCity","nameKey","searchKeys","sortOrder","publicMeta","standalonePosition"
 FROM public."StudioRegistry"
 ), diff AS ((SELECT * FROM expected EXCEPT ALL SELECT * FROM mirror)
 UNION ALL (SELECT * FROM mirror EXCEPT ALL SELECT * FROM expected)),
 viewdiff AS ((SELECT * FROM public."StudioCatalogEntry" EXCEPT ALL SELECT * FROM public."StudioCatalogueReadSource")
 UNION ALL (SELECT * FROM public."StudioCatalogueReadSource" EXCEPT ALL SELECT * FROM public."StudioCatalogEntry"))
 SELECT NOT EXISTS(SELECT 1 FROM diff) AND NOT EXISTS(SELECT 1 FROM viewdiff);'''

# Independently derive all work identity/alias/search keys from the still
# authoritative legacy catalogue. No hidden or ambiguous studio projection,
# duplicate work identity or stale present key may survive initial backfill.
FEED_SQL = '''WITH candidates AS (
 SELECT c."studioId", CASE WHEN ids.canonical IS NULL THEN 'route:'||routes.route ELSE 'uuid:'||ids.canonical END identity,
 routes.route, c."cityKey",
 ARRAY(SELECT public.usd_studio_search_key(s#>>'{}') FROM jsonb_array_elements(
 CASE WHEN jsonb_typeof(c.payload->'studioProfile'->'services')='array'
 THEN c.payload->'studioProfile'->'services' ELSE '[]'::jsonb END) s WHERE jsonb_typeof(s)='string') AS services,
 public.usd_studio_search_key(concat_ws(' ',c.payload->>'name',w.work->>'title',
 c.payload->'studioProfile'->>'services')) AS search_key
 FROM public."StudioCatalogEntry" c
 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(c.payload->'studioProfile'->'works')='array'
 THEN c.payload->'studioProfile'->'works' ELSE '[]'::jsonb END) WITH ORDINALITY AS w(work,ord)
 CROSS JOIN LATERAL (SELECT CASE WHEN jsonb_typeof(w.work->'id')='string' AND
 w.work->>'id'~*'^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' THEN lower(w.work->>'id') END AS canonical) ids
 CROSS JOIN LATERAL (SELECT CASE WHEN jsonb_typeof(w.work->'legacyKey')='string' AND
 w.work->>'legacyKey'~'^project-[1-8]$' THEN w.work->>'legacyKey' ELSE coalesce(ids.canonical,'project-'||w.ord) END AS route) routes
 WHERE c."directoryCandidate" AND c."unambiguous" AND jsonb_typeof(w.work)='object'
 AND NOT EXISTS(SELECT 1 FROM public."StudioCatalogEntry" other
 WHERE other."studioId"=c."studioId" AND other."sourcePosition"<>c."sourcePosition")
 ), expected AS (
 SELECT "studioId",identity,min(route),"cityKey",services,min(search_key),true
 FROM candidates GROUP BY "studioId",identity,"cityKey",services HAVING count(*)=1
 ), actual AS (
 SELECT "studioId",identity,"routeKey","cityKey","serviceKeys","searchKey",present FROM public."StudioFeedWork"
 ), diff AS ((SELECT * FROM expected EXCEPT ALL SELECT * FROM actual)
 UNION ALL (SELECT * FROM actual EXCEPT ALL SELECT * FROM expected))
 SELECT NOT EXISTS(SELECT 1 FROM diff) AND NOT EXISTS(
 SELECT sequence FROM public."StudioFeedWork" GROUP BY sequence HAVING sequence<=0 OR count(*)<>1);'''

DORMANT_SQL = 'SELECT NOT EXISTS(' + ' UNION ALL '.join(
    'SELECT 1 FROM public."' + name + '"' for name in sorted(DORMANT_TABLES)) + ');'

# Every trigger from the exact seven SQL files must be present, enabled for
# ordinary application sessions and associated with the expected public function.
TRIGGERS = (
 ('SiteSettings','SiteSettings_refresh_studio_catalog','usd_refresh_studio_catalog',29,False),
 ('SiteSettings','SiteSettings_studio_registry_floor','usd_studio_legacy_source_guard',27,False),
 ('StudioRegistry','StudioRegistry_guard','usd_studio_registry_guard',31,False),
 ('StudioCatalogEntry','StudioCatalogEntry_refresh_feed','usd_studio_feed_after_source',29,False),
 ('StudioRegistry','StudioRegistry_refresh_feed','usd_studio_feed_after_source',29,False),
 ('StudioPortfolioAuthority','StudioPortfolioAuthority_guard','usd_studio_portfolio_authority_guard',31,False),
 ('StudioRegistry','StudioRegistry_portfolio_floor','usd_studio_portfolio_registry_floor',19,False),
 ('StudioApplication','StudioApplication_portfolio_floor','usd_studio_portfolio_application_floor',19,False),
 ('StudioPortfolioWork','StudioPortfolioWork_floor','usd_studio_portfolio_work_floor',27,False),
 ('StudioPortfolioWork','StudioPortfolioWork_revision','usd_studio_portfolio_work_revision',21,False),
 ('StudioPortfolioWork','StudioPortfolioWork_photo_guard','usd_studio_portfolio_work_photo_guard',21,True),
 ('StudioPortfolioWorkPhoto','StudioPortfolioWorkPhoto_guard','usd_studio_portfolio_work_photo_guard',29,True),
 ('StudioPortfolioStage','StudioPortfolioStage_active_floor','usd_studio_portfolio_stage_floor',31,False),
 ('StudioPortfolioStagedWork','StudioPortfolioStagedWork_active_floor','usd_studio_portfolio_stage_floor',31,False),
 ('StudioPortfolioAuthority','StudioPortfolioAuthority_activation_proof','usd_studio_portfolio_activation_proof',5,True),
 ('StudioPortfolioOperation','StudioPortfolioOperation_immutable','usd_studio_portfolio_history_floor',27,False),
 ('StudioPortfolioAsset','StudioPortfolioAsset_immutable','usd_studio_portfolio_history_floor',27,False),
 ('StudioPortfolioWork','StudioPortfolioWork_refresh_feed','usd_studio_feed_after_portfolio_work',29,False),
 ('StudioPortfolioAuthority','StudioPortfolioAuthority_refresh_feed','usd_studio_feed_after_portfolio_authority',21,False),
)
TRIGGER_SQL = '''WITH expected(tab,trig,fn,kind,deferred) AS (VALUES ''' + ','.join(
    f"('{table}','{trigger}','{fn}',{kind},{str(deferred).lower()})" for table,trigger,fn,kind,deferred in TRIGGERS
    ) + ''') SELECT NOT EXISTS(SELECT 1 FROM expected e WHERE NOT EXISTS(
 SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_proc p ON p.oid=t.tgfoid
 WHERE c.relnamespace='public'::regnamespace AND c.relname=e.tab AND t.tgname=e.trig
 AND p.pronamespace='public'::regnamespace AND p.proname=e.fn AND t.tgtype=e.kind
 AND NOT t.tgisinternal AND t.tgenabled IN ('O','A') AND t.tgdeferrable=e.deferred AND t.tginitdeferred=e.deferred));'''

# Write a synthetic card *inside the isolated restored copy*, using the old
# JSON writer shape only, and roll back. The sequence may allocate a number
# (PostgreSQL sequences are nontransactional); all table data must stay identical.
WRITER_SQL = '''BEGIN;
INSERT INTO public."SiteSettings"(id,branding,homepage,stream,"liveResults",navigation,contacts,social,seo,legal,footer,registration,partners,"updatedAt")
 VALUES('default','{}','{}','{}','{}','{}','{}','{}','{}','{}','{}','{}',
 '[{"id":"__usd_restore_writer_probe_841__","tier":"STUDIO","name":"Synthetic restore probe","isPublished":true,"isActive":true,"studioProfile":{"city":"Lab","services":["Test"],"works":[{"title":"Test rollback","legacyKey":"project-1"}]}}]'::jsonb,now())
 ON CONFLICT(id) DO UPDATE SET partners=EXCLUDED.partners;
SELECT (SELECT count(*) FROM public."StudioCatalogEntry")=1 AND EXISTS(
 SELECT 1 FROM public."StudioCatalogEntry" WHERE "studioId"='__usd_restore_writer_probe_841__')
 AND (SELECT count(*) FROM public."StudioFeedWork" WHERE present)=1 AND EXISTS(
 SELECT 1 FROM public."StudioFeedWork" WHERE "studioId"='__usd_restore_writer_probe_841__' AND identity='route:project-1'
 AND "routeKey"='project-1' AND present)
 AND NOT EXISTS(SELECT 1 FROM public."StudioRegistry" WHERE active OR "standalonePosition" IS NOT NULL);
ROLLBACK;'''


def verify_image_manifest(payload):
    base.require(isinstance(payload,dict) and set(payload)=={'migrations','schema','config','lock'},'Invalid candidate image manifest')
    entries=payload['migrations']
    base.require(base.manifest_digest(entries)==NEW_MANIFEST and len(entries)==125 and
                 all(entries.get(name)==checksum for name,checksum in ADDED_MIGRATIONS.items()),
                 'Candidate migration bytes differ from exact reviewed #841 source')
    base.require((payload['schema'],payload['config'],payload['lock'])==(NEW_SCHEMA,base.NEW_CONFIG,base.MIGRATION_LOCK),
                 'Candidate Prisma schema/config/lock differ from reviewed source')
    old={name:checksum for name,checksum in entries.items() if name not in ADDED_MIGRATIONS}
    base.require(len(old)==118 and base.manifest_digest(old)==base.OLD_MANIFEST,'Unexpected predecessor migration bytes')
    return old,entries


class DockerLab841(base.DockerLab):
    candidate_api=API
    candidate_revision=NEW
    verify_candidate_manifest=staticmethod(verify_image_manifest)

    def require_separate_review_host(self):
        # A recognized USD deployer is never a review machine, even if its
        # Compose stack is stopped. The local Docker inventory is read-only.
        base.require(not any(Path(p).exists() for p in (
            '/etc/usd-deployer','/usr/local/sbin/usd-release-approved',
            '/usr/local/libexec/usd-deploy-status',
        )), 'Recognized production deploy host is not a review machine')
        for command,formatter in ((['ps','-a'],'{{.Names}}'),
                                  (['volume','ls'],'{{.Name}}'),
                                  (['network','ls'],'{{.Name}}')):
            names=self.run([*command,'--format',formatter],capture=True,description='Read-only review host inventory').splitlines()
            base.require(not any(name=='usd-home' or name.startswith(('usd-home-','usd-home_')) for name in names),
                         'Recognized production Docker resources on review host')
            labelled=self.run([*command,'--filter','label=com.docker.compose.project=usd-home','--format',formatter],
                              capture=True,description='Read-only review host label inspection')
            base.require(not labelled,'Recognized production Docker project on review host')

    def prepare(self):
        self.require_separate_review_host()
        # Both published image identities required; frontend never starts.
        self.inspect_image(FRONTEND,NEW)
        return super().prepare()

    def historical_rows(self):
        digest=self.sql(HISTORICAL_ROWS_SQL)
        base.require(base.HEX.fullmatch(digest),'Original Prisma records fingerprint invalid')
        return digest

    def verify_studio_state(self):
        self.projection()
        for statement,reason in (
            (REGISTRY_SQL,'Dormant registry mirror or catalogue reader mismatch'),
            (FEED_SQL,'Legacy feed projection or key mismatch'),
            (DORMANT_SQL,'Follow/stage/portfolio authority contains unexpected records'),
            (TRIGGER_SQL,'Missing, disabled or unexpected Studio trigger'),
        ):
            base.require(self.sql(statement)=='t',reason)

    def verify_legacy_writer_rollback(self):
        base.require(self.sql(WRITER_SQL)=='t','Old CMS writer projection failed inside disposable rollback transaction')


def exercise(lab,archive):
    try:
        old,new=lab.prepare()
        lab.restore(archive)
        base.require(lab.sql("SHOW server_encoding;")=="UTF8", "Studio migration requires UTF8 PostgreSQL")
        lab.history(old)
        names=lab.tables()
        base.require(not (set(names)&ADDED_TABLES),'Restore is not the exact predecessor schema')
        history=lab.historical_rows()
        before=lab.snapshot(names)
        lab.migrate()
        lab.history(new)
        base.require(lab.historical_rows()==history,'Original Prisma records changed')
        all_names=lab.tables()
        base.require(set(all_names)==set(names)|ADDED_TABLES,'Unexpected application relation change')
        base.require(lab.snapshot(names)==before,'Existing canonical rows, counts or physical relations changed')
        lab.verify_studio_state()
        after=lab.snapshot(all_names)
        lab.verify_legacy_writer_rollback()
        lab.history(new)
        base.require(lab.historical_rows()==history,'Original Prisma records changed during writer probe')
        base.require(lab.snapshot(all_names)==after,'Old writer transaction did not roll back all application rows')
        lab.verify_studio_state()
        return len(names)
    finally:
        lab.cleanup()


def main(argv=None):
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--archive',required=True,type=Path)
    parser.add_argument('--archive-sha256',required=True)
    parser.add_argument('--postgres-image',required=True,help='Previously verified local postgres@sha256:<digest>')
    args=parser.parse_args(argv)
    base.require(re.fullmatch(r'postgres@sha256:[a-f0-9]{64}',args.postgres_image),'Expected official immutable PostgreSQL image reference')
    def interrupted(*_):
        raise InterruptedError('Rehearsal interrupted')
    for sig in (signal.SIGINT,signal.SIGTERM):signal.signal(sig,interrupted)
    with base.verified_archive(args.archive,args.archive_sha256) as archive:
        with tempfile.TemporaryDirectory(prefix='usd-studio-841-lab-cli-') as config:
            lab=DockerLab841(config,args.postgres_image)
            lab.require_separate_review_host()
            lab.require_restore_capacity(os.fstat(archive.fileno()).st_size)
            relations=exercise(lab,archive)
    print(f'PASS: exact isolated Studio #841 restore {OLD[:7]} -> {NEW[:7]}; 118 -> 125 migrations; '
          f'{relations} pre-existing relations unchanged; dormant registry, reader, feed, trigger and legacy writer rollback verified; laboratory removed.')
    print('REHEARSAL ONLY: no production release, receipt or authorization. Verify signed images separately.')
    return 0


if __name__=='__main__':
    try:sys.exit(main())
    except base.Refused as exc:
        print('Studio #841 rehearsal refused: '+str(exc),file=sys.stderr);sys.exit(1)
    except (OSError,ValueError,TypeError,KeyError,subprocess.SubprocessError,InterruptedError):
        print('Studio #841 rehearsal refused: local archive/runtime verification failed',file=sys.stderr);sys.exit(1)
