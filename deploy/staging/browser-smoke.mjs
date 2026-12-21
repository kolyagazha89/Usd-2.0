import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire('/tooling/browser-test.cjs');
const { chromium } = require('playwright');
const origin = 'https://usd-staging.invalid';
const pin = process.env.USD_CANDIDATE_TLS_SPKI;
assert.match(pin ?? '', /^[A-Za-z0-9+/]{43}=$/, 'require the generated staging certificate pin');
const browser = await chromium.launch({
  args: ['--disable-background-networking', '--ignore-certificate-errors-spki-list=' + pin],
});

async function assertMetadata(page, path) {
  const marker = page.getByRole('complementary', { name: 'Тестовая среда' });
  await marker.waitFor();
  assert.match(await marker.innerText(), /Тестовый стенд USD.*Данные вымышлены/);
  await page.waitForFunction(({ origin, path }) => {
    return document.title.startsWith('[TEST] ')
      && document.querySelector('meta[name="robots"]')?.content === 'noindex, nofollow, noarchive'
      && document.querySelector('link[rel="canonical"]')?.href === origin + path
      && document.querySelector('#usd-public-structured-data') === null;
  }, { origin, path });
}

try {
  for (const width of [390, 1440]) {
    const mobile = width === 390;
    const context = await browser.newContext({
      viewport: { width, height: mobile ? 844 : 960 },
      isMobile: mobile, hasTouch: mobile, locale: 'ru-RU',
      serviceWorkers: 'block',
    });
    try {
      const external = new Set();
      const pageErrors = [];
      const realReads = new Set();
      await context.route('**/*', async route => {
        const requested = new URL(route.request().url());
        if (requested.origin !== origin) {
          external.add(requested.origin);
          return route.abort('blockedbyclient');
        }
        return route.continue();
      });
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      page.on('pageerror', error => pageErrors.push(error.message));
      page.on('response', response => {
        const url = new URL(response.url());
        if (url.origin === origin && response.ok()) realReads.add(url.pathname);
      });
      const stagePath = '/stages/rehearsal-stage';
      const response = await page.goto(origin + stagePath, { waitUntil: 'domcontentloaded' });
      assert.equal(response?.status(), 200);
      assert.match(response.headers()['x-robots-tag'] ?? '', /noindex/);
      await page.getByRole('heading', { name: 'Synthetic stage', exact: true }).waitFor();
      await assertMetadata(page, stagePath);
      const resultsPath = '/results?stageId=rehearsal-stage';
      const stageResults = page.getByRole('link', { name: 'Результаты этапа', exact: true });
      assert.equal(await stageResults.getAttribute('href'), resultsPath, 'stage results must point to this protocol');
      await stageResults.click();
      await page.waitForURL(origin + resultsPath);
      const results = page.locator('.public-results-workspace[data-results-state="ready"]');
      // Scoreboard renders layout-specific copies; the first DOM match can
      // belong to the CSS-hidden desktop podium on a phone.
      await results.getByText(/154[,.]12/).filter({ visible: true }).first().waitFor();
      await assertMetadata(page, '/results');
      assert.ok(realReads.has('/__staging_api/stages/public/rehearsal-stage'), 'stage was read from the real API');
      assert.ok(realReads.has('/__staging_api/results/stage/rehearsal-stage'), 'result was read from the real API');
      assert.deepEqual([...external], [], 'candidate attempted a network request outside its own origin');
      assert.deepEqual(pageErrors, [], 'unexpected browser exceptions');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        'candidate results must not cause horizontal overflow');
      await page.goto(origin + '/login', { waitUntil: 'domcontentloaded' });
      await page.getByRole('complementary', { name: 'Тестовая среда' }).waitFor();
      await page.waitForFunction(() => document.title === '[TEST] Вход — USD');
      console.log('Private HTTPS candidate browser acceptance:', width, 'px');
    } finally { await context.close(); }
  }
} finally { await browser.close(); }
