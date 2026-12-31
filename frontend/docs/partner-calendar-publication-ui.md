# Partner national calendar publication (separate gated follow-on)

A country partner can publish a verified untouched draft stage directly into its national calendar. This is a separate release following direct stage administration. There is no central approval of an individual stage.

## Independent feature gates

- `VITE_USD_PARTNER_CALENDAR_ZONE_POLICY=partner-calendar-zone-policy-v1` controls the central administrator's one-time country timezone policy configuration. It is independent of the public-calendar capability and can be enabled before publication. Online global admin only, never LAN.
- `VITE_USD_PARTNER_CALENDAR_PUBLISH=partner-calendar-publish-v1` controls the partner publication preview and actions in the direct stage workspace. The independently gated direct partner stage and calendar entries must also be enabled. These flags never grant backend authority.

Partner direct-stage portfolio retains its original false publication-authority marker; only the separately checked exact per-stage publication preview can permit publication. The existing list still shows true stage drafts and historical published/finished/cancelled rows. Older stage UI is unchanged when the publication flag is off.

## Publication process

1. Open a specific draft stage and request its preview: `GET /competition-contexts/partner/stages/:stageId/calendar-publication`. The current revision, civil date, explicit release flags, exact readiness/blocker, and country zone-policy revision must match. No cross-country selector; global/registration/results/finance authority remains false.
2. Select a server-returned IANA timezone and enter local 24-hour time (HH:mm). The browser does **not** determine the offset from its potentially stale timezone database. POST to the exact `.../calendar-publication/options` read-only preview with stage revision + zone-policy revision + local time and zone. Validate the server's explicit offset candidate, canonical UTC instant and exact scope. A DST gap has no candidates; a fold requires explicit selection between the two valid instants. No fallback or guessed time.
3. Review the exact local date/time, IANA zone, and offset. Explicitly confirm publication into the national calendar. Registration remains closed; no result, financial or admission operations.
4. Send one-shot POST with operation UUID, expected revision, zone-policy revision, and the exact selected offset timestamp. Never retry a mutation automatically. Check the persisted operation receipt and fresh GET readback. A lost response only counts as confirmed when readback identifies the exact operation and returned publication proof. A conflicted or uncertain write remains blocked until checked; no guessed success.
5. The stage civil date stays the stored original date, even if the canonical start instant corresponds to the preceding UTC day. Published stage can open read-only schedule details.

The stage workspace continues clearing private content on hidden tab, BFCache, route/account change and session loss. A pending publication request holds the parent mutation lock across visibility changes until it settles.

## Country timezone policy

The central selected-country card offers a separate panel for an exact foreign national country/series pair. The central administrator may configure it on a coherent disabled draft pair or enabled pair. It is not approval of any stage and does not activate a country. The API independently confirms configuration release and stores an immutable revision/digest. No automatic timezone defaults. Unique valid IANA names, maximum 64, one per line; server validates real support. Explicitly saving an empty list disables future publications, preserving existing published stages. Configuration writes are one-shot CAS; loss of response causes a fresh current-policy read without inferred success.

## Testing

Model tests in `frontend/test/partner-calendar-publication.test.mjs`: strict capability/receipt/zone-policy validation, exact CAS, independent build gates, DST gap/fold, correct offset/UTC arithmetic, no guessed authority. Full App browser script `scripts/partner-calendar-publication-browser-qa.mjs` supports actual built app or synthetic Vite component fixture, intercepted test API only, and both Chromium/WebKit. For gated runs set both publication and zone policy frontend flags above, direct stage and regional calendar flags, `USD_QA_PARTNER_CALENDAR_PUBLISH_UI=1`, `USD_QA_PARTNER_CALENDAR_ZONE_POLICY_UI=1`. For default-off proof retain direct stage/calendar flags and disable only new gates. No production writes, approvals, or actual activation were performed.
