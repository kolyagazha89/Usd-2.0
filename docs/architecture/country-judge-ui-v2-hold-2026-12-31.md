# Country judge assignment UI V2 — held release

Base: exact #936 f9187bd1, with isolated partner direct-stage UI and shared light shell from the ordered composition. No production, rollout or data changes. This frontend is exclusively a calendar-read grant manager and selector. Do not equate this slice with the wider partner and judge administration project.

## Contract and safety
- Backend release gate `USD_COUNTRY_JUDGE_ASSIGNMENTS_RELEASE=country-judge-assignments-v2` and corresponding release SHA must be enabled only after release review; frontend `VITE_USD_COUNTRY_JUDGE_ASSIGNMENTS_RELEASE=country-judge-assignments-v2` independently gates both new pages. Partner also requires existing direct national stage/release flags. No venue-LAN access.
- Partner operates only on the canonical own-country roster and eligible exact public participant link/ID. No arbitrary search, hidden contact lookup, request country/series override, inspection/results, global authority, CMS, or financial access. All write commands use server receipts, new random operation ID and compare-and-swap. A lost response is reconciled with a fresh roster; unexpected/missing receipts do not permit optimistic success. Unknown, incomplete or stale paginated reads cannot authorize writes. Hidden names/participant ID remain omitted, while their opaque grant can still be revoked.
- Judges choose from backend returned active grants only. A country choice is a selector over grants, not an authority request. Calendar reads use exactly the selected assignment ID; on revocation, stale calendar is cleared and no other country is implicitly substituted. A sole initial eligible grant may be selected automatically. UI handles session/visibility/BFCache refresh. No inspection/result controls are offered.
- Existing legacy staff grants and route remain untouched; new V2 page is supplemental, not a bypass. Backend enforces actual authorization on every read/write. Build flags and frontend checks are UI defenses, not substitutes for backend checks.

## Ordered integration (existing files, not part of standalone overlay)
1. In `frontend/src/App.tsx` import `{partnerJudgesPath,judgeAssignmentsPath}` from **`./partner-judges/country-judge-ui-routes`** (tiny eager file; do not import the large model eagerly). Define lazy workspace modules by importing `./partner-judges/PartnerJudgesWorkspace` and `./partner-judges/JudgeAssignmentsWorkspace`.
2. Before generic personal fallback / existing regional calendar branch, mount:
```tsx
if(accountAction===partnerJudgesPath)return bootRoute(path,<PartnerJudgesWorkspace key={user.id+path} user={user} path={path} go={go} onLogout={async()=>{const signingOut=logout();setUser(null);await signingOut}}/>);
if(accountAction===judgeAssignmentsPath)return bootRoute(path,<JudgeAssignmentsWorkspace key={user.id+path} user={user} path={path} go={go} onLogout={async()=>{const signingOut=logout();setUser(null);await signingOut}}/>);
```
3. In `frontend/src/StaffPortal.tsx`, import default `JudgeAssignmentsEntry` from `./partner-judges/JudgeAssignmentsEntry`. Render beside existing regional calendar entry in first-login `regionalCalendarAccess` and participant overview, keyed `'judge:'+user.id`; V2 grants need not have an old calendar grant.
4. In `frontend/src/regional-calendar/RegionalCalendarWorkspace.tsx`, import default `PartnerJudgesEntry` from `../partner-judges/PartnerJudgesEntry`. Render only for partner data:
```tsx
{data.role==='PARTNER'&&<PartnerJudgesEntry key={'judges:'+user.id+':'+data.seriesCode} user={user} scope={data} go={go}/>}
```
5. Use ordered composition's `partner-national-admin-light.css`, not an older desktop/mobile header version. New `country-judge.css` is separate. These integration points were exercised in the private actual Vite test build.

## Verification
`node --experimental-strip-types --test frontend/test/country-judge-ui-model.test.mjs`: model tests.
`scripts/country-judge-v2-browser-qa.mjs`: actual compiled Vite runtime, synthetic API fixtures only, default seven widths. Requires documented browser QA environment (USD_BROWSER_TOOLING, USD_BROWSER_ENGINE, engine binary/library paths). Use USD_QA_JUDGE_V2=1 for gated build and off/unset for default; override USD_ADMIN_DIST / USD_QA_OUT as needed. Tests cover strict route boundaries, scope checks, private profile redaction, grant/revoke/regrant, lost-response readback, known-only participant search, exact assignment calendar selectors, revocation / BFCache refresh, real geometry and clickable header controls. Test screenshots contain no genuine participants. Production activation and wider judge competition workflows remain held.
