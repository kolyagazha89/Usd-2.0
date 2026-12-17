import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {JSDOM} from 'jsdom';
import {build} from 'esbuild';
import {act, createElement} from 'react';
import {createRoot} from 'react-dom/client';

const api = 'https://api.example.test';
const managed = api + '/media/public-file/SITE_ASSET/branding-logoUrl';
const local = '/usd/usd-emblem-192.webp';

test('account pages: display USD immediately and only replace it with a working admin logo', async t => {
  const temp = await mkdtemp(join(import.meta.dirname, '.account-logo-'));
  const dom = new JSDOM('<div id="root"></div>', {url: 'https://usd.test/login'});
  const {window} = dom;
  const globals = {window, location: window.location, document: window.document, localStorage: window.localStorage,
    HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true};
  const previous = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  try {
    Object.assign(globalThis, globals);
    const outfile = join(temp, 'account.mjs');
    await build({
      entryPoints: [join(import.meta.dirname, '../src/PublicAccount.tsx')],
      bundle: true, platform: 'node', format: 'esm', jsx: 'automatic', outfile,
      packages: 'external', loader: {'.css':'empty'}, define: {'import.meta.env': JSON.stringify({VITE_API_URL: api})},
    });
    const {LoginScreen} = await import(pathToFileURL(outfile).href);
    const host = window.document.querySelector('#root');
    let status, logoUrl, pending, requests, root;
    window.fetch = async (url, options) => {
      requests.push([url,options.credentials]);
      return Response.json({logoUrl}, {status});
    };
    window.Image = class {
      set src(url) { pending.push({url, resolve: () => this.onload?.(), reject: () => this.onerror?.()}); }
    };
    const pair = () => [...host.querySelectorAll('.login-card img')].map(img => img.getAttribute('src'));
    async function render(value, code = 200) {
      logoUrl = value; status = code; pending = []; requests = [];
      root = createRoot(host);
      await act(async () => root.render(createElement(LoginScreen, {onLogin: async () => {}})));
      assert.deepEqual(pair(), [local, local]);
      assert.equal(host.querySelector('.usd-auth-story-brand').getAttribute('href'), '/');
      const base = window.__USD_VENUE_MODE__ ? '/venue-api' : api;
      assert.deepEqual(requests, [[base + '/site-settings/public/branding', 'omit']]);
    }
    await t.test('empty settings do not probe a stale logo or any guessed image URL', async () => {
      localStorage.setItem('usd_brand_logo', managed);
      await render(null);
      assert.equal(pending.length, 0);
      assert(!localStorage.getItem('usd_brand_logo'));
      await act(async () => root.unmount());
    });
    await t.test('legacy public metadata resolves to the actual bytes, once for both positions', async () => {
      await render('/media/public/SITE_ASSET/branding-logoUrl');
      assert.deepEqual(pending.map(p => p.url), [managed]);
      await act(async () => pending[0].resolve());
      assert.deepEqual(pair(), [managed, managed]);
      assert.equal(localStorage.getItem('usd_brand_logo'), managed);
      await act(async () => root.unmount());
    });
    await t.test('a temporary settings failure preserves a previously loaded valid logo', async () => {
      localStorage.setItem('usd_brand_logo', managed);
      await render(null, 503);
      assert.equal(pending[0].url, managed);
      await act(async () => pending[0].resolve());
      assert.deepEqual(pair(), [managed, managed]);
      await act(async () => root.unmount());
    });
    await t.test('an unreachable configured logo cannot replace the local artwork', async () => {
      await render(managed);
      await act(async () => pending[0].reject());
      assert.deepEqual(pair(), [local, local]);
      await act(async () => root.unmount());
    });
    await t.test('old API probes the historical path only on 404 and handles a late image error', async () => {
      await render(null, 404);
      assert.equal(pending[0].url, managed);
      await act(async () => pending[0].resolve());
      assert.deepEqual(pair(), [managed, managed]);
      await act(async () => host.querySelector('.brand-logo-login').dispatchEvent(new window.Event('error')));
      assert.equal(pair()[0], local);
      await act(async () => root.unmount());
    });
    await t.test('LAN branding never requests an external upload from the central deployment', async () => {
      window.__USD_VENUE_MODE__ = true;
      window.__USD_VENUE_API_BASE__ = '/venue-api';
      await render(managed);
      assert.equal(pending[0].url, 'https://usd.test/venue-api/media/public-file/SITE_ASSET/branding-logoUrl');
      await act(async () => pending[0].resolve());
      await act(async () => root.unmount());
      delete window.__USD_VENUE_MODE__;
      delete window.__USD_VENUE_API_BASE__;
    });
    await t.test('packaged art clears stale cache, and signed URLs are not stored', async () => {
      localStorage.setItem('usd_brand_logo', managed);
      await render(local);
      assert.equal(pending.length, 0);
      assert(!localStorage.getItem('usd_brand_logo'));
      await act(async () => root.unmount());
      localStorage.setItem('usd_brand_logo', managed);
      await render('https://cdn.example.test/logo.png?v=3');
      await act(async () => pending[0].resolve());
      assert.equal(pair()[0], 'https://cdn.example.test/logo.png?v=3');
      assert(!localStorage.getItem('usd_brand_logo'));
      await act(async () => root.unmount());
    });
    await t.test('rejects mixed content and ignores completion after unmount', async () => {
      await render('http://cdn.example.test/logo.png');
      assert.equal(pending.length,0);
      await act(async () => root.unmount());
      await render(managed);
      const late = pending[0];
      await act(async () => root.unmount());
      await render(null);
      await act(async () => late.resolve());
      assert.deepEqual(pair(), [local,local]);
      assert(!localStorage.getItem('usd_brand_logo'));
      await act(async () => root.unmount());
    });
  } finally {
    dom.window.close();
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
    await rm(temp, {recursive:true, force:true});
  }
});
