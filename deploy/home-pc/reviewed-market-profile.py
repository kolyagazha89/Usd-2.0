#!/usr/bin/python3 -I
"""Exact Market #847 semantic rehearsal profile (import-only, no live adapter).

The caller supplies a trusted, isolated database query adapter. Never executes
migration SQL or changes history, pin, flags, providers or runtime state.
"""
import hashlib
import json
import re
from pathlib import Path
import runpy

OLD_SHA='fc80a81e9aadf204efd586481d784e51c527bb7e'
CANDIDATE_SHA='fed760e208076567644d175f695295637e65b9ed'
OLD_MANIFEST='674505ada7719ece3a0b6322a5371219edbae2c3cfc84697785f2a8a17663a7f'
NEW_MANIFEST='f25b11855366cb1aedf441e0490f9b689d9ce4779b4b0bafa327d6ff73b8137f'
OLD_SCHEMA='3f6ff7f24a536d5b006377f2935f13190b019277944bbe3faed44a3decddf0b4'
NEW_SCHEMA='35808fa8393d5b0e5336564319eee173da4003929e7ec2630f9c522a630bced9'
CONFIG='0b1f514d44e776296ba4a1d1fdb02752656486ff335497652f40f49e66392f8f'
LOCK='99836963713b4f5b269ad49af0ed3d7b0b2e336115c2f92dc9ac683d139d0900'
SEEDS={'seed.ts':'86f1f87ec73ea03caf0cd51e8c164f342d7540434ec29e414739d13930bbade5',
       'test-seed.ts':'4d0eabe932a152a5c4a8e69335311e43bc6edf3109cce64fc002036d6250a139'}
OLD_ALIASES=["20261223120000_market_provider_test_attempt","20261224010000_market_provider_test_fulfillment","20261224080000_market_shipping_profiles","20261224083000_market_accepted_delivery_quote","20261224090000_market_cdek_sandbox_shipment","20261224103000_market_provider_test_refund","20261224120000_market_cdek_sandbox_action","20261224190000_market_provider_physical_returns","20261225120000_market_provider_return_evidence","20261225140000_market_provider_split_evidence","20261225153000_market_post_issue_test_intent","20261225160000_market_additional_partial_refund_intent","20261225170000_market_split_settlement_intent","20261225172000_market_global_receipt_scope_interlock","20261225175000_market_split_refund_intent","20261225180000_market_return_disposition","20261225190000_market_cdek_test_handover","20261225230000_market_stock_writeoff_documents"]
ADDED_TABLES=set(["MarketProviderTestAttempt","MarketProviderTestFulfillment","MarketSkuShippingProfile","MarketWarehouseShippingOrigin","MarketAcceptedDeliveryQuote","MarketCdekSandboxShipment","MarketProviderTestRefund","MarketCdekSandboxAction","MarketProviderReturnEvidence","MarketProviderSettlementEvidence","MarketProviderReceiptIdentity","MarketProviderFiscalDocumentEvidence","MarketProviderPostIssueIntent","MarketProviderPostIssueHint","MarketProviderAdditionalRefundIntent","MarketProviderAdditionalRefundHint","MarketProviderSplitSettlementIntent","MarketProviderSplitSettlementHint","MarketProviderReceiptScopeClaim","MarketProviderSplitRefundIntent","MarketProviderSplitRefundHint","MarketCdekSandboxHandover","MarketWriteoffDocument","MarketWriteoffLine","MarketCommercialOrder","MarketCommercialOrderLine","MarketCommercialStockLink","MarketCommercialPaymentIntent","MarketSkuMarkingApproval","MarketMarkingGtinBinding","MarketMarkedReceiptProof","MarketMarkedUnit","MarketMarkedVerification","MarketMarkedUnitClaim","MarketMarkedUnitPosition","MarketMarkedTransferEvent","MarketSkuFiscalApproval","MarketCommercialDeliveryDraft","MarketCommercialFulfillment","MarketCommercialPickupProof","MarketCommercialFiscalReceipt","MarketCommercialHandover","MarketCommercialHandoverLine","MarketCommercialRefundIntent","MarketCommercialRefundLine","MarketCommercialCdekShipment","MarketCommercialCdekShipmentLine","MarketCommercialCdekReturn","MarketCommercialCdekReturnRequest","MarketMarkedSaleCheck","MarketCommercialExternalRefundProof","MarketMarkedSettlementPlan","MarketMarkedSettlementPlanUnit"])
ADDED_TRIGGERS={tuple(x) for x in [["MarketProviderTestAttempt","market_provider_test_attempt_identity"],["MarketAcceptedDeliveryQuote","market_accepted_delivery_quote_identity"],["MarketCdekSandboxShipment","market_cdek_shipment_identity"],["MarketCdekSandboxAction","market_cdek_action_identity"],["MarketProviderReturnEvidence","market_return_evidence_lock"],["MarketProviderReceiptIdentity","market_receipt_identity_shop"],["MarketProviderReceiptIdentity","market_receipt_identity_lock"],["MarketProviderTestRefund","market_preissue_refund_receipt_owner"],["MarketProviderFiscalDocumentEvidence","market_fiscal_document_evidence_lock"],["MarketProviderSettlementEvidence","market_settlement_evidence_lock"],["MarketProviderPostIssueIntent","market_post_issue_intent_guard"],["MarketProviderPostIssueHint","market_post_issue_hint_guard"],["MarketProviderAdditionalRefundIntent","market_additional_refund_intent_guard"],["MarketProviderAdditionalRefundHint","market_additional_refund_hint_guard"],["MarketProviderSplitSettlementIntent","market_split_settlement_intent_guard"],["MarketProviderSplitSettlementHint","market_split_settlement_hint_guard"],["MarketProviderReceiptScopeClaim","market_scope_claim_immutable"],["MarketProviderReceiptIdentity","market_scope_from_identity"],["MarketProviderSettlementEvidence","market_scope_from_settlement"],["MarketProviderSplitSettlementHint","market_scope_from_split_hint"],["MarketProviderPostIssueHint","market_scope_from_single_hint"],["MarketProviderSplitRefundIntent","market_split_refund_intent_guard"],["MarketProviderSplitRefundHint","market_split_refund_hint_guard"],["MarketSandboxReturn","market_provider_return_disposition_guard"],["MarketCdekSandboxHandover","market_cdek_handover_identity"],["MarketCommercialDeliveryDraft","MarketCommercialDeliveryDraft_immutable"],["MarketCommercialExternalRefundProof","MarketCommercialExternalRefundProof_immutable"],["MarketCommercialRefundIntent","MarketCommercialRefundIntent_external_immutable"],["MarketCommercialExternalRefundProof","MarketCommercialExternalRefundProof_bound"],["MarketCommercialFiscalReceipt","MarketCommercialFiscalReceipt_external_immutable"]]}
CHECK=runpy.run_path(str(Path(__file__).with_name('rehearse-schema-data-check.py')))
require=CHECK['require']

META_SQL="""SELECT coalesce(json_agg(json_build_object('table',c.relname,'name',con.conname,
'definition',pg_get_constraintdef(con.oid,true),'validated',con.convalidated)
ORDER BY c.relname,con.conname),'[]') FROM pg_constraint con
JOIN pg_class c ON c.oid=con.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public'"""
TRIGGER_SQL="""SELECT coalesce(json_agg(json_build_object('table',c.relname,'name',t.tgname,
'definition',pg_get_triggerdef(t.oid,true),'enabled',t.tgenabled)
ORDER BY c.relname,t.tgname),'[]') FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT t.tgisinternal"""

def canonical_hash(value):
    return hashlib.sha256(json.dumps(value,sort_keys=True,separators=(',',':'),ensure_ascii=True).encode()).hexdigest()

def validate_manifests(old,new):
    require(type(old) is dict and type(new) is dict and len(old)==125 and len(new)==152
            and canonical_hash(old)==OLD_MANIFEST and canonical_hash(new)==NEW_MANIFEST,
            'Exact #841 → #847 125-to-152 migration manifest required')
    require(all(new.get(k)==v for k,v in old.items()) and sorted(new)[:125]==sorted(old),
            'Historical migration bytes or order changed')
    require(not set(OLD_ALIASES)&set(new),'Renamed pending alias must not appear')

def manifests_from_plan(plan):
    # The generic planner binds the actual final commits/trees/OCI digests, so
    # a reviewed UI-only merge can move SHA without changing this SQL profile.
    # This function independently rejects changed SQL/schema/config/seed data.
    require(type(plan) is dict and plan.get('protocol')==2 and
            plan.get('scope')=={'plan_only':True,'live_apply':False,'feature_activation':False},
            'Generic reviewed exact-source plan required')
    maps=[]
    for key,schema in (('old',OLD_SCHEMA),('new',NEW_SCHEMA)):
        snapshot=plan[key]
        require(snapshot['schema_sha256']==schema and snapshot['config_sha256']==CONFIG
                and snapshot['lock_sha256']==LOCK and snapshot['seeds']==SEEDS,
                'Reviewed Prisma schema/config/lock/seed bytes changed')
        rows=snapshot['migrations']
        require(type(rows) is list and all(type(r) is dict and set(r)=={'name','sha256'} for r in rows),
                'Unexpected ordered manifest')
        mapping={r['name']:r['sha256'] for r in rows}
        require(len(mapping)==len(rows) and list(mapping)==sorted(mapping),'Duplicate or reordered migration')
        maps.append(mapping)
    validate_manifests(*maps)
    return tuple(maps)

def exact_history(db,expected):
    raw=db.json(CHECK['HISTORY_SQL'])
    require(isinstance(raw,list) and not any(r.get('name') in OLD_ALIASES for r in raw),
            'Historical unmerged Market aliases present; separate review required')
    validated=CHECK['history'](raw)
    mapping={k:v['checksum'] for k,v in validated.items() if not k.startswith('!audit:')}
    require(mapping==expected,'Exact complete migration history mismatch')
    return validated

def rows_by_name(rows):
    require(isinstance(rows,list) and len(rows)<=16384,'Invalid database catalog evidence')
    result={}
    for r in rows:
        key=(r['table'],r['name'])
        require(key not in result,'Duplicate catalog object')
        result[key]=r
    return result

def capture_before(db,old,new):
    validate_manifests(old,new)
    history=exact_history(db,old)
    baseline=CHECK['snapshot'](db)
    require(set(baseline['tables']).isdisjoint(ADDED_TABLES),'Market candidate objects already exist')
    constraints=rows_by_name(db.json(META_SQL))
    triggers=rows_by_name(db.json(TRIGGER_SQL))
    require(not set(triggers)&ADDED_TRIGGERS,'Unexpected candidate trigger already present')
    return {'baseline':baseline,'history':history,'constraints':[constraints[k] for k in sorted(constraints)],'triggers':[triggers[k] for k in sorted(triggers)]}

# Logical source-to-archive proof: PostgreSQL restore allocates different OIDs.
# Compare actual table/column semantics, row multisets and previous records, not
# physical OID values across two clusters. Within one DB verify_after retains
# the stronger physical identity checks.
LOGICAL_COLUMNS_SQL="""SELECT json_agg(json_build_object('table',c.relname,'kind',c.relkind,
 'name',a.attname,'type',format_type(a.atttypid,a.atttypmod),
 'notnull',a.attnotnull,'generated',a.attgenerated,'identity',a.attidentity,
 'collation',CASE WHEN a.attcollation=0 THEN '' ELSE cn.nspname||'.'||co.collname END)
 ORDER BY c.relname COLLATE "C",a.attnum) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 JOIN pg_attribute a ON a.attrelid=c.oid LEFT JOIN pg_collation co ON co.oid=a.attcollation
 LEFT JOIN pg_namespace cn ON cn.oid=co.collnamespace
 WHERE n.nspname='public' AND c.relkind IN ('r','p') AND a.attnum>0 AND NOT a.attisdropped"""

# PostgreSQL 18 pg_dump/pg_restore can reparse an implicit varchar[] -> text[]
# coercion as per-element varchar -> text instead. Only the thirteen observed,
# migration-pinned checks below may use this equivalence; no generic cast,
# whitespace, expression or constraint-name normalization is allowed.
# The same exact column metadata and constraint flags are independently checked.
REVIEWED_VARCHAR_CHECKS={
 ('GarageCommentReplyReport','GarageCommentReplyReport_decision_check'):('decision',16,False,('DISMISS','HIDE')),
 ('GarageCommentReplyReport','GarageCommentReplyReport_reason_check'):('reason',16,True,('SPAM','ABUSE','OTHER')),
 ('GarageCommentReplyReport','GarageCommentReplyReport_state_check'):('state',16,True,('OPEN','CLOSED')),
 ('MarketTransferOperation','MarketTransferOperation_kind_check'):('kind',16,True,('DISPATCH','RECEIVE','RETURN')),
 ('ProfileLinkRequest','ProfileLinkRequest_status_check'):('status',16,True,('PENDING','APPROVED','REJECTED','CONFLICT')),
 ('StudioCommentReport','StudioCommentReport_decision_check'):('decision',7,False,('DISMISS','HIDE')),
 ('StudioCommentReport','StudioCommentReport_reason_check'):('reason',5,True,('SPAM','ABUSE','OTHER')),
 ('StudioCommentReport','StudioCommentReport_state_check'):('state',6,True,('OPEN','CLOSED')),
 ('StudioWorkComment','StudioWorkComment_state_check'):('state',8,True,('VISIBLE','REMOVED','HIDDEN')),
 ('TeamMembership','TeamMembership_status_check'):('status',16,True,('PENDING','APPROVED','REJECTED','LEFT')),
 ('TeamPost','TeamPost_kind_check'):('kind',16,True,('NEWS','ACHIEVEMENT')),
 ('TeamPost','TeamPost_status_check'):('status',16,True,('DRAFT','IN_REVIEW','PUBLISHED')),
 ('VenueReturnReview','VenueReturnReview_status_check'):('status',16,True,('PENDING','DEFERRED','APPROVED','APPLIED')),
}
REVIEWED_CHECK_SQL="""SELECT coalesce(json_agg(json_build_object('table',c.relname,'name',con.conname,
'pretty',pg_get_constraintdef(con.oid,true),'plain',pg_get_constraintdef(con.oid,false),
'expr',pg_get_expr(con.conbin,con.conrelid,false),'type',con.contype,
'validated',con.convalidated,'enforced',con.conenforced,'noinherit',con.connoinherit,
'local',con.conislocal,'inherit_count',con.coninhcount,'parent',con.conparentid::text,
'columns',(SELECT json_agg(a.attname ORDER BY k.ordinality) FROM unnest(con.conkey) WITH ORDINALITY AS k(num,ordinality)
 JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum=k.num)) ORDER BY c.relname,con.conname),'[]')
FROM pg_constraint con JOIN pg_class c ON c.oid=con.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND (c.relname,con.conname) IN ("""+','.join("('%s','%s')"%pair for pair in REVIEWED_VARCHAR_CHECKS)+")"

def check_forms(column,members):
    # Both pretty and plain forms are generated from closed, reviewed literals;
    # every byte, literal order, cast, equality, ANY and parenthesis must match.
    literals=', '.join("'"+m+"'::character varying" for m in members)
    text_literals=', '.join("'"+m+"'::character varying::text" for m in members)
    plain_text_literals=', '.join("('"+m+"'::character varying)::text" for m in members)
    source_plain='CHECK ((('+column+')::text = ANY ((ARRAY['+literals+'])::text[])))'
    restored_plain='CHECK ((('+column+')::text = ANY (ARRAY['+plain_text_literals+'])))'
    return (
        ('CHECK ('+column+'::text = ANY (ARRAY['+literals+']::text[]))',source_plain,source_plain[7:-1]),
        ('CHECK ('+column+'::text = ANY (ARRAY['+text_literals+']))',restored_plain,restored_plain[7:-1]),
    )

def logical_constraints(columns,constraints,details):
    current=rows_by_name(constraints);actual=rows_by_name(details);columnmap=rows_by_name(columns)
    require(set(actual)==set(REVIEWED_VARCHAR_CHECKS) and set(REVIEWED_VARCHAR_CHECKS)<=set(current),
            'Reviewed logical CHECK set missing or changed')
    normalized={}
    for pair,(column,length,notnull,members) in REVIEWED_VARCHAR_CHECKS.items():
        row=current[pair];d=actual[pair];col=columnmap.get((pair[0],column))
        require(col=={'table':pair[0],'kind':'r','name':column,'type':f'character varying({length})',
                      'notnull':notnull,'generated':'','identity':'','collation':'pg_catalog.default'},
                'Reviewed logical CHECK column metadata changed')
        require(set(row)=={'table','name','definition','validated'} and row['validated'] is True
                and set(d)=={'table','name','pretty','plain','expr','type','validated','enforced','noinherit','local','inherit_count','parent','columns'}
                and d['type']=='c' and d['validated'] is True and d['enforced'] is True and d['noinherit'] is False
                and d['local'] is True and type(d['inherit_count']) is int and d['inherit_count']==0 and d['parent']=='0'
                and d['columns']==[column] and d['pretty']==row['definition'],
                'Reviewed logical CHECK metadata changed')
        require((d['pretty'],d['plain'],d['expr']) in check_forms(column,members),
                'Unreviewed logical CHECK expression')
        normalized[pair]={**row,'definition':{'kind':'pg18-varchar-text-membership-v1','column':column,'members':list(members)}}
    # All other constraints, and original array order, remain byte-exact. No
    # mutation of baseline; verify_after still compares raw in-cluster DDL.
    return [normalized.get((r['table'],r['name']),r) for r in constraints]

def logical_receipt(db,baseline):
    columns=db.json(LOGICAL_COLUMNS_SQL)
    require(isinstance(columns,list) and len(columns)==sum(len(t['columns']) for t in baseline['baseline']['tables'].values()),
            'Incomplete logical column projection')
    return canonical_hash({'columns':columns,'history':baseline['history'],
        'hashes':baseline['baseline']['hashes'],'constraints':logical_constraints(columns,baseline['constraints'],db.json(REVIEWED_CHECK_SQL)),'triggers':baseline['triggers']})


def verify_after(db,baseline,old,new):
    validate_manifests(old,new)
    exact_history(db,new)
    CHECK['verify'](db,baseline['baseline'])
    actual=set(CHECK['metadata'](db.json(CHECK['METADATA_SQL'])))
    require(actual==set(baseline['baseline']['tables'])|ADDED_TABLES,'Unexpected relation addition/removal')
    constraints=rows_by_name(db.json(META_SQL));triggers=rows_by_name(db.json(TRIGGER_SQL))
    old_constraints=rows_by_name(baseline['constraints']);old_triggers=rows_by_name(baseline['triggers'])
    require(all(constraints.get(k)==v for k,v in old_constraints.items()),'Historical constraint changed')
    require(all(triggers.get(k)==v for k,v in old_triggers.items()),'Historical trigger changed')
    require(set(triggers)-set(old_triggers)==ADDED_TRIGGERS,'Exact new trigger set mismatch')
    require(all(triggers[k]['enabled']=='O' for k in ADDED_TRIGGERS),'Candidate trigger disabled or wrong mode')
    require(all(v['validated'] is True for k,v in constraints.items() if k not in old_constraints),
            'Unvalidated new constraint')
    # This candidate introduces dormant commercial tables. No existing data may
    # magically become a provider/payment/receipt/marked-unit operation.
    query='SELECT json_object_agg(name,n) FROM ('+' UNION ALL '.join("SELECT '"+t+"'::text AS name,count(*) AS n FROM public."+CHECK['quoted'](t) for t in sorted(ADDED_TABLES))+') q'
    counts=db.json(query)
    require(set(counts)==ADDED_TABLES and all(type(v) is int and v==0 for v in counts.values()),
            'Unexpected populated new commercial/provider tables')
    return {'historical_relation_count':len(baseline['baseline']['tables'])-1,
            'new_table_count':len(ADDED_TABLES),'new_trigger_count':len(ADDED_TRIGGERS),
            'exact_complete_history':152,'old_rows_preserved':True,'new_ledgers_empty':True}
