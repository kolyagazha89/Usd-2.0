import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workflow = readFileSync(path.join(root, '.github/workflows/public-browser-qa.yml'), 'utf8');

test('full candidate browser QA is parallelized into four safe independent shards', () => {
  assert.match(workflow, /suite:\s*\[core-desktop, core-mobile, visuals, accounts\]/);
  assert.match(workflow, /fail-fast:\s*false/);
  assert.match(workflow, /candidate-browser-qa-\$\{\{ matrix\.suite \}\}/);
  assert.match(workflow, /USD_BROWSER_SUITE: \$\{\{ matrix\.suite \}\}/);
  assert.match(workflow, /npm test/);
});

test('every original browser QA and offline boundary step remains exactly once and has its shard gate', () => {
  const part = workflow.split('  candidate-accessibility:')[0];
  const scripts = {
    'core-desktop': [
      'maintenance-browser-qa.mjs',
      'admin-drawer-swipe-browser-qa.mjs',
      'admin-navigation-browser-qa.mjs',
      'admin-result-cards-browser-qa.mjs',
      'car-merge-browser-qa.mjs',
      'stage-actions-browser-qa.mjs',
      'public-browser-read-recheck.test.mjs',
      'online-release-preflight.test.mjs',
      'browser-qa-routing-regression.mjs',
    ],
    'core-mobile': ['public-ui-remediation-browser-qa.mjs', 'route-bootstrap-browser-qa.mjs'],
    visuals: [
      'safe-area-browser-qa.mjs',
      'css-cascade-browser-qa.mjs',
      'home-logo-browser-qa.mjs',
      'qa-home-winners.mjs',
      'qa-season-finals.mjs',
      'partner-image-browser-qa.mjs',
      'rules-browser-qa.mjs',
    ],
    accounts: [
      'team-management-browser-qa.mjs',
      'simple-team-browser-qa.mjs',
      'account-security-browser-qa.mjs',
      'verification-resend-browser-qa.mjs',
    ],
  };
  const expected = Object.values(scripts).flat();
  assert.match(workflow, /USD_CANDIDATE_QA_WIDTHS:/);
  assert.match(workflow, /390,320/);
  assert.match(workflow, /1440,1024/);
  assert.match(part, /if: matrix\.suite == 'core-desktop' \|\| matrix\.suite == 'core-mobile'\n\s+run: node scripts\/candidate-browser-qa\.mjs/);
  assert.equal((part.match(/run: node scripts\/candidate-browser-qa\.mjs/g) || []).length, 1);
  // The PWA proof intentionally uses a multiline step for the two engines.
  // Keep it non-optional, mobile-only, and exactly once for each engine.
  assert.match(part,/name: Verify mobile install suggestion, explicit prompt and private cooldown\n\s+if: matrix\.suite == 'core-mobile'\n\s+env:\n\s+USD_PWA_SHOTS: candidate-browser-qa\/pwa-install\n\s+run: \|\n\s+USD_PWA_ENGINE=chromium node scripts\/pwa-install-hint-browser-qa\.mjs\n\s+USD_PWA_ENGINE=webkit node scripts\/pwa-install-hint-browser-qa\.mjs/);
  assert.equal((part.match(/node scripts\/pwa-install-hint-browser-qa\.mjs/g)||[]).length,2);

  const allSteps = [...part.matchAll(/^ {6}- name: ([^\n]+)\n {8}if: matrix\.suite == '([^']+)'\n(?: {8}env:[^\n]*\n(?: {10}[^\n]*\n)*?)? {8}run: node (?:--test )?scripts\/([^\s\n]+)/gm)];
  assert.equal(allSteps.filter(x => x[3] === 'public-browser-qa-matrix.test.mjs' && x[2] === 'core-desktop').length, 1);
  const steps = allSteps.filter(x => x[3] !== 'public-browser-qa-matrix.test.mjs');
  assert.equal(steps.length, expected.length, 'every browser invocation must be gated and retained');
  const got = steps.map(x => x[3]);
  assert.equal(new Set(got).size, expected.length, 'no duplicate browser runs');
  for (const [suite, filenames] of Object.entries(scripts)) {
    for (const filename of filenames) {
      const matching = steps.filter(x => x[2] === suite && x[3] === filename);
      assert.equal(matching.length, 1, filename + ' must run exactly once in ' + suite);
    }
  }
});

test('all candidate shards independently build and keep screenshot artifacts', () => {
  assert.match(workflow, /if \[ "\$USD_BROWSER_SUITE" = "core-desktop" \]; then npm test; fi/);
  assert.match(workflow, /npm run build/);
  assert.match(workflow, /name: candidate-browser-qa-\$\{\{ matrix\.suite \}\}-\$\{\{ github\.run_attempt \}\}/);
  assert.match(workflow, /if: always\(\)/);
  assert.match(workflow, /timeout-minutes:\s*30/);
});

test('team directory and season comparison are tested as separate, accessible screens on both browser widths', () => {
  const candidate = readFileSync(path.join(root, 'scripts/candidate-browser-qa.mjs'), 'utf8');
  const start = candidate.indexOf("if(role===null&&route==='/teams'){");
  const end = candidate.indexOf("if(role===null&&(route==='/cars/car1'", start);
  assert.ok(start >= 0 && end > start, 'team QA must stay in both public browser matrix suites');
  const teamJourney = candidate.slice(start, end);
  const catalog = "getByRole('button',{name:'Каталог команд'})";
  const results = "getByRole('button',{name:'Результаты по этапам и сезонам'})";
  const standings = "getByRole('button',{name:/Показать выступления · USD Team/})";
  assert.match(teamJourney, /\.team-public-directory/, 'verify directory on the initial catalog screen');
  assert.match(teamJourney, /\.p-team-card/, 'directory should show actual team links');
  assert.match(teamJourney, /\.team-standings/, 'keep season and stage protocol assertions');
  assert.ok(teamJourney.indexOf(catalog) !== -1, 'check the catalog tab');
  assert.ok(teamJourney.indexOf(results) !== -1, 'check the results tab');
  assert.ok(teamJourney.indexOf('await resultsTab.click();') > 0 && teamJourney.indexOf('await resultsTab.click();') < teamJourney.indexOf(standings),
    'open the results tab before inspecting the standings');
  assert.ok(teamJourney.lastIndexOf('await catalogTab.click();') > teamJourney.indexOf(standings),
    'return to the catalog and verify it remains accessible');
  const measurementAssertion=teamJourney.match(/assert\.match\(await comparison\.innerText\(\),\/([^/]+)\/,'MPS values remain distinct/);
  assert.ok(measurementAssertion,'keep an actual result measurement check after expanding a team');
  const measurementPattern=new RegExp(measurementAssertion[1]);
  assert.match('30.500 м/с',measurementPattern,'the browser QA regex must accept actual MPS result');
  assert.doesNotMatch('30x500 м/с',measurementPattern,'decimal separator must be treated literally');
});

test('candidate checks authorize the exact main SHA and deployed browser checks follow a confirmed release',()=>{
  const live=readFileSync(path.join(root,'.github/workflows/deployed-public-browser-qa.yml'),'utf8');
  assert.match(workflow,/push:\n    branches: \[main\]/);
  assert.match(workflow,/candidate-accessibility:/);
  assert.doesNotMatch(workflow,/live-public-layout:|run: node scripts\/public-browser-qa\.mjs/);
  assert.match(live,/workflows: \[Request USD home-PC deploy after images and main checks\]/);
  assert.match(live,/workflow_run\.conclusion == 'success'/);
  assert.match(live,/width: \[1440, 390\]/);
  assert.match(live,/run: node scripts\/public-browser-qa\.mjs/);
  assert.doesNotMatch(live,/continue-on-error|self-hosted/);
});

test('owner passport links and authority have permanent Chromium/WebKit and isolated PostgreSQL coverage',()=>{
  const dedicated=readFileSync(path.join(root,'.github/workflows/studio-owner-visibility-ci.yml'),'utf8');
  // Stacked audit PRs must exercise these paths as well as future direct main PRs.
  assert.match(dedicated,/pull_request:\n    paths:/);
  assert.match(dedicated,/'backend\/src\/participants\/\*\*'/);
  assert.match(dedicated,/'backend\/test\/public-studio-ownership\.e2e-spec\.ts'/);
  assert.match(dedicated,/'frontend\/src\/public\/AthletePassport\.tsx'/);
  assert.match(dedicated,/'frontend\/src\/public\/athlete-passport\.css'/);
  assert.match(dedicated,/'scripts\/studio-owner-badge-browser-qa\.mjs'/);
  assert.match(dedicated,/image: postgres:18\b/);
  const pg=dedicated.slice(dedicated.indexOf('      - name: Verify the public owner badge over real participant and studio authority'),dedicated.indexOf('\n  browser:'));
  assert.match(pg,/USD_PUBLIC_STUDIO_OWNERSHIP_TEST: '1'/);
  assert.match(pg,/127\.0\.0\.1:5432\/usd_public_studio_ownership_test/);
  assert.match(pg,/CREATE DATABASE usd_public_studio_ownership_test/);
  assert.match(pg,/export DATABASE_URL="\$USD_PUBLIC_STUDIO_OWNERSHIP_DATABASE_URL"/);
  assert.ok(pg.indexOf('prisma migrate deploy')<pg.indexOf('test/public-studio-ownership.e2e-spec.ts'));
  assert.match(pg,/--runInBand --runTestsByPath test\/public-studio-ownership\.e2e-spec\.ts/);
  const badgeSteps=[...dedicated.matchAll(/- name: Verify owner passport badge in (Chromium|WebKit) at all seven viewports\n([\s\S]*?)run: node scripts\/studio-owner-badge-browser-qa\.mjs/g)];
  assert.deepEqual(badgeSteps.map(m=>m[1]),['Chromium','WebKit']);
  assert.equal((dedicated.match(/run: node scripts\/studio-owner-badge-browser-qa\.mjs/g)||[]).length,2);
  for(const [_,engine,body] of badgeSteps){
    assert.match(body,new RegExp('USD_BROWSER_ENGINE: '+engine.toLowerCase()));
    assert.match(body,/USD_CANDIDATE_QA_WIDTHS: '375,390,430,768,1024,1440,1920'/);
    assert.match(body,/USD_QA_SHOTS: .*studio-visibility-proof\/owner-passport/);
    assert.match(body,/!cancelled\(\) && steps\.build\.outcome == 'success'/);
  }
  assert.doesNotMatch(dedicated,/continue-on-error/);
});

test('combined regional role QA remains independent, normal and fixture-gated on both engines',()=>{
 const roleJob=workflow.split('  candidate-regional-role-authorities:')[1]?.split('  candidate-partner-central-review:')[0];
 assert.ok(roleJob);
 assert.match(workflow,/candidate-regional-staff-calendar:/);
 assert.match(roleJob,/engine: \[chromium, webkit\]/);
 assert.match(roleJob,/mode: \[normal, gated\]/);
 assert.match(roleJob,/USD_QA_WIDTHS: '375,390,430,768,1024,1440,1920'/);
 assert.match(roleJob,/if: matrix.mode == 'normal'/);
 assert.match(roleJob,/env -u VITE_USD_PARTNER_PROPOSAL_REVIEW_RELEASE -u VITE_USD_REGIONAL_STAFF_ACTIVE_READ_RELEASE -u VITE_USD_REGIONAL_JUDGE_INSPECTION_CREATE_RELEASE -u VITE_USD_PARTNER_EVENT_DRAFT_RELEASE/);
 assert.match(roleJob,/if: matrix.mode == 'gated'/);
 assert.match(roleJob,/VITE_USD_REGIONAL_STAFF_ACTIVE_READ_RELEASE: active-readonly-v1/);
 assert.match(roleJob,/VITE_USD_REGIONAL_JUDGE_INSPECTION_CREATE_RELEASE: vehicle-inspection-create-v1/);
 assert.match(roleJob,/VITE_USD_PARTNER_EVENT_DRAFT_RELEASE: partner-event-draft-v1/);
 assert.match(roleJob,/node scripts\/public-entry-budget\.mjs/);
 for(const script of ['regional-judge-inspection-authority-browser-qa','regional-judge-inspection-recipient-browser-qa','partner-event-draft-browser-qa','regional-calendar-authority-browser-qa','regional-staff-draft-browser-qa'])assert.ok(roleJob.includes('run: node scripts/'+script+'.mjs'),script);
 assert.doesNotMatch(roleJob,/continue-on-error|self-hosted|api\.usd-russia\.ru/);
 assert.match(roleJob,/if: always\(\)/);
});


test('central proposal review has an independent normal and gated browser matrix with exact recipient proof',()=>{
 const reviewJob=workflow.split('  candidate-partner-central-review:')[1]?.split('  candidate-regional-intake-measurement:')[0];
 assert.ok(reviewJob);
 assert.match(reviewJob,/engine: \[chromium, webkit\]/);
 assert.match(reviewJob,/mode: \[normal, gated\]/);
 assert.match(reviewJob,/USD_QA_WIDTHS: '375,390,430,768,1024,1440,1920'/);
 assert.match(reviewJob,/if: matrix.mode == 'normal'/);
 assert.match(reviewJob,/env -u VITE_USD_PARTNER_PROPOSAL_REVIEW_RELEASE -u VITE_USD_REGIONAL_STAFF_ACTIVE_READ_RELEASE -u VITE_USD_REGIONAL_JUDGE_INSPECTION_CREATE_RELEASE -u VITE_USD_PARTNER_EVENT_DRAFT_RELEASE/);
 assert.match(reviewJob,/VITE_USD_PARTNER_PROPOSAL_REVIEW_RELEASE: proposal-central-review-v1/);
 assert.match(reviewJob,/VITE_USD_PARTNER_EVENT_DRAFT_RELEASE: partner-event-draft-v1/);
 assert.match(reviewJob,/node scripts\/public-entry-budget\.mjs/);
 assert.match(reviewJob,/USD_QA_PARTNER_PROPOSAL_REVIEW_UI:[^\n]+\n\s+USD_QA_OUT: candidate-partner-review\/central\n\s+run: node scripts\/partner-proposal-review-browser-qa\.mjs/);
 assert.match(reviewJob,/USD_QA_PARTNER_EVENT_DRAFT_UI:[^\n]+\n\s+USD_QA_PARTNER_PROPOSAL_REVIEW_UI:[^\n]+\n\s+USD_QA_OUT: candidate-partner-review\/recipient\n\s+run: node scripts\/partner-event-draft-browser-qa\.mjs/);
 assert.doesNotMatch(reviewJob,/continue-on-error|self-hosted|api\.usd-russia\.ru/);
 assert.match(reviewJob,/if: always\(\)/);
});


test('measurement and national intake candidate gates stay independent and default off',()=>{
 const job=workflow.split('  candidate-regional-intake-measurement:')[1]?.split('  candidate-central-measurement-review:')[0];assert.ok(job);
 assert.match(job,/engine: \[chromium, webkit\]/);assert.match(job,/mode: \[normal, gated\]/);assert.match(job,/USD_QA_WIDTHS: '375,390,430,768,1024,1440,1920'/);
 assert.match(job,/env -u VITE_USD_PARTNER_PROPOSAL_REVIEW_RELEASE[^\n]+-u VITE_USD_REGIONAL_JUDGE_MEASUREMENT_RELEASE -u VITE_USD_NATIONAL_INTAKE_PREVIEW/);
 assert.match(job,/VITE_USD_REGIONAL_JUDGE_MEASUREMENT_RELEASE: private-pending-measurement-v1/);assert.match(job,/VITE_USD_NATIONAL_INTAKE_PREVIEW: national-intake-readiness-v1/);
 assert.match(job,/node scripts\/public-entry-budget\.mjs/);
 for(const script of ['regional-judge-measurement-authority-browser-qa','regional-judge-measurement-recipient-browser-qa','national-intake-readiness-browser-qa'])assert.ok(job.includes('run: node scripts/'+script+'.mjs'),script);
 assert.doesNotMatch(job,/continue-on-error|self-hosted|api\.usd-russia\.ru/);assert.match(job,/if: always\(\)/);
});


test('central measurement review remains independent of capture and intake gates',()=>{
 const job=workflow.split('  candidate-central-measurement-review:')[1]?.split('  candidate-market-commercial:')[0];assert.ok(job);
 assert.match(job,/engine: \[chromium, webkit\]/);assert.match(job,/mode: \[normal, gated\]/);assert.match(job,/USD_QA_WIDTHS: '375,390,430,768,1024,1440,1920'/);
 assert.match(job,/if: matrix.mode == 'normal'[\s\S]+-u VITE_USD_NATIONAL_MEASUREMENT_REVIEW_RELEASE/);
 assert.match(job,/VITE_USD_NATIONAL_MEASUREMENT_REVIEW_RELEASE: private-measurement-review-read-v1/);
 assert.doesNotMatch(job,/VITE_USD_REGIONAL_JUDGE_MEASUREMENT_RELEASE:|VITE_USD_NATIONAL_INTAKE_PREVIEW:|VITE_USD_REGIONAL_STAFF_ACTIVE_READ_RELEASE:/);
 assert.match(job,/node scripts\/public-entry-budget\.mjs/);
 assert.match(job,/USD_QA_NATIONAL_MEASUREMENT_REVIEW_UI:[^\n]+\n\s+USD_QA_OUT: candidate-measurement-review\n\s+run: node scripts\/central-measurement-review-browser-qa\.mjs/);
 assert.doesNotMatch(job,/continue-on-error|self-hosted|api\.usd-russia\.ru/);assert.match(job,/if: always\(\)/);
});
