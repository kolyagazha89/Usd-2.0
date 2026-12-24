// Exercise the real npm CLI against an isolated loopback registry. Only the
// backoff sleep is stubbed here. The shell suite checks the requested delays.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const runner = fileURLToPath(new URL('../backend/docker/npm-retry.sh', import.meta.url));

test('locked npm installs recover from timeouts and fail on corrupt bytes', {timeout: 30000}, async t => {
  const cwd = mkdtempSync(join(tmpdir(), 'usd-npm-'));
  t.after(() => rmSync(cwd, {force: true, recursive: true}));
  const pkg = {name: 'client', version: '1.0.0', dependencies: {fixture: '1.0.0'}};
  writeFileSync(join(cwd, 'package.json'), JSON.stringify(pkg));
  mkdirSync(join(cwd, 'package'));
  writeFileSync(join(cwd, 'package/package.json'), JSON.stringify({name: 'fixture', version: '1.0.0'}));
  const bytes = execFileSync('tar', ['-czf', '-', 'package'], {cwd});
  const integrity = 'sha512-' + createHash('sha512').update(bytes).digest('base64');
  writeFileSync(join(cwd, 'sleep'), '#!/bin/sh\nexit 0\n', {mode: 0o700});
  let downloads = 0;
  let corrupt = false;
  const registry = createServer((req, res) => {
    if (req.url !== '/fixture.tgz') {
      res.writeHead(200, {'Content-Type': 'application/json'});
      return res.end('{}');
    }
    if (++downloads <= 2) return; // Force two real socket deadlines.
    res.end(corrupt ? Buffer.concat([bytes, Buffer.from('bad')]) : bytes);
  });
  await new Promise(resolve => registry.listen(0, '127.0.0.1', resolve));
  t.after(() => { registry.close(); registry.closeAllConnections(); });
  const url = 'http://127.0.0.1:' + registry.address().port;
  const dep = {version: '1.0.0', resolved: url + '/fixture.tgz', integrity};
  writeFileSync(join(cwd, 'package-lock.json'), JSON.stringify({
    lockfileVersion: 3, packages: {'': pkg, 'node_modules/fixture': dep},
  }));
  const install = cache => promisify(execFile)('bash', [
    runner, '3', 'npm', 'ci', '--foreground-scripts', '--prefer-offline',
    '--registry=' + url, '--cache=' + join(cwd, cache),
    // Force the CLI to surface its first transport failure to our wrapper.
    '--fetch-timeout=1000', '--fetch-retries=0',
  ], {cwd, env: {...process.env, PATH: cwd + ':' + process.env.PATH}});
  const success = await install('cold');
  assert.equal(downloads, 3);
  assert.match(success.stderr, /attempt 2 of 3/);
  corrupt = true;
  await assert.rejects(install('separate-cache'), error => {
    assert.match(error.stdout, /EINTEGRITY/);
    assert.doesNotMatch(error.stderr, /retrying in/);
    return true;
  });
});
