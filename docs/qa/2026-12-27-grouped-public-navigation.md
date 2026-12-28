# Grouped public navigation and independent studio catalogue

This UI-only follow-up is stacked on the compact studio visual changes. The desktop header presents Home, one grouped section disclosure, and Cabinet; mobile retains the established dock plus a grouped disclosure. The competition, community and information sections preserve enabled CMS entries and their ordering within each section. Studios is an independent canonical `/usd-pro` destination; existing `/partners?view=studios` and studio detail/cabinet/portfolio routes remain supported. An explicitly disabled studio feature hides its derived navigation entry. No API, schema, deployment or stored CMS settings changes.

## Verification

- Exact combined TypeScript/Vite, static routes and offline worker build passed; 1,221/1,221 frontend unit tests passed.
- Public entry gzip budget passed: CSS 50,332 bytes and JavaScript 135,788 bytes. Built route CSS and browser QA matrix tests: 8/8 passed.
- Chromium and WebKit: grouped navigation, active and alias links, independent partner/studio sections, focus/keyboard, outside click, route change, breakpoint resize and no overflow passed at 375, 390, 430, 768, 1024, 1440 and 1920 px (14 viewport runs; 28 screenshots). All fixture API data was synthetic, local and isolated.
- CMS navigation QA in Chromium at 320, 390 and 1440 px passed: save/reload, legacy and explicit visibility, order, preview, header, dock, footer, pause, controls and scoped WCAG checks.
