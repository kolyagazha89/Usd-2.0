# Studio visual follow-up — 27 December 2026

Scope: owner acceptance feedback on the already-published Studio release #841 (base `fc80a81e9aadf204efd586481d784e51c527bb7e`). This is a standalone frontend-only patch: no backend, migration, flags, API contracts, or changes to the accepted Studio functionality.

- Two studio-level overrides used a hard-coded black background and removed the shared USD gradient; both are removed. Catalogue, loading/error states, and profile now use the same public shell palette and gradient as the homepage. Catalogue and feed surfaces use existing Dark Velocity tokens.
- Public studio identity has a square, contained 92–136 CSS px logo (previously 50–80 px on profile), eager decoding on the profile only, and a single identity group with city, name, and verified contact date. No logo placeholder implies a brand when missing.
- Wider, responsive profile with grouped contact/follow/navigation actions, a full-width primary action on small screens, separately structured services, and portfolio covers with rounded edges and immediate title visibility. Existing work/contact navigation and accessibility semantics remain intact.
- Preserve the existing pending catalogue geometry at the narrowed mobile city-picker width; include only relevant studio refinements from #848 without its database changes.

Verification (synthetic isolated API, no production data): exact standalone TypeScript + Vite + static/offline generation passed; all 1,220 frontend unit tests passed. Extended `studio-shell-browser-qa.mjs` passed in Chromium and WebKit at 375, 390, 430, 768, 1024, 1440, 1920 px, 70 screenshots: pending/ready/error/profile/catalogue-error. Computed public background and gradient equal homepage in pending, ready, and profile; logo contained and square at >=92 px, contact CTA visible, no horizontal overflow, existing fail-closed publication and keyboard navigation checks retained.
