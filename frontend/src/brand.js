// The Forge mark: a molten anvil with three sparks on an obsidian tile with a gold rim.
// One source for every page. Each copy gets its own gradient ids, because a page shows the mark
// several times and an SVG gradient whose id first appears inside a hidden element would not paint.
let count = 0;

const ANVIL = 'M5 13h16c1 2.6 3.4 3.9 7 4v1.8h-7.2l-2 3.2h3.4V25H9.8v-3h3.4l-2-3.4C7.8 18 5.7 16.3 5 13z';
const SPARKS = 'M15 5.5v3M19.6 6.6l-1.3 2.6M10.4 6.6l1.3 2.6';

/** The mark as inline SVG. opts.id fixes the gradient id prefix (for marks written into HTML by hand). */
export function markSVG(opts) {
  const id = (opts && opts.id) || 'fm' + (++count);
  return '<svg viewBox="0 0 32 32" aria-hidden="true"><defs>' +
    '<linearGradient id="' + id + 't" x1="0" y1="0" x2="0" y2="32" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#2B241C"/><stop offset="1" stop-color="#0C0A08"/></linearGradient>' +
    '<radialGradient id="' + id + 'g" cx="16" cy="22" r="14" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#FF7A45" stop-opacity=".45"/><stop offset="1" stop-color="#FF6B3D" stop-opacity="0"/></radialGradient>' +
    '<linearGradient id="' + id + 'r" x1="0" y1="0" x2="0" y2="32" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#F7E3B6" stop-opacity=".85"/><stop offset=".55" stop-color="#E6C07A" stop-opacity=".2"/><stop offset="1" stop-color="#E6C07A" stop-opacity=".1"/></linearGradient>' +
    '<linearGradient id="' + id + 'm" x1="7" y1="6" x2="25" y2="26" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#FCEDC8"/><stop offset=".48" stop-color="#E9B966"/><stop offset="1" stop-color="#FF6B3D"/></linearGradient>' +
    '</defs>' +
    '<rect width="32" height="32" rx="8" fill="url(#' + id + 't)"/>' +
    '<rect width="32" height="32" rx="8" fill="url(#' + id + 'g)"/>' +
    '<rect x=".5" y=".5" width="31" height="31" rx="7.5" fill="none" stroke="url(#' + id + 'r)"/>' +
    '<g transform="translate(16 16) scale(.9) translate(-16.5 -15.5)">' +
      '<path d="' + ANVIL + '" fill="url(#' + id + 'm)"/>' +
      '<path d="' + SPARKS + '" stroke="url(#' + id + 'm)" stroke-width="1.9" stroke-linecap="round"/>' +
    '</g></svg>';
}

/** A standalone SVG file of the mark (favicons and the desktop app's icons). */
export function markFile(size) {
  return markSVG({ id: 'f' }).replace('<svg viewBox="0 0 32 32" aria-hidden="true">',
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"' + (size ? ' width="' + size + '" height="' + size + '"' : '') + '>');
}
