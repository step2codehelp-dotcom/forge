// Picking the Windows installer to offer on the home page from GitHub releases.
// GitHub lists releases sorted by tag name as text (desktop-v0.4.9 before desktop-v0.4.22), so sort by version.

const exeOf = r => {
  const assets = (r && r.assets) || [];
  return assets.find(a => /_x64-setup\.exe$/i.test(a.name)) || assets.find(a => a.name === 'Forge-Setup.exe');
};
const isDesktop = r => !!r && !r.draft && !r.prerelease && /^desktop-v/.test(r.tag_name || '') && !!exeOf(r);
const versionOf = r => r.tag_name.replace(/^desktop-v/, '');
const parts = r => versionOf(r).split('.').map(n => parseInt(n, 10) || 0);

/** Sort comparator: the highest version first (0.4.22 before 0.4.9). */
export function newerFirst(a, b) {
  const x = parts(a), y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((y[i] || 0) !== (x[i] || 0)) return (y[i] || 0) - (x[i] || 0);
  return 0;
}

/** The newest published desktop release with an installer, as { url, version }, or null. */
export function pickNewest(list) {
  const r = (list || []).filter(isDesktop).sort(newerFirst)[0];
  return r ? { url: exeOf(r).browser_download_url, version: versionOf(r) } : null;
}
