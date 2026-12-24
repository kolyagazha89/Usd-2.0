# Single-document editor core (isolated candidate)

This module is not mounted in the production author page. Mount **one**
`mountDocument(parent, {blocks, ...})` per open article; call `destroy()` on
unmount. Documents use the existing six block kinds as their legacy
projection. The optional marks, heading level, list style, gallery ID and
divider must be consumed by a version-aware writer/renderer before this can be
enabled. No route, public flag, server or database write is added here.

- Include `prosemirror-view/style/prosemirror.css` on the author page; layer USD
  column, typography, focus and mobile toolbar styles on top. Do not mount a
  textarea per paragraph or recreate the view on every change.
- `onChange(blocks)` / `blocks()` is the live editing projection, including the
  author's trailing empty paragraph. Use it for local draft snapshots.
  `toSavedArticleBlocks(view.state.doc)` removes empty writing placeholders
  and trims the legacy text/items without losing marks. Never use that
  projection to reset the live caret or history. Schema validation, entry
  ownership, size limits, concurrency and idempotent publication remain
  mandatory server responsibilities.
- For toolbar actions prevent pointer-down stealing focus, then run a command
  on click. Dialogs can call `saveSelection()` and `restoreSelection()`; the
  selection bookmark maps through document transactions. Do not dispatch
  formatting in the middle of native IME composition.
- `onFiles(files, anchor)` delegates to the existing permission-scoped upload
  queue. Complete the batch in input order with
  `insertPhotos(anchor, photos)`, or cancel its anchor. `renderPhoto` must fetch
  the authorized asset; no pasted HTML image URL is fetched by this module.
  The caption is editable within the same document. Never store object URLs
  or HTML in the persisted article. Outstanding upload anchors are in-memory;
  persisting a queue across reload and managing local photo blobs belongs to
  the surrounding draft integration.
- Full real iOS keyboard, dictation and autocorrection must be tested separately
  on hardware. Desktop WebKit over a 375px viewport is not that test.

From `frontend`: run
`node --experimental-strip-types --test src/garage-journal/document-engine/model.test.mjs`.
The native browser test starts an ephemeral loopback server and bundles the
actual source with esbuild. Set `USD_BROWSER_TOOLING` to an installed Playwright
node_modules directory, `USD_CHROMIUM_PATH` and `USD_WEBKIT_PATH` to compatible
binaries, and `USD_TEST_WIDTHS=320,375,390,430,768,1024,1440`. Run
`node src/garage-journal/document-engine/browser-test.mjs`. Its sample
articles and photos are synthetic and never call USD APIs.
