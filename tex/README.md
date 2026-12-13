# forge-tex

Paper mode's PDF maker. It turns a Forge paper's LaTeX (the same `paper.tex` and `refs.bib` as the LaTeX ZIP
and Open in Overleaf) into a PDF in the venue's own format, with [Tectonic](https://tectonic-typesetting.github.io).
forge-api passes the files on (`POST /api/papers/pdf`); the app shows the PDF in the paper's PDF tab.

- `server.py`: the service. Only the Python standard library. `GET /health`, `POST /compile` (needs `TEX_TOKEN`).
- `build.sh`: Render's build. Downloads Tectonic 0.17.0, checks its SHA-256, and compiles `warmup/` so the
  LaTeX packages are cached before the first PDF.
- `warmup/`: a short paper in each venue's format. After changing `frontend/src/engine/venues.js` or
  `paper.js`, run `node tex/make_warmup.mjs` from the repository root.

Safety: Tectonic runs with `--untrusted` (no shell escape), in an empty folder with a bare environment, one
compile at a time, at most 150 seconds. Requests that read files outside their folder are refused, and this
service keeps only a hash of `TEX_TOKEN`. Nothing secret is stored on it.

Venues whose official style files Forge can't include (NeurIPS, ICML, ICLR, ACL, Springer Nature) compile with
a plain layout or a stand-in class, and the app says the preview is close, not exact.

Locally (Windows): download Tectonic's `x86_64-pc-windows-msvc` release, then

```
set TEX_TOKEN=any-local-value
set TEX_ENGINE=C:\path\to\tectonic.exe
python tex\server.py
```

and run the API with `TEX_URL=http://127.0.0.1:8100` and the same `TEX_TOKEN`.
