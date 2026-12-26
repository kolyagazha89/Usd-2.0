# USD — responsive design audit, candidate only

## Scope and design contract
Preserve the USD graphite public and participant experience, original branding and red action hierarchy. The existing operator/admin theme remains light, with its approved compact workspace and access rules; this pass does not create conflicting dark islands. Visual evidence is a synthetic browser fixture, never a production account or a real event.

## Issues fixed
- **Public masthead (P1):** a fully enabled CMS navigation previously made the sticky header 123–149 px tall on desktop; its bottom dock and cookie notice could visually cover the open mobile menu. A real-font/viewport fit check retains one row, shows six published shortcuts on crowded desktop widths plus an accessible full disclosure, and restores normal inline navigation when it fits. The dock and consent remain recoverable after closing; keyboard focus wraps and Escape closes the menu. Only published menu entries and feature gates are used.
- **Hall of Fame (P1):** unequal name/club metadata caused up to 97 px of podium baseline drift. Align all steps at their lower edge while retaining different heights for places; a lone title no longer reserves an empty full podium step.
- **Passport (P1/P2):** first-screen portrait and cover must load immediately, unlike lower content gallery images. WebKit had empty images despite a ready route; they now decode immediately. The single comparison action spans the full narrow row.
- **Home (P2):** tiny 13–17 px action hit areas now use 44 px controls.
- **Studios (P1/P2):** readable city selector, aligned brand/logo identity and stable skeleton, primary add-work action brought forward, direct settings jump (including portfolios longer than the old eight-item limit), visible empty writer hint and no narrow-width control clipping.
- **Competition operator (P1/P2):** compact, readable form steps with complete accessible names, summary without an overlapping arrow, tablet rows/card grids use space efficiently, direction choices and dB/place values have clearer hierarchy, touch actions and native select fit. Search chrome and car identity stay connected. Exact receipt warnings for both SPL lanes are shown without submitting either measurement again; pending-only status is not interpreted as a failed write.

## Evidence
- Integrated frontend: 1226/1226 unit/regression tests passed; TypeScript and full Vite release build passed, entry CSS 50,892 gzip bytes (< 51,200), JS 136,025 (< 204,800). Removed overridden legacy navigation CSS instead of increasing the performance budget.
- Masthead: Chromium and WebKit at 375, 390, 430, 768, 1024, 1101, 1440, 1920, all 16 cases passed. Full and short CMS menus, cookie/dock visibility, focus wrap, Escape and resize checked on the actual app entry. The new production bundle browser test is in `scripts/public-nav-responsive-browser-qa.mjs`.
- Public pages: 7 routes × 7 sizes × 2 engines, 98 successful matrix entries, no document overflow or JS exceptions; 38 regression tests. Full podium baseline spread 0 px in focused tests; the two eager passport images decoded. Esbuild actual app entry was used for the focused local public matrix; full release build/CI remain separate gates.
- Studios: 5 views × 7 sizes × 2 engines, 70 screenshots and no overflow; 42 unit tests. Complete canonical authoring and portfolio tests on both engines at 390 px, including cross-page reorder and interrupted-save readback.
- Competition: 4 actual routes × 7 sizes × 2 engines, 56 route observations, no document overflow or unexpected writes; complete final 1024 px operator masthead and both real two-lane synthetic receipt scenarios verified in both engines. 13 focused tests prove exact receipt warnings, deduplication and no replay. The full CI is independently required.
- Separate [Market UI #847](https://github.com/kolyagazha89/Usd-2.0/pull/847): storefront, cart, order, catalog, count, receiving and supplier pages; no payment, shipment or stock mutation outside synthetic fixtures.

The full interface is not claimed to be perfect or native-device verified. No physical iPhone test, production deployment, or real merchant/CDEK activation took place. The pending studio release remains a separate controlled migration gate.
