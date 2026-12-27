# USD Market — design audit, separate candidate

Based on the exact Market #844 source tree, with no new migrations, provider calls, feature changes or stock writes in this visual diff.
- Long product name and portrait image no longer push the purchase action below the first 375/390px viewport. The full photo is preserved.
- Catalogue price baselines align across variable title lengths; the search CTA matches the established USD red treatment.
- Cart quantity moves below the item at 740–1000px, where two-column checkout had squeezed product names.
- Operator catalogue: compact action labels preserve item identity and meaningful text.
- Inventory count: selected item name, complete SKU and actual warehouse remain visible independently of search; narrow count summary is a readable compact list.

## Evidence
Chromium and WebKit × 375, 390, 430, 768, 1024, 1440, 1920 × 10 rendered storefront and warehouse screens = 140 checked screenshots. The initial incomplete WebKit paints were retaken after stable rendering, not counted as evidence. No horizontal document overflow, page exceptions or real operations. Four synthetic reserve scenarios (390/1440 in both engines) passed with exact reserve body and a single simulated reserve, no payment. Market unit 175/175; TypeScript and Vite build passed. Existing commercial-storefront and stock-entry browser scripts now exercise the visual regression on both engines; final focused Chromium/WebKit fixture runs passed.

Images use synthetic product data and illustrative placeholder assets. Production, merchant credentials, actual payment/fiscal/marking acceptance, physical pickup, and CDEK shipment are outside this audit and remain separately gated. Do not merge this stacked visual candidate before the underlying reviewed Market candidate.
