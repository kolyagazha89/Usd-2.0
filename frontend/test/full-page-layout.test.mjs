import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

test('public stage poster images inherit their natural aspect ratio and height', () => {
  const css = read('../src/public/premium-public.css');
  assert.match(css, /\.usd-live \.public-stage-detail img\.public-stage-poster/);
  assert.match(css, /\.usd-live \.public-stage-card img\.public-stage-list-poster/);
  const block = css.slice(css.indexOf('/* Release: a 9:16 event poster'));
  assert.match(block, /height:\s*auto\s*!important/);
  assert.match(block, /aspect-ratio:\s*auto\s*!important/);
  assert.match(block, /max-height:\s*none\s*!important/);
});

test('admin forms do not own their viewport height or vertical scrolling', () => {
  const css = read('../src/admin/legacy-feature-styles.css');
  const block = css.slice(css.lastIndexOf('/* Admin detail/edit routes are ordinary'));
  assert.match(block, /\.main \.content \.modal-form/);
  assert.match(block, /height:\s*auto\s*!important/);
  assert.match(block, /max-height:\s*none\s*!important/);
  assert.match(block, /overflow:\s*visible\s*!important/);
});

test('import row resolution is routed as a document page without a modal overlay', () => {
  const page = read('../src/admin/ImportPage.tsx');
  const routes = read('../src/admin/AdminRoutes.tsx');
  assert.match(page, /\/admin\/import\/resolve\?jobId=/);
  assert.match(page, /<ImportResolutionPage /);
  assert.doesNotMatch(page, /<div className="import-resolution-overlay"/);
  assert.doesNotMatch(page, /aria-modal="true"/);
  assert.match(routes, /<ImportPage path=\{path\} go=\{go\}/);
});

test('resource details and embedded classes use URL routes', () => {
  const resource = read('../src/admin/ResourcePage.tsx');
  const classes = read('../src/admin/CompetitionPages.tsx');
  assert.match(resource, /routeViewId=routeParams\.get\('view'\)/);
  assert.match(resource, /'view='\+encodeURIComponent\(row\.id\)/);
  assert.match(classes, /<ResourcePage embedded routeEditors/);
});

test('classes and directions list pages expose a routed create action', () => {
  const classes = read('../src/admin/CompetitionPages.tsx');
  const resource = read('../src/admin/ResourcePage.tsx');
  // Embedded resources do not render their own page-heading action.
  assert.match(resource, /return embedded\?wrapped:<PageFrame/);
  assert.match(classes, /const showCreateAction=routePath\.split\('\?'\)\[0\]==='\/admin\/classes'/);
  assert.match(classes, /showCreateAction&&<button/);
  assert.match(classes, /go\('\/admin\/classes\/new\?tab='\+tab\)/);
  assert.match(classes, /isClasses\?'Добавить класс':'Добавить направление'/);
});
