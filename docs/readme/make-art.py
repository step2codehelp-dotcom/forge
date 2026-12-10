"""Builds the animated art for README.md: docs/readme/*.svg.

Each SVG carries a small subset of the site's own fonts (Fraunces, Geist and Geist Mono from
frontend/node_modules/@fontsource-variable), because GitHub shows README images in a sandbox that
can't load web fonts. The animations are CSS and SMIL inside the SVG, which GitHub plays. With
"reduce motion" turned on, every SVG shows its finished frame instead.

Run from the repository root, after `npm install` in frontend:

    python -m pip install fonttools brotli
    python docs/readme/make-art.py
"""
import base64
import html
import io
import pathlib
import random

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = pathlib.Path(__file__).resolve().parent
FONTS = ROOT / 'frontend' / 'node_modules' / '@fontsource-variable'

# The Molten palette (frontend/src/styles.css).
BG, PANEL, PANEL2, RAISED, LINE, LINE2 = '#0B0A08', '#13110E', '#0F0D0B', '#1A1713', '#24201A', '#363027'
TEXT, TEXT2, TEXT3, IVORY = '#EFE8DC', '#B3AA9B', '#7B7468', '#F6F0E5'
GOLD, GOLD_HI, OK = '#E6C07A', '#F7E3B6', '#8FCB8F'
SANS = "-apple-system,'Segoe UI',Helvetica,Arial,sans-serif"


# ------------------------------------------------------------------ fonts
class Face:
    def __init__(self, key, file, axes, fallback):
        font = instancer.instantiateVariableFont(TTFont(FONTS / file), axes)
        buf = io.BytesIO()
        font.flavor = None
        font.save(buf)
        self.key, self.raw, self.fallback = key, buf.getvalue(), fallback
        self.cmap, self.hmtx, self.upm = font.getBestCmap(), font['hmtx'].metrics, font['head'].unitsPerEm

    def width(self, text, size, ls=0.0):
        total = 0
        for ch in text:
            glyph = self.cmap.get(ord(ch))
            if glyph is None:
                raise SystemExit(f'{self.key} has no glyph for {ch!r}: draw it as a path')
            total += self.hmtx[glyph][0]
        return total / self.upm * size + ls * size * max(len(text) - 1, 0)

    def css(self, text):
        font = TTFont(io.BytesIO(self.raw))
        opts = subset.Options()
        opts.flavor, opts.hinting, opts.desubroutinize = 'woff2', False, True
        opts.layout_features = ['kern', 'liga', 'calt']
        opts.name_IDs, opts.notdef_outline = [1, 2], True
        sub = subset.Subsetter(opts)
        sub.populate(text=''.join(sorted(set(text + ' '))))
        sub.subset(font)
        font.flavor = 'woff2'
        out = io.BytesIO()
        font.save(out)
        data = base64.b64encode(out.getvalue()).decode()
        return "@font-face{font-family:%s;src:url(data:font/woff2;base64,%s) format('woff2')}" % (self.key, data)


FACE = {
    'FR': Face('FR', 'fraunces/files/fraunces-latin-opsz-normal.woff2', {'opsz': 96, 'wght': 370}, "Georgia,'Times New Roman',serif"),
    'FS': Face('FS', 'fraunces/files/fraunces-latin-opsz-normal.woff2', {'opsz': 24, 'wght': 440}, "Georgia,serif"),
    'FI': Face('FI', 'fraunces/files/fraunces-latin-opsz-italic.woff2', {'opsz': 96, 'wght': 380}, "Georgia,serif"),
    'G4': Face('G4', 'geist/files/geist-latin-wght-normal.woff2', {'wght': 420}, SANS),
    'G6': Face('G6', 'geist/files/geist-latin-wght-normal.woff2', {'wght': 600}, SANS),
    'GM': Face('GM', 'geist-mono/files/geist-mono-latin-wght-normal.woff2', {'wght': 430}, "ui-monospace,Menlo,Consolas,monospace"),
}


def width(text, face, size, ls=0.0):
    return FACE[face].width(text, size, ls)


# ------------------------------------------------------------------ SVG builder
class Art:
    def __init__(self, w, h, title):
        self.w, self.h, self.title = w, h, title
        self.defs, self.css, self.body = [], [], []
        self.chars = {}

    def add(self, *parts):
        self.body.extend(parts)

    def text(self, x, y, txt, face='G4', size=16, fill=TEXT, anchor=None, ls=0.0, attrs=''):
        lead = len(txt) - len(txt.lstrip(' '))
        if lead and anchor in (None, 'start'):   # SVG drops leading spaces: move the text instead
            x += width(' ' * lead, face, size) + ls * size * lead
            txt = txt[lead:]
        self.chars[face] = self.chars.get(face, '') + txt
        a = f' text-anchor="{anchor}"' if anchor else ''
        spacing = f' letter-spacing="{ls * size:.2f}"' if ls else ''
        return (f'<text x="{x:.1f}" y="{y:.1f}" class="{face}" font-size="{size}" fill="{fill}"{a}{spacing}{attrs}>'
                f'{html.escape(txt, quote=False)}</text>')

    def run(self, x, y, parts, size, anchor='start', ls=0.0):
        """One line made of [(text, face, fill)] pieces; returns (svg, total width)."""
        widths = [width(t, f, size, ls) + (ls * size if i < len(parts) - 1 else 0) for i, (t, f, _) in enumerate(parts)]
        total = sum(widths)
        cx = x - (total / 2 if anchor == 'middle' else total if anchor == 'end' else 0)
        out = []
        for (t, f, fill), w in zip(parts, widths):
            out.append(self.text(cx, y, t, f, size, fill, ls=ls))
            cx += w
        return ''.join(out), total

    def render(self):
        faces = ''.join(FACE[k].css(v) for k, v in sorted(self.chars.items()))
        classes = ''.join(f'.{k}{{font-family:{k},{FACE[k].fallback}}}' for k in sorted(self.chars))
        style = (faces + classes + ''.join(self.css) +
                 '@media (prefers-reduced-motion:reduce){*{animation:none!important}}')
        return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {self.w} {self.h}" width="{self.w}" height="{self.h}" '
                f'xml:space="preserve" role="img" aria-label="{html.escape(self.title)}"><title>{html.escape(self.title)}</title>'
                f'<style>{style}</style><defs>{"".join(self.defs)}</defs>{"".join(self.body)}</svg>')

    def save(self, name):
        data = self.render()
        (OUT / name).write_text(data, encoding='utf-8')
        print(f'{name}: {len(data) / 1024:.0f} KB')


def molten_defs(prefix=''):
    return (f'<linearGradient id="{prefix}molten" x1="0" y1="0" x2="1" y2="0">'
            '<stop offset="0" stop-color="#FAEBC6"/><stop offset=".3" stop-color="#ECC27A"/>'
            '<stop offset=".62" stop-color="#F49E58"/><stop offset="1" stop-color="#FF6B3D"/></linearGradient>'
            f'<linearGradient id="{prefix}gold" x1="0" y1="0" x2="0" y2="1">'
            '<stop offset="0" stop-color="#F8E4B4"/><stop offset=".52" stop-color="#E8BE6E"/><stop offset="1" stop-color="#D29B49"/></linearGradient>'
            f'<linearGradient id="{prefix}rim" x1="0" y1="0" x2="0" y2="1">'
            '<stop offset="0" stop-color="#F7E3B6" stop-opacity=".42"/><stop offset=".5" stop-color="#E6C07A" stop-opacity=".12"/>'
            '<stop offset="1" stop-color="#E6C07A" stop-opacity=".06"/></linearGradient>')


def card_bg(art, w, h, glow_y=None, rx=24, glow=.42, pulse=True):
    """The dark rounded card every piece of art sits on, so it reads well in GitHub's light theme too."""
    gy = h + 80 if glow_y is None else glow_y
    art.defs.append(
        f'<clipPath id="card"><rect width="{w}" height="{h}" rx="{rx}"/></clipPath>'
        f'<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#16120D"/><stop offset="1" stop-color="{BG}"/></linearGradient>'
        f'<radialGradient id="glow" cx="{w / 2}" cy="{gy}" r="{max(w, h) * .55}" gradientUnits="userSpaceOnUse">'
        f'<stop offset="0" stop-color="#FF7A45" stop-opacity="{glow}"/><stop offset=".42" stop-color="#F49E58" stop-opacity="{glow * .32:.2f}"/>'
        '<stop offset="1" stop-color="#F49E58" stop-opacity="0"/></radialGradient>'
        '<pattern id="dots" width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="11" cy="11" r="1" fill="#F6F0E5" fill-opacity=".07"/></pattern>'
        f'<radialGradient id="dotfade" cx=".5" cy=".55" r=".65"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#000"/></radialGradient>'
        f'<mask id="dotmask"><rect width="{w}" height="{h}" fill="url(#dotfade)"/></mask>')
    if pulse:
        art.css.append('@keyframes pulse{0%,100%{opacity:.75}50%{opacity:1}}.pulse{animation:pulse 6s ease-in-out infinite}')
    art.add('<g clip-path="url(#card)">',
            f'<rect width="{w}" height="{h}" fill="url(#bg)"/>',
            f'<rect width="{w}" height="{h}" fill="url(#dots)" mask="url(#dotmask)"/>',
            f'<rect width="{w}" height="{h}" fill="url(#glow)" class="{"pulse" if pulse else ""}"/>')


def card_end(art, w, h, rx=24):
    art.add('</g>', f'<rect x=".5" y=".5" width="{w - 1}" height="{h - 1}" rx="{rx - .5}" fill="none" stroke="url(#rim)"/>')


def mark(x, y, size, pid):
    """The Forge mark (frontend/src/brand.js) at (x, y)."""
    s = size / 32
    return (f'<g transform="translate({x} {y}) scale({s:.4f})"><defs>'
            f'<linearGradient id="{pid}t" x1="0" y1="0" x2="0" y2="32" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#2B241C"/><stop offset="1" stop-color="#0C0A08"/></linearGradient>'
            f'<radialGradient id="{pid}g" cx="16" cy="22" r="14" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#FF7A45" stop-opacity=".45"/><stop offset="1" stop-color="#FF6B3D" stop-opacity="0"/></radialGradient>'
            f'<linearGradient id="{pid}r" x1="0" y1="0" x2="0" y2="32" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#F7E3B6" stop-opacity=".85"/><stop offset=".55" stop-color="#E6C07A" stop-opacity=".2"/><stop offset="1" stop-color="#E6C07A" stop-opacity=".1"/></linearGradient>'
            f'<linearGradient id="{pid}m" x1="7" y1="6" x2="25" y2="26" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#FCEDC8"/><stop offset=".48" stop-color="#E9B966"/><stop offset="1" stop-color="#FF6B3D"/></linearGradient></defs>'
            f'<rect width="32" height="32" rx="8" fill="url(#{pid}t)"/><rect width="32" height="32" rx="8" fill="url(#{pid}g)"/>'
            f'<rect x=".5" y=".5" width="31" height="31" rx="7.5" fill="none" stroke="url(#{pid}r)"/>'
            '<g transform="translate(16 16) scale(.9) translate(-16.5 -15.5)">'
            f'<path d="M5 13h16c1 2.6 3.4 3.9 7 4v1.8h-7.2l-2 3.2h3.4V25H9.8v-3h3.4l-2-3.4C7.8 18 5.7 16.3 5 13z" fill="url(#{pid}m)"/>'
            f'<path class="spark" d="M15 5.5v3M19.6 6.6l-1.3 2.6M10.4 6.6l1.3 2.6" stroke="url(#{pid}m)" stroke-width="1.9" stroke-linecap="round"/></g></g>')


def check(x, y, color=OK, size=16, sw=1.8):
    s = size / 16
    return (f'<path transform="translate({x} {y}) scale({s:.3f})" d="M3.6 8.4l2.9 2.9 5.9-6.3" fill="none" '
            f'stroke="{color}" stroke-width="{sw / s:.2f}" stroke-linecap="round" stroke-linejoin="round"/>')


def arrow(x, y, color, size=14, sw=1.9):
    s = size / 14
    return (f'<path transform="translate({x} {y}) scale({s:.3f})" d="M1 7h12M8 2l5 5-5 5" fill="none" stroke="{color}" '
            f'stroke-width="{sw / s:.2f}" stroke-linecap="round" stroke-linejoin="round"/>')


def embers(art, w, h, n, seed, top=0.0):
    """Sparks rising from the bottom, as on the home page."""
    rnd = random.Random(seed)
    art.css.append(''.join(
        f'@keyframes rise{i}{{0%{{transform:translate(0,0);opacity:0}}12%{{opacity:.95}}70%{{opacity:.6}}'
        f'100%{{transform:translate({dx}px,-{dy}px);opacity:0}}}}'
        for i, (dx, dy) in enumerate([(-30, h * .9), (24, h * .8), (-12, h * .95), (40, h * .75), (-44, h * .85), (10, h)])))
    colors = ['#FFD9A0', '#F49E58', '#FF7A45', '#FAEBC6', '#ECC27A']
    out = []
    for i in range(n):
        x = rnd.uniform(.04, .96) * w
        y = h - rnd.uniform(0, .12) * h
        r = rnd.choice([1, 1.2, 1.4, 1.6, 2, 2.4])
        dur = rnd.uniform(5.5, 11)
        delay = -rnd.uniform(0, dur)
        c = rnd.choice(colors)
        halo = f'<circle cx="{x:.0f}" cy="{y:.0f}" r="{r * 3.2:.1f}" fill="{c}" fill-opacity=".12"/>' if r >= 2 else ''
        out.append(f'<g style="animation:rise{i % 6} {dur:.1f}s linear {delay:.1f}s infinite">{halo}'
                   f'<circle cx="{x:.0f}" cy="{y:.0f}" r="{r}" fill="{c}"/></g>')
    art.add(*out)


class Timeline:
    """Keyframes for a loop of T seconds; elements are visible when no animation runs (reduced motion)."""

    def __init__(self, art, T, end=None):
        self.art, self.T, self.n = art, T, 0
        self.end = T - 1.0 if end is None else end

    def p(self, t):
        return f'{max(0.0, min(100.0, t / self.T * 100)):.2f}%'

    def _cls(self, frames):
        self.n += 1
        name = f'k{self.n}'
        self.art.css.append(f'@keyframes {name}{{{frames}}}.{name}{{animation:{name} {self.T}s infinite}}')
        return name

    def appear(self, t, d=.45, dy=8, until=None, scale=None):
        """Hidden until t, eases in, stays until `until` (default: the loop's end), then fades out."""
        out = self.end if until is None else until
        hide = f'opacity:0;transform:scale({scale})' if scale else f'opacity:0;transform:translateY({dy}px)'
        frames = (f'0%,{self.p(t)}{{{hide}}}{self.p(t + d)},{self.p(out)}{{opacity:1;transform:none}}'
                  f'{self.p(out + .4)},100%{{opacity:0;transform:none}}')
        return self._cls(frames)

    def typing(self, t0, t1, dist, chars):
        """A curtain that slides right in character-sized steps, uncovering text."""
        frames = (f'0%,{self.p(t0)}{{transform:translateX(0);animation-timing-function:steps({chars},end)}}'
                  f'{self.p(t1)},100%{{transform:translateX({dist:.1f}px)}}')
        return self._cls(frames)


def typed(art, tl, x, y, w, h, bg, t0, t1, chars, cid):
    """Uncovers the text in (x, y, w, h) one character at a time, with a caret."""
    art.defs.append(f'<clipPath id="{cid}"><rect x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h}"/></clipPath>')
    return (f'<g clip-path="url(#{cid})"><g class="{tl.typing(t0, t1, w, chars)}">'
            f'<rect x="{x:.1f}" y="{y:.1f}" width="{w + 2:.1f}" height="{h}" fill="{bg}"/>'
            f'<g class="{tl.appear(t0, .05, dy=0, until=t1 + .3)}"><rect class="blink" x="{x:.1f}" y="{y + 3:.1f}" width="2" height="{h - 6}" fill="{GOLD}"/></g></g></g>')


# ------------------------------------------------------------------ hero
def hero():
    W, H = 1280, 500
    a = Art(W, H, 'Forge. You describe it. Forge builds it. The AI workspace for apps, slides and spreadsheets.')
    a.defs.append(molten_defs())
    card_bg(a, W, H, glow=.5)
    embers(a, W, H, 34, seed=7)
    card_end(a, W, H, rx=28)
    a.css.append('@keyframes up{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}'
                 '.up{animation:up .9s cubic-bezier(.2,.75,.2,1) both}'
                 '@keyframes flick{0%,100%{opacity:1}45%{opacity:.35}55%{opacity:1}}.spark{animation:flick 2.6s ease-in-out infinite}'
                 '@keyframes sheen{0%,55%{transform:translateX(-260px)}85%,100%{transform:translateX(320px)}}'
                 '.sheen{animation:sheen 5s ease-in-out 1.4s infinite both}'
                 '@keyframes halo{0%,100%{opacity:.55;transform:scale(.92)}50%{opacity:1;transform:scale(1.08)}}'
                 '.halo{transform-box:fill-box;transform-origin:center;animation:halo 4s ease-in-out infinite}')

    # Brand row: mark, wordmark, Beta chip.
    word_w = width('Forge', 'FR', 34, -.02)
    chip_w = width('BETA', 'G6', 11, .12) + 18
    row_w = 46 + 12 + word_w + 12 + chip_w
    x0 = (W - row_w) / 2
    a.defs.append('<radialGradient id="mh"><stop offset="0" stop-color="#FF7A45" stop-opacity=".55"/><stop offset="1" stop-color="#FF7A45" stop-opacity="0"/></radialGradient>')
    a.add(f'<g class="up" style="animation-delay:.05s"><circle class="halo" cx="{x0 + 23}" cy="78" r="44" fill="url(#mh)"/>',
          mark(x0, 55, 46, 'hm'),
          a.text(x0 + 58, 90, 'Forge', 'FR', 34, IVORY, ls=-.02),
          f'<rect x="{x0 + 58 + word_w + 12:.1f}" y="67" width="{chip_w:.1f}" height="22" rx="11" fill="#2A2217" stroke="#E6C07A" stroke-opacity=".35"/>',
          a.text(x0 + 58 + word_w + 12 + chip_w / 2, 82, 'BETA', 'G6', 11, '#F0D199', 'middle', .12), '</g>')

    # Headline.
    line1, _ = a.run(W / 2, 205, [('You describe it.', 'FR', IVORY)], 82, 'middle', -.035)
    a.add(f'<g class="up" style="animation-delay:.25s">{line1}</g>')
    parts = [('Forge ', 'FR', IVORY), ('builds', 'FI', 'url(#molten)'), (' it.', 'FR', IVORY)]
    line2, total = a.run(W / 2, 297, parts, 82, 'middle', -.035)
    bx = W / 2 - total / 2 + width('Forge ', 'FR', 82, -.035) + .035 * 82
    bw = width('builds', 'FI', 82, -.035)
    a.defs.append(f'<clipPath id="bclip">{a.text(bx, 297, "builds", "FI", 82, "#000", ls=-.035)}</clipPath>'
                  '<linearGradient id="sh" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/>'
                  '<stop offset=".5" stop-color="#fff" stop-opacity=".75"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>')
    a.add(f'<g class="up" style="animation-delay:.5s">{line2}'
          f'<g clip-path="url(#bclip)"><rect class="sheen" x="{bx:.0f}" y="220" width="120" height="100" fill="url(#sh)" transform="skewX(-18)"/></g></g>')

    # Subtitle.
    a.add('<g class="up" style="animation-delay:.8s">',
          a.text(W / 2, 352, 'The AI workspace for apps, slides and spreadsheets. Forge writes real files,', 'G4', 20, TEXT2, 'middle'),
          a.text(W / 2, 381, 'runs them in a sandbox and shows you the result while it works.', 'G4', 20, TEXT2, 'middle'), '</g>')

    # Chips.
    chips = [('Free cloud models', OK), ('Your own key · 40+ providers', GOLD), ('Local with Ollama', '#8FB7E8'), ('Windows app', '#F49E58')]
    pad, gap, size = 16, 12, 14.5
    ws = [width(t, 'G4', size) + pad * 2 + 14 for t, _ in chips]
    x = (W - sum(ws) - gap * (len(ws) - 1)) / 2
    for i, ((t, c), w) in enumerate(zip(chips, ws)):
        a.add(f'<g class="up" style="animation-delay:{1.05 + i * .12:.2f}s">'
              f'<rect x="{x:.1f}" y="417" width="{w:.1f}" height="36" rx="18" fill="#F6F0E5" fill-opacity=".04" stroke="#E6C07A" stroke-opacity=".22"/>'
              f'<circle cx="{x + pad + 4:.1f}" cy="435" r="4" fill="{c}"/>'
              + a.text(x + pad + 14, 440, t, 'G4', size, '#D5CCBD') + '</g>')
        x += w + gap
    a.save('hero.svg')


# ------------------------------------------------------------------ the product, building an app
def demo():
    W, H, T = 1280, 760, 17.0
    a = Art(W, H, 'Forge building a habit tracker: it plans the files, writes them, checks the code and opens a live preview.')
    a.defs.append(molten_defs())
    card_bg(a, W, H, glow=.38)
    embers(a, W, H, 16, seed=3)
    tl = Timeline(a, T, end=T - 1.2)
    a.css.append('@keyframes spin{to{transform:rotate(360deg)}}.spin{transform-box:fill-box;transform-origin:center;animation:spin .8s linear infinite}'
                 '@keyframes blink{0%,49%{opacity:1}50%,100%{opacity:0}}.blink{animation:blink 1s step-end infinite}'
                 '@keyframes beat{0%,100%{opacity:.35}50%{opacity:1}}.beat{animation:beat 1.2s ease-in-out infinite}')

    # Window.
    WX, WY, WW, WH = 34, 30, W - 68, H - 60
    a.add(f'<rect x="{WX}" y="{WY}" width="{WW}" height="{WH}" rx="18" fill="{PANEL2}" stroke="{LINE2}"/>',
          f'<path d="M{WX} {WY + 48}h{WW}" stroke="{LINE}"/>')
    for i, c in enumerate(['#FF7A6E', '#F0B44C', '#8FCB8F']):
        a.add(f'<circle cx="{WX + 24 + i * 20}" cy="{WY + 24}" r="6" fill="{c}" fill-opacity=".85"/>')
    a.add(mark(WX + 96, WY + 12, 24, 'dm'), a.text(WX + 128, WY + 29, 'Forge', 'G6', 14, IVORY))
    seg_x = WX + 196
    a.add(f'<rect x="{seg_x}" y="{WY + 11}" width="140" height="26" rx="13" fill="{RAISED}" stroke="{LINE2}"/>',
          f'<rect x="{seg_x + 71}" y="{WY + 13}" width="67" height="22" rx="11" fill="url(#gold)"/>',
          a.text(seg_x + 36, WY + 28, 'Agent', 'G4', 12.5, TEXT2, 'middle'),
          a.text(seg_x + 104, WY + 28, 'Code', 'G6', 12.5, '#1C1306', 'middle'))
    pill = 'Forge Cloud · 19 left'
    pw = width(pill, 'G4', 12.5) + 34
    a.add(f'<rect x="{WX + WW - pw - 18:.1f}" y="{WY + 11}" width="{pw:.1f}" height="26" rx="13" fill="#16231A" stroke="#8FCB8F" stroke-opacity=".3"/>',
          f'<circle cx="{WX + WW - pw - 18 + 14:.1f}" cy="{WY + 24}" r="4" fill="{OK}"/>',
          a.text(WX + WW - pw - 18 + 25, WY + 28.5, pill, 'G4', 12.5, '#BFE3BF'))

    # ---------------- chat (left)
    CX, CW = WX, 520
    a.add(f'<path d="M{CX + CW} {WY + 48}v{WH - 48}" stroke="{LINE}"/>')
    prompt = ['Build a habit tracker with streaks', 'and a weekly grid']
    pw = max(width(p, 'G4', 15) for p in prompt) + 36
    bx, by = CX + CW - 26 - pw, WY + 76
    bubble_h = 26 + 22 * len(prompt)
    a.add(f'<g class="{tl.appear(.2, .35)}">',
          f'<rect x="{bx:.1f}" y="{by}" width="{pw:.1f}" height="{bubble_h}" rx="16" fill="{RAISED}" stroke="{LINE2}"/>')
    t = .55
    for i, line in enumerate(prompt):
        ly = by + 30 + i * 22
        lw = width(line, 'G4', 15)
        a.add(a.text(bx + 18, ly, line, 'G4', 15, TEXT))
        dur = len(line) * .045
        a.add(typed(a, tl, bx + 17, ly - 16, lw + 3, 22, RAISED, t, t + dur, len(line), f'tp{i}'))
        t += dur + .1
    a.add('</g>')
    typed_at = t

    # Forge's answer: header, then a card with the steps.
    hy = by + bubble_h + 34
    a.add(f'<g class="{tl.appear(typed_at + .3)}">', mark(CX + 26, hy - 16, 24, 'am'),
          a.text(CX + 60, hy + 1, 'Forge', 'G6', 14.5, IVORY),
          a.text(CX + 60 + width('Forge', 'G6', 14.5) + 10, hy + 1, 'Forge Cloud', 'G4', 13, TEXT3), '</g>')
    sx, sy, sw = CX + 26, hy + 20, CW - 52
    steps = [('Planning the files', '2 files'), ('Writing index.html', '148 lines'), ('Writing app.js', '96 lines'),
             ('Checking the code', 'no problems'), ('Opening the live preview', 'localhost:3000')]
    rows_h = 44 + len(steps) * 38
    a.add(f'<g class="{tl.appear(typed_at + .55)}"><rect x="{sx}" y="{sy}" width="{sw}" height="{rows_h}" rx="14" fill="{PANEL}" stroke="{LINE}"/>')
    t0 = typed_at + .9
    times = [t0, t0 + .9, t0 + 2.6, t0 + 4.0, t0 + 4.7]
    done_at = times[-1] + .9
    a.add(f'<g class="{tl.appear(typed_at + .55, until=done_at)}"><circle class="beat" cx="{sx + 20}" cy="{sy + 22}" r="4" fill="{GOLD}"/>'
          + a.text(sx + 34, sy + 27, 'Working…', 'G6', 13, GOLD_HI) + '</g>')
    a.add(f'<g class="{tl.appear(done_at, .3)}">' + check(sx + 11, sy + 14, OK, 17)
          + a.text(sx + 34, sy + 27, 'Completed 5 steps', 'G6', 13, '#BFE3BF')
          + a.text(sx + sw - 16, sy + 27, '9s', 'G4', 12.5, TEXT3, 'end') + '</g>')
    a.add(f'<path d="M{sx + 14} {sy + 42}h{sw - 28}" stroke="{LINE}"/>')
    for i, ((label, meta), st) in enumerate(zip(steps, times)):
        ry = sy + 70 + i * 38
        end_run = st + .65
        a.add(f'<g class="{tl.appear(st, .3)}">')
        a.add(f'<g class="{tl.appear(st, .2, until=end_run)}"><circle cx="{sx + 22}" cy="{ry - 5}" r="7" fill="none" stroke="{GOLD}" stroke-opacity=".25" stroke-width="2"/>'
              f'<path class="spin" d="M{sx + 22} {ry - 12}a7 7 0 0 1 7 7" fill="none" stroke="{GOLD}" stroke-width="2" stroke-linecap="round"/></g>')
        a.add(f'<g class="{tl.appear(end_run, .25, scale=.4)}"><circle cx="{sx + 22}" cy="{ry - 5}" r="9" fill="#16231A"/>{check(sx + 14, ry - 13, OK, 16, 2)}</g>')
        a.add(a.text(sx + 42, ry, label, 'G4', 14, TEXT), a.text(sx + sw - 16, ry, meta, 'G4', 12.5, TEXT3, 'end'), '</g>')
    a.add('</g>')

    reply = ["Here's your habit tracker. Tap a day to tick it off;", 'streaks count back from today, and everything is', 'saved in the browser.']
    ry0 = sy + rows_h + 34
    a.add(f'<g class="{tl.appear(done_at + .35)}">' + ''.join(a.text(CX + 26, ry0 + i * 23, line, 'G4', 15, '#D5CCBD') for i, line in enumerate(reply)) + '</g>')

    # Composer.
    cy = WY + WH - 78
    a.add(f'<rect x="{CX + 22}" y="{cy}" width="{CW - 44}" height="56" rx="16" fill="{PANEL}" stroke="#E6C07A" stroke-opacity=".28"/>',
          a.text(CX + 42, cy + 33, 'Ask Forge to change something…', 'G4', 14.5, TEXT3),
          f'<circle cx="{CX + CW - 50}" cy="{cy + 28}" r="16" fill="url(#gold)"/>',
          f'<path d="M{CX + CW - 50} {cy + 35}v-14M{CX + CW - 56} {cy + 27}l6-6 6 6" fill="none" stroke="#1C1306" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>')

    # ---------------- right: editor, then preview
    PX, PW = CX + CW, WW - CW
    tab_y = WY + 48
    a.add(f'<path d="M{PX} {tab_y + 42}h{PW}" stroke="{LINE}"/>')
    tabs = ['Editor', 'Terminal', 'Preview']
    tx = PX + 22
    tab_pos = {}
    for name in tabs:
        tw = width(name, 'G6', 13)
        tab_pos[name] = (tx, tw)
        a.add(a.text(tx, tab_y + 27, name, 'G6', 13, TEXT3))
        tx += tw + 26
    edit_at, preview_at = times[1] + .1, times[4] + .5
    ex, ew = tab_pos['Editor']
    vx, vw = tab_pos['Preview']
    a.add(f'<g class="{tl.appear(edit_at, .3, dy=0, until=preview_at)}">' + a.text(ex, tab_y + 27, 'Editor', 'G6', 13, IVORY)
          + f'<rect x="{ex}" y="{tab_y + 40}" width="{ew:.1f}" height="2" rx="1" fill="url(#molten)"/></g>')
    a.add(f'<g class="{tl.appear(preview_at, .3, dy=0)}">' + a.text(vx, tab_y + 27, 'Preview', 'G6', 13, IVORY)
          + f'<rect x="{vx}" y="{tab_y + 40}" width="{vw:.1f}" height="2" rx="1" fill="url(#molten)"/></g>')

    body_y = tab_y + 42
    # Empty state before any file exists.
    mid = PX + PW / 2
    a.add(f'<g class="{tl.appear(0, .3, dy=0, until=edit_at - .3)}">'
          f'<rect x="{mid - 22}" y="{body_y + 220}" width="44" height="44" rx="12" fill="{RAISED}" stroke="{LINE2}"/>'
          f'<path d="M{mid - 4} {body_y + 236}l-6 6 6 6M{mid + 4} {body_y + 236}l6 6-6 6" fill="none" stroke="{TEXT2}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>'
          + a.text(mid, body_y + 292, 'No files yet', 'G6', 15, TEXT, 'middle')
          + a.text(mid, body_y + 315, 'Files show up here while Forge writes them.', 'G4', 13.5, TEXT3, 'middle') + '</g>')

    # Editor: file tabs and code.
    html_lines = ['<!doctype html>', '<html lang="en">', '<head>', '  <meta charset="utf-8">', '  <title>Habit tracker</title>',
                  '  <link rel="stylesheet" href="style.css">', '</head>', '<body>', '  <section class="habits">',
                  '    <h1>This week</h1>', '    <ul id="list"></ul>', '    <button id="add">+ Add a habit</button>',
                  '  </section>', '  <script src="app.js"></script>', '</body>']
    js_lines = ["const days = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];", 'const habits = load() ?? [',
                "  { name: 'Read 20 pages', done: [1, 1, 1, 1, 0, 0, 0] },", "  { name: 'Morning walk', done: [0, 0, 1, 1, 0, 0, 0] },",
                '];', '', 'function streak(habit) {', '  let n = 0;', '  for (const d of habit.done) n = d ? n + 1 : 0;',
                '  return n;', '}', '', 'function tick(habit, day) {', '  habit.done[day] = habit.done[day] ? 0 : 1;',
                '  save(habits);', '  render();', '}']
    js_at = times[2]
    a.add(f'<g class="{tl.appear(edit_at, .3, dy=0, until=preview_at)}">')
    ft_y = body_y + 14
    for name, start, stop in [('index.html', edit_at, js_at), ('app.js', js_at, preview_at)]:
        fx = PX + 22 if name == 'index.html' else PX + 22 + width('index.html', 'GM', 12.5) + 34
        fw = width(name, 'GM', 12.5) + 22
        a.add(f'<rect x="{fx}" y="{ft_y}" width="{fw:.1f}" height="26" rx="8" fill="none" stroke="{LINE2}"/>',
              a.text(fx + 11, ft_y + 17.5, name, 'GM', 12.5, TEXT3),
              f'<g class="{tl.appear(start, .2, dy=0, until=stop)}"><rect x="{fx}" y="{ft_y}" width="{fw:.1f}" height="26" rx="8" fill="{RAISED}" stroke="#E6C07A" stroke-opacity=".35"/>'
              + a.text(fx + 11, ft_y + 17.5, name, 'GM', 12.5, IVORY) + '</g>')
    code_y = ft_y + 58

    def code_line(n, line, y, kind):
        out = [a.text(PX + 34, y, str(n), 'GM', 12.5, '#4A443B', 'end')]
        x = PX + 48
        for tok, color in tokens(line, kind):
            if tok:
                out.append(a.text(x, y, tok, 'GM', 12.5, color))
                x += width(tok, 'GM', 12.5)
        return ''.join(out)

    for i, line in enumerate(html_lines):
        st = edit_at + .15 + i * .1
        a.add(f'<g class="{tl.appear(st, .15, dy=0, until=js_at)}">{code_line(i + 1, line, code_y + i * 21, "html")}</g>')
    for i, line in enumerate(js_lines):
        st = js_at + .15 + i * .07
        a.add(f'<g class="{tl.appear(st, .15, dy=0, until=preview_at)}">{code_line(i + 1, line, code_y + i * 21, "js")}</g>')
    a.add('</g>')

    # Preview: a browser bar and the habit tracker.
    a.add(f'<g class="{tl.appear(preview_at, .45, dy=10)}">')
    bar_y = body_y + 14
    a.add(f'<rect x="{PX + 22}" y="{bar_y}" width="{PW - 44}" height="30" rx="15" fill="{RAISED}" stroke="{LINE2}"/>',
          f'<circle cx="{PX + 42}" cy="{bar_y + 15}" r="4" fill="{OK}"/>',
          a.text(PX + 54, bar_y + 19.5, 'localhost:3000', 'GM', 12.5, TEXT2),
          f'<path d="M{PX + PW - 48} {bar_y + 10}a5.5 5.5 0 1 0 2 4.5" fill="none" stroke="{TEXT3}" stroke-width="1.6" stroke-linecap="round"/>')
    cx0, cy0, cw, ch = PX + 22, bar_y + 46, PW - 44, WY + WH - (bar_y + 46) - 22
    a.add(f'<rect x="{cx0}" y="{cy0}" width="{cw}" height="{ch}" rx="16" fill="#FBF7EF"/>')
    a.add(a.text(cx0 + 30, cy0 + 56, 'This week', 'FR', 34, '#1C1712', ls=-.02),
          a.text(cx0 + 30, cy0 + 82, '7 to 13 December  ·  3 habits', 'G4', 13.5, '#7A6F60'))
    days = 'MTWTFSS'
    gx, cell, gapc = cx0 + 250, 34, 8
    for d, ch_ in enumerate(days):
        a.add(a.text(gx + d * (cell + gapc) + cell / 2, cy0 + 122, ch_, 'G6', 12, '#9A8F80', 'middle'))
    habits = [('Read 20 pages', [1, 1, 1, 1, 0, 0, 0], '4 days'), ('Morning walk', [0, 0, 1, 1, 0, 0, 0], '2 days'),
              ('Ship one thing', [0, 1, 1, 1, 0, 0, 0], '3 days')]
    tick_t = preview_at + .6
    for r, (name, done, streak) in enumerate(habits):
        y = cy0 + 140 + r * 58
        a.add(f'<path d="M{cx0 + 24} {y + cell + 12}h{cw - 48}" stroke="#E9E0D0"/>' if r < len(habits) - 1 else '',
              a.text(cx0 + 30, y + 15, name, 'G6', 15, '#2A231B'))
        sw_ = width(streak, 'G6', 11.5) + 18
        a.add(f'<g class="{tl.appear(tick_t + 2.2 + r * .15, .3, scale=.6)}"><rect x="{cx0 + 30}" y="{y + 23}" width="{sw_:.1f}" height="19" rx="9.5" fill="#FCE9C4"/>'
              + a.text(cx0 + 39, y + 36.5, streak, 'G6', 11.5, '#9A5B12') + '</g>')
        for d, v in enumerate(done):
            x = gx + d * (cell + gapc)
            a.add(f'<rect x="{x}" y="{y}" width="{cell}" height="{cell}" rx="9" fill="#F1EADD" stroke="#E4DACA"/>')
            if v:
                a.add(f'<g class="{tl.appear(tick_t, .3, scale=.3)}" style="transform-box:fill-box;transform-origin:center">'
                      f'<rect x="{x}" y="{y}" width="{cell}" height="{cell}" rx="9" fill="url(#molten)"/>'
                      + check(x + 9, y + 9, '#1C1306', 16, 2.2) + '</g>')
                tick_t += .16
    by_ = cy0 + 140 + 3 * 58 + 6
    a.add(f'<rect x="{cx0 + 30}" y="{by_}" width="150" height="38" rx="12" fill="none" stroke="#CDBFA8" stroke-dasharray="4 4"/>',
          a.text(cx0 + 105, by_ + 24, '+ Add a habit', 'G6', 13.5, '#7A6F60', 'middle'))
    sy_ = by_ + 72
    track = cw - 60
    a.add(f'<path d="M{cx0 + 24} {sy_ - 30}h{cw - 48}" stroke="#E9E0D0"/>',
          a.text(cx0 + 30, sy_, 'This week', 'G6', 14, '#2A231B'),
          a.text(cx0 + cw - 30, sy_, '9 of 21 days ticked', 'G4', 13, '#7A6F60', 'end'),
          f'<rect x="{cx0 + 30}" y="{sy_ + 14}" width="{track}" height="10" rx="5" fill="#EFE6D6"/>')
    grow = tl._cls(f'0%,{tl.p(tick_t)}{{transform:scaleX(0)}}{tl.p(tick_t + .9)},{tl.p(tl.end)}{{transform:scaleX(1);opacity:1}}'
                   f'{tl.p(tl.end + .4)},100%{{transform:scaleX(1);opacity:0}}')
    a.add(f'<rect class="{grow}" style="transform-box:fill-box;transform-origin:left" x="{cx0 + 30}" y="{sy_ + 14}" width="{track * 9 / 21:.1f}" height="10" rx="5" fill="url(#molten)"/>')
    tiles = [('Best streak', '4 days'), ('Ticked today', '0 of 3'), ('Saved', 'in this browser')]
    tw_ = (track - 2 * 12) / 3
    for k, (label, value) in enumerate(tiles):
        tx_ = cx0 + 30 + k * (tw_ + 12)
        a.add(f'<rect x="{tx_:.1f}" y="{sy_ + 42}" width="{tw_:.1f}" height="54" rx="12" fill="#F4EDE1"/>',
              a.text(tx_ + 14, sy_ + 63, label, 'G4', 12, '#8A7F70'),
              a.text(tx_ + 14, sy_ + 84, value, 'G6', 15, '#2A231B'))
    a.add('</g>')
    card_end(a, W, H, rx=28)
    a.save('demo.svg')


def tokens(line, kind):
    """A tiny highlighter for the demo's code."""
    import re
    if kind == 'html':
        out = []
        for m in re.finditer(r'(<!?/?[\w-]+)|(\s[\w-]+=)|("[^"]*")|(/?>)|([^<"]+?(?=<|$|\s[\w-]+=|"))', line):
            tag, attr, string, close, text = m.groups()
            if tag:
                out.append((tag, GOLD))
            elif attr:
                out.append((attr, '#C9B89A'))
            elif string:
                out.append((string, '#9FD39F'))
            elif close:
                out.append((close, GOLD))
            else:
                out.append((m.group(0), TEXT))
        return out
    out = []
    for m in re.finditer(r"('[^']*')|\b(const|let|function|for|of|return)\b|\b(\d+)\b|([^'\d]+?(?='|\b(?:const|let|function|for|of|return)\b|\b\d|$))|(.)", line):
        string, kw, num, text, other = m.groups()
        if string:
            out.append((string, '#9FD39F'))
        elif kw:
            out.append((kw, '#F49E58'))
        elif num:
            out.append((num, '#8FB7E8'))
        else:
            out.append((m.group(0), TEXT))
    return out


# ------------------------------------------------------------------ how it works
def flow():
    W, H, T = 1280, 380, 8.0
    a = Art(W, H, 'How Forge works: say what you want, watch it work, keep what it made.')
    a.defs.append(molten_defs())
    card_bg(a, W, H, glow=.3)
    embers(a, W, H, 10, seed=11)
    tl = Timeline(a, T, end=T - .5)
    cards = [('I', 'Say what you want', ['Plain words are enough: an app, a pitch', 'deck, a budget sheet, or a change.']),
             ('II', 'Watch it work', ['Forge plans, writes each file and runs it.', 'Every step is listed as it happens.']),
             ('III', 'Keep what it made', ['Edit the code, ask for changes, download', 'a ZIP, or go back to any version.'])]
    cw, gap, cy, chh = 376, 30, 34, 262
    x0 = (W - 3 * cw - 2 * gap) / 2
    slot = T / 3
    for i, (num, title, desc) in enumerate(cards):
        x = x0 + i * (cw + gap)
        on, off = i * slot, (i + 1) * slot
        p = tl.p
        name = f'lit{i}'
        a.css.append(f'@keyframes {name}{{0%,{p(on)}{{opacity:0}}{p(on + .35)},{p(off - .2)}{{opacity:1}}{p(off + .3)},100%{{opacity:0}}}}'
                     f'.{name}{{animation:{name} {T}s infinite}}')
        a.add(f'<rect x="{x}" y="{cy}" width="{cw}" height="{chh}" rx="20" fill="{PANEL}" fill-opacity=".92" stroke="{LINE2}"/>',
              f'<rect class="{name}" x="{x}" y="{cy}" width="{cw}" height="{chh}" rx="20" fill="#E6C07A" fill-opacity=".035" stroke="url(#molten)" stroke-width="1.4"/>',
              a.text(x + 28, cy + 50, num, 'FI', 28, GOLD),
              a.text(x + 28, cy + 90, title, 'FS', 25, IVORY, ls=-.01))
        for j, line in enumerate(desc):
            assert width(line, 'G4', 14.5) < cw - 50, line
            a.add(a.text(x + 28, cy + 120 + j * 22, line, 'G4', 14.5, TEXT2))
        vy = cy + 172
        if i == 0:
            prompt = 'A rent splitter for three flatmates'
            pw = width(prompt, 'G4', 14)
            a.add(f'<rect x="{x + 24}" y="{vy}" width="{cw - 48}" height="54" rx="14" fill="{PANEL2}" stroke="#E6C07A" stroke-opacity=".3"/>',
                  arrow(x + 40, vy + 20, GOLD, 13),
                  a.text(x + 62, vy + 32, prompt, 'G4', 14, TEXT))
            a.add(typed(a, tl, x + 61, vy + 14, pw + 3, 26, PANEL2, .25, 1.9, len(prompt), 'tp'))
        elif i == 1:
            chip_x = x + 24
            for k, name_ in enumerate(['index.html', 'split.js', 'preview']):
                w_ = width(name_, 'GM', 12.5) + 40
                a.add(f'<g class="{tl.appear(on + .3 + k * .45, .3, scale=.7)}" style="transform-box:fill-box;transform-origin:center">'
                      f'<rect x="{chip_x:.1f}" y="{vy + 12}" width="{w_:.1f}" height="32" rx="16" fill="#16231A" stroke="#8FCB8F" stroke-opacity=".3"/>'
                      + check(chip_x + 9, vy + 20, OK, 15, 2) + a.text(chip_x + 29, vy + 32.5, name_, 'GM', 12.5, '#BFE3BF') + '</g>')
                chip_x += w_ + 10
        else:
            rows = [('v6', 'Add a streak counter', '4 min ago'), ('v7', 'Grid starts on Monday', 'now')]
            for k, (v, msg, when) in enumerate(rows):
                ry = vy + k * 30
                cls = tl.appear(on + .5, .35, dy=10) if k == 1 else ''
                a.add(f'<g class="{cls}"><rect x="{x + 24}" y="{ry}" width="34" height="22" rx="7" fill="{"url(#gold)" if k else RAISED}" stroke="{LINE2}"/>'
                      + a.text(x + 41, ry + 15.5, v, 'G6', 11.5, '#1C1306' if k else TEXT2, 'middle')
                      + a.text(x + 68, ry + 15.5, msg, 'G4', 13.5, TEXT if k else TEXT2)
                      + a.text(x + cw - 26, ry + 15.5, when, 'G4', 12, TEXT3, 'end') + '</g>')

    # The track under the cards, with a spark travelling along it.
    ty = cy + chh + 40
    centres = [x0 + cw / 2 + i * (cw + gap) for i in range(3)]
    a.add(f'<path d="M{centres[0]} {ty}H{centres[2]}" stroke="#E6C07A" stroke-opacity=".22" stroke-width="2" stroke-dasharray="2 6" stroke-linecap="round"/>')
    for c in centres:
        a.add(f'<circle cx="{c}" cy="{ty}" r="5" fill="{PANEL}" stroke="#E6C07A" stroke-opacity=".5"/>')
    step = centres[1] - centres[0]
    p = tl.p
    a.css.append('@keyframes travel{'
                 f'0%,{p(slot - .6)}{{transform:translateX(0)}}{p(slot)},{p(2 * slot - .6)}{{transform:translateX({step:.0f}px)}}'
                 f'{p(2 * slot)},{p(T - .5)}{{transform:translateX({2 * step:.0f}px);opacity:1}}{p(T - .05)}{{transform:translateX({2 * step:.0f}px);opacity:0}}'
                 f'100%{{transform:translateX(0);opacity:0}}}}'
                 f'.travel{{animation:travel {T}s cubic-bezier(.6,0,.3,1) infinite}}')
    a.defs.append('<radialGradient id="spk"><stop offset="0" stop-color="#FFE6B8"/><stop offset=".35" stop-color="#F49E58" stop-opacity=".7"/><stop offset="1" stop-color="#FF6B3D" stop-opacity="0"/></radialGradient>')
    a.add(f'<g class="travel"><circle cx="{centres[0]}" cy="{ty}" r="16" fill="url(#spk)"/><circle cx="{centres[0]}" cy="{ty}" r="4" fill="#FFF3DC"/></g>')
    card_end(a, W, H)
    a.save('flow.svg')


# ------------------------------------------------------------------ providers marquee
def providers():
    W, H = 1280, 128
    a = Art(W, H, 'Works with OpenAI, Anthropic, Gemini, Mistral, DeepSeek, Groq, OpenRouter, xAI, Azure OpenAI, Bedrock, Together, Sarvam, NVIDIA NIM, vLLM and Ollama.')
    a.defs.append(molten_defs())
    card_bg(a, W, H, glow=.22, pulse=False)
    a.add(a.text(W / 2, 38, 'WORKS WITH THE MODELS YOU ALREADY USE', 'G6', 12, TEXT3, 'middle', .16))
    names = ['OpenAI', 'Anthropic', 'Gemini', 'Mistral', 'DeepSeek', 'Groq', 'OpenRouter', 'xAI', 'Azure OpenAI',
             'Bedrock', 'Together', 'Sarvam', 'NVIDIA NIM', 'vLLM', 'Ollama']
    size, gap = 22, 58
    x, items = 0.0, []
    for n in names:
        items.append((x, n))
        x += width(n, 'G6', size) + gap
    row_w = x
    star = 'M0 -6C.6 -1 1 -.6 6 0C1 .6.6 1 0 6C-.6 1-1 .6-6 0C-1-.6-.6-1 0-6z'

    def row(offset):
        out = []
        for ix, n in items:
            out.append(a.text(offset + ix, 88, n, 'G6', size, '#CFC6B6'))
            out.append(f'<path transform="translate({offset + ix + width(n, "G6", size) + gap / 2:.1f} 81)" d="{star}" fill="#E6C07A" fill-opacity=".55"/>')
        return ''.join(out)

    a.css.append(f'@keyframes slide{{from{{transform:translateX(0)}}to{{transform:translateX(-{row_w:.1f}px)}}}}.slide{{animation:slide 42s linear infinite}}')
    a.defs.append('<linearGradient id="edge" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000"/><stop offset=".1" stop-color="#fff"/>'
                  '<stop offset=".9" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient>'
                  f'<mask id="edgemask"><rect width="{W}" height="{H}" fill="url(#edge)"/></mask>')
    a.add(f'<g mask="url(#edgemask)"><g class="slide">{row(40)}{row(40 + row_w)}{row(40 + 2 * row_w)}</g></g>')
    card_end(a, W, H, rx=20)
    a.save('providers.svg')


# ------------------------------------------------------------------ numbers
def stats():
    W, H = 1280, 190
    a = Art(W, H, '40+ model providers. 20 free Forge Cloud prompts a day. 3 places to run the AI. 10 saved versions of every project.')
    a.defs.append(molten_defs())
    card_bg(a, W, H, glow=.28)
    a.css.append('@keyframes up{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:none}}.up{animation:up .9s cubic-bezier(.2,.75,.2,1) both}'
                 '@keyframes glint{0%,70%{opacity:0}80%{opacity:.9}100%{opacity:0}}')
    items = [('40+', ['model providers, plus any', 'OpenAI-style server']), ('20', ['free Forge Cloud prompts,', 'every day']),
             ('3', ['places to run the AI: our', 'cloud, your key, your PC']), ('10', ['saved versions of', 'every project'])]
    col = W / 4
    for i, (num, label) in enumerate(items):
        cx = col * i + col / 2
        a.add(f'<g class="up" style="animation-delay:{.15 + i * .15:.2f}s">',
              a.text(cx, 92, num, 'FR', 64, 'url(#molten)', 'middle', -.03),
              *[a.text(cx, 128 + j * 21, line, 'G4', 15, TEXT2, 'middle') for j, line in enumerate(label)], '</g>')
        if i:
            a.add(f'<path d="M{col * i} 44v104" stroke="#E6C07A" stroke-opacity=".14"/>')
    card_end(a, W, H, rx=22)
    a.save('stats.svg')


# ------------------------------------------------------------------ section divider
def divider():
    W, H = 1280, 28
    a = Art(W, H, '')
    a.defs.append('<linearGradient id="ln" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#E6C07A" stop-opacity="0"/>'
                  '<stop offset=".5" stop-color="#E6C07A" stop-opacity=".55"/><stop offset="1" stop-color="#E6C07A" stop-opacity="0"/></linearGradient>'
                  '<radialGradient id="sp"><stop offset="0" stop-color="#FFE6B8"/><stop offset=".4" stop-color="#F49E58" stop-opacity=".6"/><stop offset="1" stop-color="#FF6B3D" stop-opacity="0"/></radialGradient>')
    a.css.append('@keyframes run{0%{transform:translateX(0);opacity:0}10%,90%{opacity:1}100%{transform:translateX(1080px);opacity:0}}'
                 '.run{animation:run 5.5s cubic-bezier(.45,0,.55,1) infinite}')
    a.add(f'<rect x="0" y="13.5" width="{W}" height="1" fill="url(#ln)"/>',
          '<g class="run"><ellipse cx="100" cy="14" rx="40" ry="6" fill="url(#sp)"/><circle cx="100" cy="14" r="2.2" fill="#FFF3DC"/></g>')
    a.save('divider.svg')


# ------------------------------------------------------------------ buttons
def button(name, label, primary, icon):
    size = 17
    tw = width(label, 'G6', size)
    W, H = int(tw + 2 * 30 + 30), 58
    a = Art(W, H, label)
    a.defs.append(molten_defs())
    if primary:
        a.defs.append(f'<clipPath id="pill"><rect x="2" y="2" width="{W - 4}" height="{H - 4}" rx="{(H - 4) / 2}"/></clipPath>'
                      '<linearGradient id="shine" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/>'
                      '<stop offset=".5" stop-color="#fff" stop-opacity=".6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>')
        a.css.append(f'@keyframes sweep{{0%,60%{{transform:translateX(-120px)}}100%{{transform:translateX({W + 40}px)}}}}.sweep{{animation:sweep 3.6s ease-in-out infinite}}')
        a.add(f'<rect x="2" y="2" width="{W - 4}" height="{H - 4}" rx="{(H - 4) / 2}" fill="url(#gold)" stroke="#F6DCA0"/>',
              f'<g clip-path="url(#pill)"><rect class="sweep" x="0" y="-10" width="70" height="{H + 20}" fill="url(#shine)" transform="skewX(-20)"/></g>',
              a.text(30, H / 2 + 6, label, 'G6', size, '#1C1306'), icon(30 + tw + 12, H / 2 - 7, '#1C1306'))
    else:
        a.css.append('@keyframes edge{0%,100%{stroke-opacity:.3}50%{stroke-opacity:.8}}.edge{animation:edge 3s ease-in-out infinite}')
        a.add(f'<rect x="2" y="2" width="{W - 4}" height="{H - 4}" rx="{(H - 4) / 2}" fill="#13110E"/>',
              f'<rect class="edge" x="2" y="2" width="{W - 4}" height="{H - 4}" rx="{(H - 4) / 2}" fill="none" stroke="#E6C07A" stroke-width="1.4"/>',
              a.text(30, H / 2 + 6, label, 'G6', size, IVORY), icon(30 + tw + 12, H / 2 - 7, GOLD))
    a.save(name)


def down_icon(x, y, color):
    return (f'<path transform="translate({x} {y})" d="M7 1v10M2.5 6.5L7 11l4.5-4.5M1 14h12" fill="none" stroke="{color}" '
            'stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>')


def book_icon(x, y, color):
    return (f'<path transform="translate({x} {y})" d="M1 2.5C3 1.5 5.2 1.6 7 3c1.8-1.4 4-1.5 6-.5v10c-2-1-4.2-.9-6 .5-1.8-1.4-4-1.5-6-.5z M7 3v10" '
            f'fill="none" stroke="{color}" stroke-width="1.6" stroke-linejoin="round"/>')


if __name__ == '__main__':
    hero()
    demo()
    flow()
    providers()
    stats()
    divider()
    button('btn-try.svg', 'Try it in your browser', True, lambda x, y, c: arrow(x, y, c, 14))
    button('btn-download.svg', 'Download for Windows', False, down_icon)
    button('btn-deploy.svg', 'Deploy your own', False, book_icon)
