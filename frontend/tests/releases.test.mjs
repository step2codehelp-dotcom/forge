// The home page offers the newest Windows installer: by version number, not GitHub's text order.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pickNewest } from '../src/releases.js';

const rel = (v, extra) => Object.assign({ tag_name: 'desktop-v' + v, draft: false, prerelease: false,
  assets: [{ name: 'Forge_' + v + '_x64-setup.exe', browser_download_url: 'https://x/' + v + '.exe' }, { name: 'latest.json' }] }, extra);

test('0.4.22 is newer than 0.4.9, whatever order GitHub lists them in', () => {
  const list = ['0.4.9', '0.4.8', '0.4.3', '0.4.22', '0.4.21', '0.4.2', '0.4.19', '0.4.10'].map(v => rel(v));
  assert.deepEqual(pickNewest(list), { url: 'https://x/0.4.22.exe', version: '0.4.22' });
  assert.equal(pickNewest([rel('0.10.0'), rel('0.9.99'), rel('1.0.0')]).version, '1.0.0');
});

test('drafts, pre-releases, other tags and releases without an installer are skipped', () => {
  const list = [rel('0.5.0', { draft: true }), rel('0.4.30', { prerelease: true }), rel('0.4.25', { assets: [{ name: 'latest.json' }] }),
    { tag_name: 'v9.9.9', assets: rel('9.9.9').assets }, rel('0.4.22')];
  assert.equal(pickNewest(list).version, '0.4.22');
  assert.equal(pickNewest([]), null);
  assert.equal(pickNewest(null), null);
});

test('the fixed-name installer works when the versioned one is missing', () => {
  const r = rel('0.4.22', { assets: [{ name: 'Forge-Setup.exe', browser_download_url: 'https://x/setup.exe' }] });
  assert.deepEqual(pickNewest([r]), { url: 'https://x/setup.exe', version: '0.4.22' });
});
