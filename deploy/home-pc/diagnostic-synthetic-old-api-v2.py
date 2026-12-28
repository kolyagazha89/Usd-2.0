#!/usr/bin/python3 -I
"""Private, archive-only logical receipt diagnosis. No live DB or SQL migration."""
import contextlib, hashlib, itertools, json, os, re, runpy, secrets, selectors, stat, subprocess, sys, time
from pathlib import Path
INSTALL=Path('/usr/local/libexec/usd-reviewed-market-lab')
SELF=INSTALL/'diagnostic-synthetic-old-api-v2.py'
DIAGNOSTIC=INSTALL/'diagnostic-rehearse.py'
DIAGNOSTIC_SHA='dbf05a75af61562951e9f1be94141175e0b5833e4d23e1dacf91c5ae166f77e0'
FILES={'reviewed-market-archive.py':'87e67d94122941ff5919a15db4a2348d21f274d261c5abab164ea9aab48a1692','reviewed-complex-plan.py':'38ad9e158f24f47eacea752e8f89e11c9305c67f13a7cd84c87e16ec2e43f7ec','reviewed-market-profile.py':'7e92cb74bc5743d33b0d3ba619f3b412a4d0152da6eaa15a80dcf04faf2a5b4b','rehearse-schema-data-check.py':'b2c373d1b11f5948deedeae13e7486a9be081c5b1a8ee2fe3e9c1cf8859310f8'}
OLD_REVISION='f0a9ffc93b1e3ecb027e5cf35215587d225d5fff'
OLD_API_ID='sha256:a8fa1e3304c5a72357f48772e232ae10fe6da23c62fbdcfdfc38918e4ae72cea'
POSTGRES_ID='sha256:10a5c69a83035ab5239f5620d708520e8b28f5aa1f2b20143e6024532edadfb5'
IMAGE=re.compile(r'sha256:[a-f0-9]{64}')
OLD_MANIFEST={"20261001181717_init":"df00bc28f535929d42d9f61e5a5b628c7b3435fe1f961c8bc62861641587c475","20261001182738_add_car_plate_number":"a500ce1ca3712ccce5fe6dc7128cbdf576307a31f2840168118b9f4fe3a43f76","20261002074949_make_registration_car_optional":"aae72a2daac956f7bca2e1002cd8490c0cb1fd687bbb07a1bbc6a1124a9dd09f","20261002084655_add_import_jobs":"cac4672cede92e0050ac79b3840c2a095658c143cee83ebf06b4ad81549df45b","20261003080244_add_disqualifications":"d3bc97df094eedbce2405dd56a8b8a8d37040cad5ddcffb6f547203cde53f2dc","20261003091948_add_user_accounts":"a2eb3fc13dfb1d5c18c40d17a176990f7fdce1cef64da7dc99b993cf51fb8619","20261003103722_participant_car_profile":"b9eb711d859c0ddc5ed9c2a36acebe5006a6940345c58e4ddddaa66d80a52a8e","20261003121425_20261003150000_configuration_versions":"11b4c86406e8c953251c87b6ba7a71e2a28a1121fcacc4e8f68f4ce9da46ab76","20261003131746_add_car_registration_country":"e1b7fb267c4824b53f80dd5928cbb587f7000eae8a07cb91b12fdf43b2c38228","20261003142656_registration_multiple_cars":"3f602061861be289d2705e80009a0eea38797141e563ee0d0ffdbad2f49eb59e","20261003150000_configuration_versions":"b1130b304c7e5fe1631856966a951653e9db1fbd7feb60e35ec84e13d3ed0573","20261004150000_registration_configuration_snapshot":"d91f2a16ae94830ccbf73e4ce0cb134a7341b7c4b09cd7491dcf57046f2462d5","20261004150000_require_registration_configuration_snapshot":"6be0d701e07f94f1811995591bcb41d0792e779f3483e4a43f9c77ba982e0c74","20261004150000_seasons_stages_classes":"6bdf0ac1d9ac3fd72633e44f1b238403e58f302668b08a8e98e69f53aa405789","20261004170000_inspection_creator_audit":"259664db326b80609697ddd6dee719f215dae11d4ae324ebcaa97dcf9251f65a","20261004170000_participant_profile_and_configuration_hardening":"45c3ebe7de27f29947199ed8a8f073968acc2096dc999b96fc81eaad2562e9cc","20261004170000_refresh_session_families":"aa8f5330630e2d68315d96669086335d1bf6a8845186d7604f0c77bd02bf6ccb","20261004173000_media_uploads":"ef04267a47d6392ac10828dbd5bd99f1fc87dd72603230adb7837383163eba7d","20261004190000_results_single_attempt":"a40c36636c477aa3410db960487aa106b1513c82437b6d57473100716fdbea9f","20261004193000_record_history_constraints":"791cc257957cad04664ccdbd7b1dedfa57c00159181cb44a19622b3dbbf5d690","20261004200000_historical_result_verification":"45f63ec4073060b3228d4d274b5ebabcfd89b3897c96fa28c91ae1f107c68c00","20261004210000_registration_without_profile":"36b2f85948adb88132c3af719041424a00ba1d142e2259389fba1592516705bc","20261005000000_google_oauth":"d5403488f012d82fd3400e0edc5422db2ccb92a922e62d0348738d975519cbe6","20261005130000_site_settings":"f8452ecf73ba12e153fd9662283ddb7b0b4fac53779790cb98548ac931bcce05","20261005140000_bassrace_registration_numbers":"cec2f0c1413f3ba11605a31e2dc72e23be6393f97ce24dbf0215e69ab399dca4","20261005160000_site_settings":"848c4c2e12efd8484fd873bcf9bcce3513b539b198bf402304296dec79a14662","20261005173000_assistant_requests":"119ffec707b93af7f486324758349f41f8bf30f9ea811b4b1aa43762c1832cbe","20261005183000_normalize_historical_participant_names":"ef475943861c2d59011c93a3d52c4fcbc38c023ffc7bbc917e16be3ab5ca141f","20261005193000_site_asset_media":"be4c7a5efee26ca22819325b9be0dff677b9415d73ca7c2ba8af6d09693d5b1d","20261006190000_normalize_latin_participant_names":"19326a509914c4e9e4026035c006e83805769ade52400f6701f47b6cdd0c0753","20261006193000_normalize_all_participant_names":"0ec2ff41c7e7ff13e38e76817f08c1c54c9f29153f8c9e5babf26813ddd4a7af","20261006193030_cleanup_stage_3_4_imports":"65576488cf4d3c5ce7d9647fc3fb5b92f3ab3cfadf92c8e3f9661e5552f8628e","20261006210000_cleanup_stage_3_4_before_reimport":"c2fdb3d2b7d01b452a7a03a060e34b88271b5c9a12ca737c7a7f7b5e5a9bf42c","20261010180000_site_settings_catalogs_partners":"ac59945c4c3db8b2d3f32bb96ff230406b50b8bab5de63bad8e39e0c991d8874","20261011100000_manual_record_override":"ca0f2706bf2e6b4e0430c0880370405cbb44e794397c4ba5a07312416d56fea5","20261011150000_normalize_imported_people_and_cars":"81944d74f4e7c577a2c40307bf70c7a1fe3917b00584c814862321171273be78","20261011160000_fix_imported_zhidkov_yuri_name":"9f2f37a09fb8c4cd123b0482768decc5bd98c50e593e802fcf7347ff325b1338","20261013000000_add_stage_rules_snapshot":"d9c4b27a954d36b8f43fa9c6805db88ad855a16b0dda8e2c037745aef085ce4c","20261013190000_custom_roles":"d70b363ffc96177bb479c6f404d964ced6b6dcfb100dda21273c2e4abb3d433d","20261013193000_verification_resend_rate_limit":"f28a024069e63a0333d0c832570e9df715ace33b7643d3d7e17b5fff9172c6fd","20261014160000_stage_results_publication":"c59f32d67d3dd9129442d01eefd88a472c7ab1117db5d4adbea648ae1b91fa2f","20261014180000_registration_legal_consent_snapshot":"4bbb3421e117543ab3e4242f6ab66389eac09a150a7362c7f76684653f4ff51e","20261014190000_stage_email_notifications":"61d71c2cad766cb7df7be35a14bff3d67608cbf92f653cd91db340c5c1c4a968","20261015120000_registration_class_inspections":"56dcebf7235c01c32fdaec36909e9313861e8a85dd7fe31b54036fbb9e9ee7c3","20261015160000_add_site_settings_news":"e7e89bf63f8aecb92a58626ec0168d3a4a16b4fe39185a87061ef0588d33d2af","20261015163000_participant_stage_inspections":"927cbcfdf738d466d6e04c90a6a1934f312509cfef2db66376b41692f4c4610e","20261015180000_vehicle_stage_inspections":"bf09aca769d144c40b1c5a4ff62de329edb24385a69374984d11520050b9cdc1","20261015190000_custom_judge_role":"0b376946c94e5777affdb59b6093c4513ee12fab00248fa92f4b972d26b30725","20261015200000_component_catalog_requests":"9e1655998fa4db605200893b5c597a077852e69f13303d8f6784845870d62f2c","20261015201000_seed_component_catalog":"b867b3893b890cac1c49f90636887833043f556b37d7aad993a415a5fbbc6061","20261015220000_refine_spl_component_catalog":"e312c902ffa8c8972c24086d77989080e34b8c4e19153eeec70e1bb0358c8176","20261016010000_add_verified_current_spl_models":"1872ed1e6ac034d056cd47f0f320987a354ffb0da77cf23db20b9b0a1225f259","20261016020000_tighten_spl_brand_catalog":"fce436fa098fdf246ba397046d847ec8c9bb1f0f56986407ad4ebeb3937d9fb7","20261016120000_release_cancelled_registration_numbers":"3479c93d371adcefa14810a2f282cb72c64b3b2c03f5bae8b517d9958cf5574a","20261016140000_cleanup_orphaned_bassrace_numbers":"7576cceb6dd8fa03aab4085701bb388e113e3dd77744e3608ea2194a6b3ea959","20261017180000_normalize_homepage_brand_title":"b9fab820575109aa0010f7888eb066c6c24f3250b46d3538076db517d7b329e7","20261018200000_historical_performer_alias":"bf5a920b77dd7e3af4e17d5ca52f38d49a03113024bdb9f6c4c256f18360264c","20261019130000_global_historical_import":"b4688e716267a8e579028e28cc76ea5f4179cf21ec391bc326a48d58203d92f1","20261019140000_historical_configuration_confirmation":"95d57c62844502fb6375510d7f958cc725400df60cae6d1483b80fbbb813026b","20261019190000_canonical_bdw_name":"45fea801b6ceebf31164e3100c34d9c95be619e40906a63b376b8f5e9063c4b0","20261028150000_participant_usd_id":"88873ec9c8f94fd76269afd29109f9d26b58485584513c19e70fb6ad4273e9f1","20261028172000_configuration_catalog_entry_ids":"cae9b2ef5bcc936199dc7f0c42a1de78555b676ce0b9b949fd23f44c27dd68c9","20261030060000_team_commanders":"799dacb3500a99b5e783874130433f94dbfb29daa8ca41c89edff287782aa2f0","20261030061000_push_subscriptions":"2cfeabbcd5c10d2678ce57ee8b68a29668c1067a790d9d56941f9520e8b36f62","20261102134500_team_post_photo_gallery":"301d9d82594c42891133b7181a0db354fd8ec191251f447fc4f3685aff0330b3","20261102160000_team_inspection_affiliation":"919eaa523913495daa48d8695288a9fca1cbded6c9885ce4b351d654143e67c0","20261106153000_profile_link_requests":"3aee869fe15d56891e5319b6d129bf71470bc294a0c6a7032314f56df29a7232","20261109080000_admin_notifications":"acd05330c5ba556018f0372e7e8e97b56fc765d9835f1a0cb7dec05fc2f3906c","20261109100000_participant_merge_redirect":"3f01800cf7c96d5f31677411793cc05e7c4b98e0d4b047ecb79bc678eed6dadd","20261112183000_venue_auto_sync":"27827c108959c9c7b55bacbb92821e7d03ae0d9c9fa63a2eb8ebe17dcc9a03bf","20261115181500_venue_tls_certificate":"e9eb874f59676aabea6b399faa5bb0e32ef22410c0994f37f2e3254380a56c72","20261116180000_participant_publication_consent":"875325cb1f6aa05252c7eec49abcff2d551a6deba923abcb2f22fb612af7bc4a","20261116184500_official_protocol_consent":"2fe9761a4e767d280908de132be8f76cef52399201b2afb33ae94e50aefb9b79","20261118180000_stage_start_time_msk":"3928fad9f79ff2e5c51cdc27be9214e80886712851bd97e74cec3d1c82809806","20261119140000_manual_stage_critical_notice":"3c20027f379121dde6d47004004cf0014802b60fb0f39b8b3f10aefc554584f2","20261119173000_venue_return_review":"d2cade6e960c7ab46e51733c57a6a8365bcf003f6a61f0598717d574f126169f","20261129000000_login_attempt_bucket":"fdb85ac673c4fc6f0c236af2308f4ae3a5bf8751e5a7749250dbdc4419276f61","20261211120000_external_achievements":"7101af6248531821c0c4d85a6efa6f9020dec4a88176cf1013aca6ad063f0650","20261211164000_external_achievement_review":"e441d6514900ee9705afe9b0a916cf180041d2a8148b9e288ce8cd6cac9b5a2d","20261211170000_external_achievement_proof":"e63c4b9df373c7f7c7bff93c92868981350714ae766c84ec33312cb4e083dee4","20261211182000_approved_season_classification":"00027de948465484804c999b43863a80a5d39c07eb1059de96ba2501935e5c66","20261211184500_season_classification_participant_retention":"05bbb064835307b5d0191ba12582f5effafed652a91495d60712ef5d83ec5f13","20261213150000_garage_journal":"1179eda3e3457fcd27b6c7864a073ddfcddc652fb5a2e17ec7a939d1deabae29","20261213151000_garage_article_blocks":"4fede24ad14dc87c554fe8afbcd3776f784b3e1ef487bafb471c31c257cf3eeb","20261213192000_garage_car_follow":"51613cba66d5e83b77c7fa79812aea424fefbc9708ff0e2af91bc1f7b120ad48","20261213193000_garage_project_step":"a57f502542ba5a53f18a1fc00104f7a30b4b26c28c89068a862dd2cfd660f010","20261213194000_garage_article_discussion":"cebda7fb50874ac121f94a8164f733559f10abda71b0dbba402ce4f5f6e4351a","20261213195800_garage_calculation":"3e08897e9ca40d2908c639548d1f5f34158b57308ed0b4af789ec18ae0784b2b","20261213200500_market_reservation_pilot":"ac913620c0a4a9f87cd2bfe7914fe625f9d51886103aafe5b84aea9052c60ba0","20261213202000_market_sandbox_checkout":"2c81fd9bcce6936474f2ebce83c44f6c77bf4adae6bbaf560f1679a5a05e802b","20261213210500_market_sandbox_issue":"1e3a556a77942056f504b88e4eca7b51dba3d88fa6038492f4de7c7f9101b268","20261213214500_equipment_reviews":"e6cf840a5837a932cd8895b5679e3569d15e1ba0e5f2947b13261d1c4ac92c26","20261213220500_community_follow":"3fa9b60c6c3ddb590ee7407192acf56779922891131ef1949fc3677ca0ad57c9","20261213223000_market_partial_issue":"7329c06bc4c2e2a4278799e1729791fb07b5cf27c855fd48ce0b6378220f09b4","20261213224500_market_sandbox_returns":"dfafa8b3d7b8f537172f500a6deefe1fd717975f1307331b6da5548635b6a8eb","20261213231000_garage_lab_confirmation":"de5deebc1cb4e20a3964df1442d54e75cba3eba41dab697ee48cf78f0adfd6ee","20261213233000_market_quarantine_delta":"add4fa11e992a2abee9c24a33e73ddb9cd5dd1467ae0c11b25adb9b5a01a6c7f","20261213235000_studio_applications":"9bf5ecf730575aa4d4a4ded2e3575c7e5dc135ead529828e0ccb9cfaab67c2d1","20261214000500_market_stock_transfers":"9c00c73e44949e530649d88b0e30f18f10574404c530efff96e33baff3b2dcc9","20261214002500_market_product_cover":"257ddaa83ae758989a49685bc5384e1d7933c15df318b4221d401728382b7fe4","20261214010000_market_receiving_lots":"448490cbda1a13bffc42f108aee3231d9f2203cd98862ab440e731981ba74e8c","20261214012000_market_inventory_counts":"8852cd71465a2e1aeb83c5783e5fa3c051e090642803102f3e13cf2f2ecc85b9","20261214014000_market_issue_grants":"9e1b84fbc857be8c68cdc6653763bed8cffd01909835cab205f046d6e6dcf87f","20261214022000_market_test_shipments":"9f10225842f4e2a7860e8f61d50b4747acbf3a2c872d508e571b9e405a634a1c","20261214031000_market_offline_custody":"b7b6f47aae50ac5fa1eac8394ae052ce6c62d3c15ece65dfba734f45cb36ac85","20261214034500_market_test_preorders":"111b44f21f30826b358b1fd4bdf6a0591cd70f24234f4152b668d6f877cf69c0","20261214065500_market_storefront_settings":"44c661a5716ba891e172e669f80bc1a1c16b14d44a14a3f7ba9c3d708eee4b73","20261215130200_stage_metadata":"89703b41b8adf5115eb4d341c7035687a1d8d3dbd232c3d9d3c9178aac263a23","20261216150000_market_receiving_intent":"de414e6d9f4c63f7d037fdabba964d3540434781cd9ebc98be3623255ad6414e","20261216173000_market_sku_attributes":"5be4e63d7c6fc639af99346f6eec9b9d682ff12c390a638ae07b72f9930d9ee1","20261216190000_market_color_media":"c049db61ed105212cf33a0510732d6f0a4426080368f8d816b72078bf9afb424","20261218110000_garage_journal_rich_document":"77952692826bb9b339e1b54bb014e74587a4fe9a0de21e4d5cf99eb9816bb77c","20261220173500_garage_comment_threads":"852486c0c684b9d02380a215fc6ab984ec35627d5abba359aab3dc2b870bf6a5","20261220185500_market_receipt_documents":"9762dfd903dc2c1cd636525bf814dd9c06829005123315381d7f490c1352b27e","20261220192000_market_transfer_documents":"445bbebf846ce0cb288e5ad4b4775eacf0877ff24a0a00268e394ee496276a94","20261221110200_market_event_pickup_proof":"27074f49918404b48d2c9e47fc57d66fdb49dd5a8354e20b916c2b9844f81b34","20261221113000_studio_work_discussion":"83f548d68eb16e6b4429473d29cd4e97c66d8e7601762bfaab4b188a763f561f","20261222153000_market_sandbox_paid_cancellation":"7c92e7d0953ba4904046736f79c7dbeab6122d7ffa73ca1b8270f97ba2e78ae9","20261225200000_studio_catalog_projection":"ff8adf619ec5bf8f1ec4e570744cf31778c07cf94f4cf64c6c62985e2a68d245","20261225210000_studio_registry_authority":"25b573ad78b490932949b39651cc327eea412eb5fb3b343a3cb9a99993f7eee4","20261225220000_studio_canonical_admission":"010fbe909c15723ef9b3a0e86d62f4ca704506bcd3782932d40564db015b09b7","20261225230000_studio_social_feed":"c79bdafccaef4efd12911681c2a522c57ade31c3b7ae22afd3dccc626959e296","20261225235000_studio_portfolio_stage":"98fe4193299d20250470c6aa925bf8c06dad58f7554bfad48e86c7ee5ae4bc05","20261226000000_studio_portfolio_authority":"7501723b8f4d1cb8467cc0f36b03c8974a32586bdd912e563f1c80b99b7e31f0","20261226001000_studio_portfolio_feed":"ccc32f6ccf85e5ef425f55e631ee1ee6dca7b29c610c1539987e6652b5a92c59"}
HEX=re.compile(r'[a-f0-9]{64}'); NAME=re.compile(r'[A-Za-z_][A-Za-z0-9_]{0,62}'); NONCE=re.compile(r'[a-f0-9]{32}')
LIMIT=8*1024*1024
class Block(RuntimeError): pass
def req(ok,reason):
    if not ok: raise Block(reason)
def canonical(value):return json.dumps(value,ensure_ascii=True,sort_keys=True,separators=(',',':'),allow_nan=False).encode('ascii')
def digest(value):return hashlib.sha256(canonical(value)).hexdigest()
def safe_name(value):return value if isinstance(value,str) and NAME.fullmatch(value) else '<noncanonical>'
def string(value):return type(value) is str and len(value)<=32768

def trusted(path):
    for p in reversed(path.parents):
        st=p.lstat();req(stat.S_ISDIR(st.st_mode) and st.st_uid==0 and not st.st_mode&0o022,'UNTRUSTED_DIAGNOSTIC_PARENT')
    st=path.lstat();req(stat.S_ISREG(st.st_mode) and st.st_uid==0 and st.st_nlink==1 and not st.st_mode&0o022 and 0<st.st_size<=1024*1024,'UNTRUSTED_DIAGNOSTIC_FILE')
    return st

def verify_package():
    for filename,expected in FILES.items():
        p=INSTALL/filename;trusted(p);req(hashlib.sha256(p.read_bytes()).hexdigest()==expected,'ORIGINAL_ARCHIVE_PACKAGE_CHANGED')

REPLAY_STAGES=('NETWORK_CREATE','VOLUME_CREATE','POSTGRES_START','POSTGRES_READY','POSTGRES_IDENTITY','POSTGRES_RESTORE',
 'SOURCE_BASELINE','SOURCE_LOGICAL_RECEIPT','OLD_API_BASELINE_SMOKE','OLD_API_BASELINE_CHECK','MIGRATE_RESTORE','MIGRATED_SEMANTICS',
 'NEW_API_MIGRATED_SMOKE','OLD_API_MIGRATED_SMOKE','NEW_API_MIGRATED_CHECK','OLD_API_MIGRATED_CHECK',
 'NEW_FRONTEND_STATIC_SMOKE','OLD_FRONTEND_STATIC_SMOKE','PAIR_REVERIFY')
ROUTE_NAMES=('ROOT','STUDIOS','STUDIO_CITIES','STUDIO_FEED','STUDIO_FEED_AUTH','MARKET_STATUS','MARKET_ORDERS_AUTH','ADMIN_HEALTH_AUTH')
REPLAY_REASONS={'COMMAND_FAILED','TIMEOUT','CHECK_FAILED','NOT_PG18','SOURCE_TO_RESTORED_LOGICAL_PROOF_MISMATCH',
 'OLD_API_CHANGED_BASELINE','API_CHANGED_MIGRATED_BASELINE','LAB_SERVICE_NOT_READY','FRONTEND_REVISION_MISMATCH',
 'NOT_POSTGRES_CUSTOM_ARCHIVE','PAIRED_BACKUP_SHA_MISMATCH','PAIR_MANIFEST_TOO_LARGE','PAIR_MANIFEST_INVALID','PAIR_MANIFEST_CONTENT_MISMATCH','RUSTFS_TAR_SHA_MISMATCH'}
REPLAY_REASONS|={'LAB_SERVICE_NOT_READY_'+r for r in ('CONTAINER_EXEC_FAILED','PROBE_TIMEOUT','MARKET_DORMANCY_FAILED','RELEASE_FETCH_FAILED','RELEASE_REVISION_MISMATCH','PROBE_FAILED',*(name+'_'+kind for name in ROUTE_NAMES for kind in ('FETCH_FAILED','HTTP_MISMATCH')))}
REPLAY_CODES={'LAB_NAME_COLLISION','LAB_CLEANUP_REQUIRED'}|{stage+'_'+reason for stage in REPLAY_STAGES for reason in REPLAY_REASONS}|{'CLEANUP_REQUIRED_AFTER_'+stage for stage in REPLAY_STAGES}
def safe_replay_code(exc,enhanced):
    return 'PRIVATE_FULL_REPLAY_'+str(exc) if isinstance(exc,enhanced['Block']) and str(exc) in REPLAY_CODES else 'PRIVATE_FULL_REPLAY_FAILED'

def enhanced_replay(original):
    trusted(DIAGNOSTIC);req(hashlib.sha256(DIAGNOSTIC.read_bytes()).hexdigest()==DIAGNOSTIC_SHA,'EXACT_REVIEWED_DIAGNOSTIC_CHANGED')
    enhanced=runpy.run_path(str(DIAGNOSTIC))
    # The independently reviewed diagnostic only improves fixed stage/route
    # exit labels. Its exact bytes and isolation constants must agree.
    for key in ('DOCKER','ROOT','KEY','LAB_FLAGS','ENV','SMOKE','INSTALL','LAB_ROOT','LAB_CGROUP','HIDDEN','EMPTY','PURPOSE'):
        req(enhanced[key]==original[key],'DIAGNOSTIC_BOUNDARY_CHANGED')
    return enhanced

ERROR_CODES=('ECONNREFUSED','ENOTFOUND','EAI_AGAIN','ETIMEDOUT','ECONNRESET','EACCES','EPERM','ENOENT','EADDRINUSE','ERR_MODULE_NOT_FOUND','MODULE_NOT_FOUND','ERR_INVALID_URL','ENOMEM','SIGKILL','ERR_REQUIRE_ESM')
CONFIG_KEYS=('JWT_SECRET','AUTH_COOKIE_SECURE','S3_ENDPOINT','S3_BUCKET','S3_ACCESS_KEY_ID','S3_SECRET_ACCESS_KEY','CORS_ORIGINS','CSRF_TRUSTED_ORIGINS','TRUST_PROXY_HOPS','DATABASE_URL','USD_SYNTHETIC_CANDIDATE','USD_VENUE_LAN_MODE','MAIL_PROVIDER','SMTP_EGRESS_ALLOWED','PORT')
def classify(raw):
    if not isinstance(raw,bytes):return []
    text=raw[:1024*1024].decode('utf-8','replace');out=set()
    for key in ERROR_CODES:
        if re.search(r'(?<![A-Z0-9_])'+key+r'(?![A-Z0-9_])',text):out.add(key)
    for code in ('P1000','P1001','P1002','P1003','P1010','P1011','P1012','P1013','P1014','P1017','P2002','P2021','P2022','P2024','P2028'):
        if re.search(r'(?<![A-Z0-9])'+code+r'(?![A-Z0-9])',text):out.add('PRISMA_'+code)
    # Only a key name plus a recognizable startup/config error, no values.
    for key in CONFIG_KEYS:
        if re.search(r'(?im)^.{0,80}'+key+r'.{0,180}(?:обязател|должен быть|must be|is required|missing|invalid|not configured|не настро|не задан)',text):out.add('CONFIG_'+key)
    for label,pat in (('PRISMA_INITIALIZATION',r'PrismaClientInitializationError'),('NEST_DEPENDENCY',r'Nest can.t resolve dependencies'),('NEST_BOOTSTRAP',r'Nest application successfully started'),('DB_SCHEMA_MISSING',r'does not exist in the current database|relation .{0,80} does not exist|table .{0,80} does not exist'),('DATABASE_CONNECT',r'Can.t reach database server|database connection failed|password authentication failed'),('SYNTHETIC_VALIDATOR',r'synthetic candidate|Synthetic candidate|Синтетическ'),('PERMISSION_DENIED',r'Permission denied'),('MODULE_RESOLUTION',r'Cannot find module|Cannot find package'),('TYPE_ERROR',r'TypeError:'),('REFERENCE_ERROR',r'ReferenceError:'),('SYNTAX_ERROR',r'SyntaxError:')):
        if re.search(pat,text,re.I):out.add(label)
    return sorted(out)

def bounded_logs(module,name,secrets_to_hide=()):
    # Synthetic empty DB only; exact private socket/name and bounded local log
    # driver. No raw log text leaves this function. Capture last 20 redacted
    # lines only if the fixed classifier has no reason.
    proc=subprocess.Popen([*module['DOCKER'],'logs','--tail','120',name],cwd='/',env=module['ENV'],stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
    limit=2*1024*1024;deadline=time.monotonic()+8;buf=bytearray();reason=None
    try:
        with selectors.DefaultSelector() as sel:
            sel.register(proc.stdout,selectors.EVENT_READ)
            while True:
                left=deadline-time.monotonic()
                if left<=0 or not sel.select(left):reason='LOG_READ_TIMEOUT';break
                data=os.read(proc.stdout.fileno(),min(65536,limit+1-len(buf)))
                if not data:break
                buf.extend(data)
                if len(buf)>limit:reason='LOG_LIMIT_EXCEEDED';break
        raw=bytes(buf[:limit]);categories=classify(raw)
        if reason:categories=sorted(set(categories)|{reason})
        excerpt=None
        if not categories:
            tail='\n'.join(raw.decode('utf-8','replace').splitlines()[-20:])[-8192:]
            excerpt=sanitize_runtime(tail,secrets_to_hide)
        return {'categories':categories,'log_bytes_observed':len(buf),'limit':reason,'redacted_startup_excerpt':excerpt}
    finally:
        if proc.poll() is None:proc.kill()
        proc.wait();proc.stdout.close()

RUNTIME_PATTERNS=(
 ('OCI_RUNTIME',r'OCI runtime|runc create failed|runc run failed|container init'),('SHIM_TASK',r'failed to create shim|failed to create task'),
 ('APPARMOR',r'apparmor'),('SECCOMP',r'seccomp'),('CGROUP',r'cgroup'),('NAMESPACE',r'namespace|setns|unshare'),
 ('MOUNT',r'\bmount(?:ing|ed|s)?\b|rootfs|overlay'),('PERMISSION',r'permission denied|operation not permitted|access denied'),
 ('EXECUTABLE_MISSING',r'executable file not found|no such file or directory|exec format error'),
 ('LOG_DRIVER',r'log(?:ging)? driver|failed to initialize logging|logger'),('MEMORY_LIMIT',r'out of memory|memory limit|cannot allocate memory'),
 ('PID_LIMIT',r'pids limit|resource temporarily unavailable|cannot fork'),('NETWORK',r'network endpoint|network sandbox|iptables|bridge|veth'),
 ('PORT_IN_USE',r'address already in use|port is already allocated'),('STORAGE',r'no space left|read-only file system|input/output error'),
 ('SYSCTL',r'sysctl|/proc/sys'),('CAPABILITY',r'capabilit'),('DEVICE',r'device|mknod'),('USER_GROUP',r'user namespace|unable to find user|invalid user'),
 ('DOCKER_DAEMON',r'error response from daemon|cannot connect to the docker daemon'),('RUNTIME_TIMEOUT',r'timed out|timeout'),
)
def runtime_categories(raw):
    if type(raw) is not str:return []
    raw=raw[:65536];return sorted({name for name,pattern in RUNTIME_PATTERNS if re.search(pattern,raw,re.I)})
def sanitize_runtime(raw,secrets_to_hide):
    # This is ONLY a Docker daemon/OCI error for a synthetic empty DB, never
    # application log text or user data. Still redact generated credentials,
    # random object names, connection URLs, addresses, hashes and filesystem paths.
    if type(raw) is not str:return None
    t=raw[:8192]
    for value in sorted({v for v in secrets_to_hide if type(v) is str and v},key=len,reverse=True):t=t.replace(value,'<redacted>')
    t=re.sub(r'(?i)\b(?:postgres(?:ql)?|https?|tcp|unix)://[^\s\"\']+','<url>',t)
    t=re.sub(r'\busd-migration-rehearsal-[0-9]+-[0-9]+(?:-[a-z]+)?\b','<object>',t)
    t=re.sub(r'(?i)(?:sha256:)?[a-f0-9]{24,}','<id>',t)
    t=re.sub(r'(?<![A-Za-z0-9])(?:[0-9]{1,3}\.){3}[0-9]{1,3}(?![A-Za-z0-9])','<ip>',t)
    t=re.sub(r'(?i)\b(?:password|secret|token|key|database_url|jwt_secret)\s*[:=]\s*[^\s,;]+','<secret>',t)
    t=re.sub(r'(?<![A-Za-z0-9])/(?:[^\s\"\':;,()]+/?)+','<path>',t)
    t=re.sub(r'[\x00-\x1f\x7f]+',' ',t);t=' '.join(t.split())
    # Remove arbitrary high-entropy fragments; only a bounded sanitized excerpt.
    t=re.sub(r'\b[A-Za-z0-9_-]{32,}\b','<id>',t)
    return t[:1600] or None

def bounded_run_stderr(module,args,secrets_to_hide):
    # Fixed Docker private daemon; stderr ONLY (Docker/OCI runtime control
    # plane, never application logs). Bound bytes AND time.
    proc=subprocess.Popen([*module['DOCKER'],*args],cwd='/',env=module['ENV'],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE,start_new_session=True)
    deadline=time.monotonic()+60;buf=bytearray();reason=None;limit=65536
    try:
        with selectors.DefaultSelector() as sel:
            sel.register(proc.stderr,selectors.EVENT_READ)
            while True:
                left=deadline-time.monotonic()
                if left<=0 or not sel.select(left):reason='DOCKER_RUN_TIMEOUT';break
                data=os.read(proc.stderr.fileno(),min(4096,limit+1-len(buf)))
                if not data:break
                buf.extend(data)
                if len(buf)>limit:reason='DOCKER_RUN_ERROR_LIMIT';break
        if reason and proc.poll() is None:proc.kill()
        code=proc.wait(timeout=max(1,int(deadline-time.monotonic())))
    except subprocess.TimeoutExpired:
        proc.kill();proc.wait();code=None;reason='DOCKER_RUN_TIMEOUT'
    finally:proc.stderr.close()
    raw=bytes(buf[:limit]).decode('utf-8','replace')
    return {'return_code':code if type(code) is int and -255<=code<=255 else None,'limit':reason,
            'runtime_categories':runtime_categories(raw),'error_sanitized':sanitize_runtime(raw,secrets_to_hide) if code!=0 or reason else None}

def inspect_state(module,name,secrets_to_hide=()):
    try:
        state=json.loads(module['cmd']('inspect','--format','{{json .State}}',name,capture=True,timeout=8))
        status=state.get('Status');exitcode=state.get('ExitCode')
        return {'status':status if status in ('created','running','paused','restarting','removing','exited','dead') else 'unknown',
                'exit_code':exitcode if type(exitcode) is int and -1<=exitcode<=255 else None,
                'oom_killed':state.get('OOMKilled') is True,'running':state.get('Running') is True,
                'runtime_error_categories':runtime_categories(str(state.get('Error',''))),'runtime_error_sanitized':sanitize_runtime(str(state.get('Error','')),secrets_to_hide)}
    except Exception:return {'status':'unavailable','exit_code':None,'oom_killed':False,'running':False,'runtime_error_categories':[],'runtime_error_sanitized':None}

def diagnose_old_api(original,enhanced,name,network,dburl,old_image,revision,log_driver):
    req(log_driver in ('none','local'),'UNEXPECTED_LOG_DRIVER');gl=enhanced['smoke_api'].__globals__;cmd=gl['cmd'];wait=gl['wait_ready'];result={'outcome':'OLD_API_STARTUP_DIAGNOSTIC_ONLY','live_apply_allowed':False,'log_driver':log_driver,'probe':'NOT_STARTED','state':None,'categories':[],'docker_run':None,'startup_logs':None};redact=[name,network,dburl,dburl.split('@')[0].rsplit(':',1)[-1]]
    def capture():
        result['state']=inspect_state(enhanced,name,redact)
        if log_driver=='local':
            observed=bounded_logs(enhanced,name,redact)
            result['startup_logs']={k:v for k,v in observed.items() if k!='categories'}
            result['categories']=sorted(set(result['categories'])|set(observed['categories']))
    def scoped_cmd(*args,**kwargs):
        if args and args[0]=='run':
            args=list(args)
            req(args.count('--name')==1 and args[args.index('--name')+1]==name and args.count('--network')==1 and args[args.index('--network')+1]==network and args[-3:]==[old_image,'node','dist/main.js'] and args.count('--log-driver=none')==1,'UNEXPECTED_OLD_API_DIAGNOSTIC_RUN')
            # Preserve original no-log driver first; the second diagnostic may use bounded local logs.
            if log_driver=='local':
                idx=args.index('--log-driver=none');args[idx:idx+1]=['--log-driver=local','--log-opt','max-size=1m','--log-opt','max-file=1','--log-opt','compress=false']
            for i,arg in enumerate(args[:-1]):
                if arg=='-e' and '=' in args[i+1]:
                    key,value=args[i+1].split('=',1)
                    if key in ('DATABASE_URL','JWT_SECRET','S3_ACCESS_KEY_ID','S3_SECRET_ACCESS_KEY') or len(value)>=12:redact.append(value)
            result['docker_run']=bounded_run_stderr(enhanced,args,redact)
            if result['docker_run']['return_code']!=0 or result['docker_run']['limit']:
                result['probe']='CONTAINER_RUN_FAILED';capture();raise Block('SYNTHETIC_OLD_API_DOCKER_RUN_FAILED')
            return None
        return cmd(*args,**kwargs)
    def scoped_wait(container,probe,seconds=120,diagnostics=None):
        req(container==name and diagnostics==enhanced['SMOKE_EXIT_CODES'],'UNEXPECTED_OLD_API_DIAGNOSTIC_PROBE')
        deadline=time.monotonic()+min(seconds,120);last='NOT_READY'
        while time.monotonic()<deadline:
            state=inspect_state(enhanced,name,redact)
            if state['status'] in ('exited','dead'):
                result['probe']='CONTAINER_EXITED';capture();return
            try:
                cmd('exec',container,*probe,timeout=10);result['probe']='ALL_EXPECTED_ROUTES_AND_REVISION_PASSED';capture();return
            except subprocess.CalledProcessError as e:last=diagnostics.get(e.returncode,'CONTAINER_EXEC_FAILED')
            except subprocess.TimeoutExpired:last='PROBE_TIMEOUT'
            time.sleep(2)
        result['probe']=last;capture()
    gl['cmd']=scoped_cmd;gl['wait_ready']=scoped_wait
    try:enhanced['smoke_api'](old_image,network,dburl,name,revision)
    except Exception:
        if result['probe']=='NOT_STARTED':result['probe']='CONTAINER_RUN_OR_CLEANUP_FAILED'
    finally:gl['cmd']=cmd;gl['wait_ready']=wait
    # The outer owner verifies lab idle and cleans only exact private resources.
    return result

def main(argv):
    # No retained permit, no archive and no production credentials/data.
    # Root previously verified exact immutable IDs now compiled into this
    # separate synthetic executable. Operator supplies only fresh lab probe.
    req(os.geteuid()==0 and sys.flags.isolated==1 and Path(__file__)==SELF and len(argv)==1 and HEX.fullmatch(argv[0]),'ROOT_PRIVATE_DIAGNOSTIC_REQUIRED')
    req(not any(k.startswith(('DOCKER_','COMPOSE_','LD_','PYTHON','OPENSSL_')) for k in os.environ),'UNTRUSTED_CONTEXT')
    old_api,pg_image,expected_lab=OLD_API_ID,POSTGRES_ID,argv[0]
    os.umask(0o077);trusted(SELF);verify_package()
    a=runpy.run_path(str(INSTALL/'reviewed-market-archive.py'));os.environ.clear();os.environ.update(a['ENV'])
    profile=runpy.run_path(str(INSTALL/'reviewed-market-profile.py'));enhanced=enhanced_replay(a)
    lab,root=a['observe_lab']();req(lab==expected_lab,'FRESH_PRIVATE_LAB_IDENTITY_MISMATCH')
    api_rec=a['image_record'](old_api);pg_rec=a['image_record'](pg_image)
    req(api_rec['Config']['Labels']['org.opencontainers.image.revision']==OLD_REVISION,'EXACT_OLD_IMAGE_REVISION_REQUIRED')
    refs=api_rec.get('RepoDigests') or [];req(not refs or any(r.startswith('ghcr.io/kolyagazha89/usd-2.0-api@sha256:') for r in refs),'OLD_IMAGE_REPOSITORY_MISMATCH')
    pg_env=pg_rec['Config'].get('Env') or [];req('PG_MAJOR=18' in pg_env and any(x.startswith('PG_VERSION=18.') for x in pg_env),'EXACT_PG18_IMAGE_REQUIRED')
    pg_refs=pg_rec.get('RepoDigests') or [];req(not pg_refs or any(r.startswith(('postgres@sha256:','docker.io/library/postgres@sha256:')) for r in pg_refs),'POSTGRES_REPOSITORY_MISMATCH')
    before=OLD_MANIFEST;req(len(before)==125 and digest(before)==profile['OLD_MANIFEST'],'EXACT_OLD_MANIFEST_CHANGED')
    available=next(int(line.split()[1])*1024 for line in Path('/proc/meminfo').read_text().splitlines() if line.startswith('MemAvailable:'))
    req(available>=1536*1024**2 and __import__('shutil').disk_usage(root).free>2*1024**3,'LAB_CAPACITY_INSUFFICIENT')
    n=f'usd-migration-rehearsal-{int(time.time())}-{secrets.randbelow(10**12)}';db=n+'-db';volume=n+'-data';api=n+'-api';migration=n+'-migrate';password=secrets.token_hex(24);dburl=f'postgresql://usd:{password}@{db}:5432/usd?schema=public';cmd=a['cmd'];created=[]
    req(not cmd('network','ls','--filter','name=^'+n+'$','--format','{{.Name}}',capture=True).strip() and not cmd('volume','ls','--filter','name=^'+volume+'$','--format','{{.Name}}',capture=True).strip() and all(not cmd('ps','-a','--filter','name=^/'+x+'$','--format','{{.Names}}',capture=True).strip() for x in (db,api,migration)),'LAB_NAME_COLLISION')
    result={'outcome':'SYNTHETIC_OLD_API_STARTUP_DIAGNOSTIC_ONLY','retained_archive_read':False,'candidate_sql_attempted':False,'live_apply_allowed':False,'old_migrations_attempted':False};stage='NETWORK'
    try:
        cmd('network','create','--internal','--label','usd.migration.disposable=true',n);created.append(('network',n));stage='VOLUME'
        cmd('volume','create','--label','usd.migration.disposable=true',volume);created.append(('volume',volume));stage='POSTGRES_START';created.append(('container',db))
        cmd('run','-d','--pull','never','--name',db,'--network',n,'--network-alias',db,'--memory=512m','--memory-swap=512m','--log-driver=none','--security-opt=no-new-privileges','--mount',f'type=volume,source={volume},target=/var/lib/postgresql','-e','POSTGRES_USER=usd','-e','POSTGRES_DB=usd','-e','POSTGRES_PASSWORD='+password,'--label','usd.migration.disposable=true',pg_image)
        a['wait_ready'](db,['pg_isready','-h','127.0.0.1','-U','usd','-d','usd']);d=profile['CHECK']['DisposableDatabase'](db,command=a['DOCKER']);req(d.json("SELECT to_json(current_setting('server_version_num'))").startswith('18'),'NOT_PG18')
        req(d.json("SELECT to_json(NOT EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p')))") is True,'SYNTHETIC_DATABASE_NOT_EMPTY')
        stage='OLD_API_EMPTY';created.append(('container',api));result['empty_db_none']=diagnose_old_api(a,enhanced,api,n,dburl,old_api,OLD_REVISION,'none')
        first=result['empty_db_none'];driver_problem='LOG_DRIVER' in (first.get('docker_run') or {}).get('runtime_categories',[]) or 'LOG_DRIVER' in (first.get('state') or {}).get('runtime_error_categories',[])
        result['local_driver_skipped']=driver_problem
        result['empty_db']=first if driver_problem else diagnose_old_api(a,enhanced,api,n,dburl,old_api,OLD_REVISION,'local')
        # Only known missing-schema symptoms justify old-schema fixture setup.
        missing=bool({'PRISMA_P2021','PRISMA_P2022','PRISMA_P1014','DB_SCHEMA_MISSING'} & set(result['empty_db']['categories'])) or result['empty_db']['probe'] in ('STUDIOS_HTTP_MISMATCH','STUDIO_CITIES_HTTP_MISMATCH','STUDIO_FEED_HTTP_MISMATCH','MARKET_STATUS_HTTP_MISMATCH')
        if missing:
            stage='OLD_SYNTHETIC_MIGRATIONS';d=profile['CHECK']['DisposableDatabase'](db,command=a['DOCKER']);req(d.json("SELECT to_json(NOT EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p')))") is True,'SYNTHETIC_DATABASE_CHANGED')
            result['old_migrations_attempted']=True;created.append(('container',migration))
            try:
                cmd('run','--rm','--pull','never','--name',migration,'--network',n,'--memory=512m','--memory-swap=512m','--cap-drop=ALL','--security-opt=no-new-privileges','--log-driver=none','-e','DATABASE_URL='+dburl,'--entrypoint','/app/node_modules/.bin/prisma',old_api,'migrate','deploy','--config','/app/prisma7.config.ts',timeout=1200)
                d=profile['CHECK']['DisposableDatabase'](db,command=a['DOCKER']);profile['exact_history'](d,before);result['old_history_verified']=len(before);stage='OLD_API_WITH_SCHEMA'
                result['old_schema_db']=diagnose_old_api(a,enhanced,api,n,dburl,old_api,OLD_REVISION,'local')
            except Exception:result['old_schema_fixture_failed']=True
    except BaseException:raise Block('SYNTHETIC_OLD_DIAGNOSTIC_'+stage+'_FAILED') from None
    finally:
        failed=False
        for kind,name in reversed(created):
            try:
                if kind=='container':
                    if cmd('ps','-a','--filter','name=^/'+name+'$','--format','{{.Names}}',capture=True).strip():cmd('rm','-f','-v',name)
                else:cmd(kind,'rm',name)
            except Exception:failed=True
        req(not failed,'PRIVATE_DIAGNOSTIC_CLEANUP_REQUIRED')
    verify_package();req(a['observe_lab']()[0]==lab,'PRIVATE_DIAGNOSTIC_LAB_CHANGED')
    print(canonical(result).decode('ascii'))
if __name__=='__main__':
    try:main(sys.argv[1:])
    except Block as exc:print(str(exc),file=sys.stderr);sys.exit(1)
    except Exception:print('PRIVATE_DIAGNOSTIC_REFUSED_NO_ADMISSION',file=sys.stderr);sys.exit(1)
