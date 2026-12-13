"""Paper mode's references. Every reference in a Forge paper comes from a scholarly index, never from the
model: the app sends the outline's search queries here and the writer may cite only what comes back.

Semantic Scholar first (free; SEMANTIC_SCHOLAR_API_KEY raises its rate limit), OpenAlex when it is busy or
down. Results are cached for a day, and Semantic Scholar calls are spaced out, as its public API asks.
The idea of verifying every citation in a scholarly index comes from PaperOrchestra (Song et al., 2026,
arXiv:2604.05018) and its open skill pack (github.com/Ar9av/PaperOrchestra, MIT).
"""
import asyncio
import hashlib
import re
import time

import httpx
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from ..config import get_settings
from ..deps import get_current_user
from ..models import User
from ..ratelimit import SlidingWindow

router = APIRouter(prefix="/api/papers", tags=["papers"])
per_user = SlidingWindow(limit=40, window_seconds=60)
pdf_per_user = SlidingWindow(limit=20, window_seconds=3600)   # the limit is set from TEX_PER_HOUR

S2_URL = "https://api.semanticscholar.org/graph/v1/paper/search"
S2_FIELDS = "title,authors,year,venue,externalIds,abstract,url,citationCount,openAccessPdf"
OPENALEX_URL = "https://api.openalex.org/works"
CACHE_TTL = 24 * 3600
_cache: dict[str, tuple[float, str, list[dict]]] = {}
_s2_lock = asyncio.Lock()
_s2_last = 0.0


class PaperSearchIn(BaseModel):
    query: str = Field(min_length=2, max_length=300)
    limit: int = Field(default=8, ge=1, le=20)
    year_max: int | None = Field(default=None, ge=1900, le=2100)   # leave out papers newer than this
    test: bool = False   # the Forge test model: made-up papers, only where the test model is on


class Paper(BaseModel):
    id: str
    title: str
    authors: list[str]
    year: int
    venue: str = ""
    doi: str = ""
    url: str = ""
    abstract: str = ""
    citations: int = 0
    pdf: str = ""   # a free, legal open-access copy (the publisher's, a repository's or arXiv), when one is known


class PaperSearchOut(BaseModel):
    source: str
    papers: list[Paper]


class KeyPaper(BaseModel):
    title: str = Field(min_length=3, max_length=300)
    year: int | None = Field(default=None, ge=1900, le=2100)


class PaperVerifyIn(BaseModel):
    """Papers the outline agent expects the paper to cite, by title: each is looked up and kept only on a close match."""
    items: list[KeyPaper] = Field(min_length=1, max_length=10)
    year_max: int | None = Field(default=None, ge=1900, le=2100)
    test: bool = False


class PaperVerifyOut(BaseModel):
    source: str
    papers: list[Paper]
    missed: list[str]


def _text(v, n: int) -> str:
    return " ".join(str(v or "").split())[:n]


def _paper(**kw) -> dict | None:
    """A cleaned record, or None when it can't be cited (no title, authors or year)."""
    title = _text(kw.get("title"), 400).rstrip(".")
    authors = [_text(a, 120) for a in kw.get("authors") or [] if _text(a, 120)][:12]
    year = kw.get("year")
    if not title or not authors or not isinstance(year, int):
        return None
    doi = _text(kw.get("doi"), 200).removeprefix("https://doi.org/")
    url = _text(kw.get("url"), 1000)
    if not url.startswith(("https://", "http://")):
        url = f"https://doi.org/{doi}" if doi else ""
    pdf = _text(kw.get("pdf"), 1000)
    arxiv = re.match(r"10\.48550/arxiv\.(.+)$", doi, re.I)
    if not pdf.startswith(("https://", "http://")):
        pdf = f"https://arxiv.org/pdf/{arxiv.group(1)}" if arxiv else ""   # every arXiv paper is free to read
    return {"id": _text(kw.get("id"), 120), "title": title, "authors": authors, "year": year,
            "venue": _text(kw.get("venue"), 200), "doi": doi, "url": url,
            "abstract": _text(kw.get("abstract"), 700), "citations": int(kw.get("citations") or 0), "pdf": pdf}


def _from_s2(item: dict) -> dict | None:
    ext = item.get("externalIds") or {}
    return _paper(id="s2:" + str(item.get("paperId") or ""), title=item.get("title"),
                  authors=[a.get("name") for a in item.get("authors") or []], year=item.get("year"),
                  venue=item.get("venue"), doi=ext.get("DOI") or (f"10.48550/arXiv.{ext['ArXiv']}" if ext.get("ArXiv") else None),
                  url=item.get("url"), abstract=item.get("abstract"), citations=item.get("citationCount"),
                  pdf=(item.get("openAccessPdf") or {}).get("url"))


def _abstract(inverted: dict | None) -> str:
    """OpenAlex stores abstracts as word -> positions."""
    if not inverted:
        return ""
    words = sorted((p, w) for w, ps in inverted.items() for p in ps)
    return " ".join(w for _, w in words)


def _from_openalex(item: dict) -> dict | None:
    if item.get("is_retracted"):   # a retracted paper is never cited
        return None
    loc = item.get("primary_location") or {}
    best = item.get("best_oa_location") or {}
    pdf = best.get("pdf_url") or (loc.get("pdf_url") if loc.get("is_oa") else None)
    return _paper(id="oa:" + str(item.get("id") or "").rsplit("/", 1)[-1], title=item.get("display_name") or item.get("title"),
                  authors=[(a.get("author") or {}).get("display_name") for a in item.get("authorships") or []],
                  year=item.get("publication_year"), venue=(loc.get("source") or {}).get("display_name"),
                  doi=item.get("doi"), url=loc.get("landing_page_url") or item.get("doi"),
                  abstract=_abstract(item.get("abstract_inverted_index")), citations=item.get("cited_by_count"), pdf=pdf)


async def search_s2(query: str, limit: int, year_max: int | None = None) -> list[dict]:
    global _s2_last
    s = get_settings()
    headers = {"x-api-key": s.semantic_scholar_api_key} if s.semantic_scholar_api_key.strip() else {}
    async with _s2_lock:   # about one call a second, as the public API asks
        wait = 1.05 - (time.monotonic() - _s2_last)
        if wait > 0:
            await asyncio.sleep(wait)
        _s2_last = time.monotonic()
        async with httpx.AsyncClient(timeout=s.search_timeout_s) as client:
            params = {"query": query, "limit": limit, "fields": S2_FIELDS}
            if year_max:
                params["year"] = f"-{year_max}"
            r = await client.get(S2_URL, params=params, headers=headers)
    r.raise_for_status()
    return [p for p in (_from_s2(x) for x in r.json().get("data") or []) if p]


async def search_openalex(query: str, limit: int, year_max: int | None = None) -> list[dict]:
    s = get_settings()
    params = {"search": query, "per-page": limit,
              "select": "id,display_name,authorships,publication_year,primary_location,best_oa_location,doi,cited_by_count,abstract_inverted_index,is_retracted"}
    if year_max:
        params["filter"] = f"publication_year:<{year_max + 1}"
    if s.openalex_mailto.strip():
        params["mailto"] = s.openalex_mailto.strip()
    async with httpx.AsyncClient(timeout=s.search_timeout_s) as client:
        r = await client.get(OPENALEX_URL, params=params)
    r.raise_for_status()
    return [p for p in (_from_openalex(x) for x in r.json().get("results") or []) if p]


def sample_papers(query: str, limit: int, year_max: int | None = None) -> list[dict]:
    """Made-up papers for the Forge test model, so Paper mode can be tried without the internet."""
    words = [w for w in re.findall(r"[A-Za-z]{4,}", query) if w.lower() not in ("survey", "methods", "evaluation")][:3] or ["Topic"]
    topic = " ".join(words).title()
    names = [("Ana", "Ruiz"), ("Kenji", "Sato"), ("Priya", "Nair"), ("Lars", "Berg"), ("Maya", "Cohen"), ("Tom", "Okafor")]
    out = []
    for i in range(min(limit, 5)):
        first, last = names[(len(query) + i) % len(names)]
        h = hashlib.sha1(f"{query}|{i}".encode()).hexdigest()[:8]
        out.append(_paper(id=f"test:{h}", title=f"{['A survey of', 'Rethinking', 'Scaling', 'Measuring', 'Lessons from'][i]} {topic}",
                          authors=[f"{first} {last}", "Sam Lee"], year=2019 + i if not year_max or 2019 + i <= year_max else year_max - i, venue="Test Proceedings",
                          abstract=f"A made-up paper about {topic.lower()} from Forge's test mode.", citations=40 - i * 7))
    return out


async def find_papers(query: str, limit: int, test: bool, year_max: int | None = None) -> tuple[str, list[dict]]:
    if test:
        return "test", sample_papers(query, limit, year_max)
    key = f"{query.lower()}|{limit}|{year_max or ''}"
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < CACHE_TTL:
        return hit[1], hit[2]
    try:
        source, papers = "semanticscholar", await search_s2(query, limit, year_max)
    except (httpx.HTTPError, ValueError):
        papers = []
    if not papers:   # Semantic Scholar busy, down or found nothing: ask OpenAlex
        source, papers = "openalex", await search_openalex(query, limit, year_max)
    if len(_cache) > 500:
        _cache.clear()
    _cache[key] = (time.time(), source, papers)
    return source, papers


def title_ratio(a: str, b: str) -> float:
    """Levenshtein ratio (0-100) of two titles, as python-Levenshtein computes it: 2 * LCS / total length."""
    a, b = " ".join(a.lower().split()).rstrip("."), " ".join(b.lower().split()).rstrip(".")
    if not a or not b:
        return 0.0
    prev = [0] * (len(b) + 1)
    for ca in a:
        cur = [0]
        for j, cb in enumerate(b):
            cur.append(prev[j] + 1 if ca == cb else max(prev[j + 1], cur[j]))
        prev = cur
    return 200.0 * prev[-1] / (len(a) + len(b))


def best_match(title: str, year: int | None, candidates: list[dict]) -> dict | None:
    """PaperOrchestra's verification rule: a title ratio above 70, with a bonus for the same year; a short
    title (under 4 words) also matches a longer title that contains it."""
    best, best_score = None, 0.0
    for c in candidates:
        score = title_ratio(title, c["title"]) + (5 if year and c["year"] == year else 0)
        if len(title.split()) < 4 and title.lower().strip() in c["title"].lower():
            score = max(score, 71)
        if score > best_score:
            best, best_score = c, score
    return best if best_score > 70 else None


@router.post("/verify", response_model=PaperVerifyOut)
async def verify(body: PaperVerifyIn, user: User = Depends(get_current_user)):
    s = get_settings()
    if not s.papers_enabled:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Reference search is turned off on this server.")
    if body.test and not s.mock_ai:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Test papers are only for the Forge test model.")
    key = str(user.id)
    if per_user.blocked(key):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many reference searches. Try again in a minute.")
    per_user.hit(key)
    found, missed, source = [], [], "test" if body.test else ""
    for item in body.items:
        title = " ".join(item.title.split())
        try:
            src, cands = await find_papers(title, 5, body.test, body.year_max)
        except (httpx.HTTPError, ValueError):
            missed.append(title)
            continue
        source = source or src
        if body.test:
            cands = [dict(c, title=title, year=item.year or c["year"]) for c in cands[:1]]   # test mode: the title as given
        hit = best_match(title, item.year, cands)
        if hit and (not body.year_max or hit["year"] <= body.year_max) and not any(h["id"] == hit["id"] for h in found):
            found.append(hit)
        else:
            missed.append(title)
    return PaperVerifyOut(source=source or "semanticscholar", papers=found, missed=missed)


@router.post("/search", response_model=PaperSearchOut)
async def search(body: PaperSearchIn, user: User = Depends(get_current_user)):
    s = get_settings()
    if not s.papers_enabled:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Reference search is turned off on this server.")
    if body.test and not s.mock_ai:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Test papers are only for the Forge test model.")
    key = str(user.id)
    if per_user.blocked(key):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many reference searches. Try again in a minute.")
    per_user.hit(key)
    try:
        source, papers = await find_papers(" ".join(body.query.split()), body.limit, body.test, body.year_max)
    except (httpx.HTTPError, ValueError):
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Semantic Scholar and OpenAlex didn't answer. Try again later.")
    if body.year_max:
        papers = [p for p in papers if p["year"] <= body.year_max]
    return PaperSearchOut(source=source, papers=papers)


# ---------------------------------------------------------------- the paper as a venue-format PDF
# forge-tex (tex/server.py, its own Render service) compiles the LaTeX project the app makes for "LaTeX ZIP"
# and "Open in Overleaf", with Tectonic, so the person sees the real IEEE / ACM / LNCS layout without leaving
# Forge. This API only checks the person and passes the files on: a compile never uses this server's memory.
TEX_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.(tex|bib|sty|cls|bst)$")
TEX_MAX_CHARS = 1_500_000


class PaperPdfIn(BaseModel):
    files: dict[str, str] = Field(min_length=1, max_length=12)   # file name -> text (paper.tex, refs.bib)
    main: str = "paper.tex"


class PaperPdfProblem(BaseModel):
    level: str              # "error" or "warning"
    message: str
    line: int | None = None


class PaperPdfOut(BaseModel):
    ok: bool
    pdf: str = ""           # the PDF, base64
    pages: int = 0
    seconds: float = 0
    message: str = ""       # why it failed
    problems: list[PaperPdfProblem] = []


# forge-tex on a free host sleeps when nobody uses it, and its first PDF then waits a minute while it starts.
# The app calls this when a paper starts being written, so the PDF maker is awake by the time the paper is done.
_woken = {"at": 0.0}
_wake_tasks: set = set()


async def _wake_tex(url: str) -> None:
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(90, connect=60)) as client:
            await client.get(url.rstrip("/") + "/health")
    except httpx.HTTPError:
        pass   # only a wake-up call: the PDF request reports real problems


@router.post("/pdf/wake")
async def paper_pdf_wake(user: User = Depends(get_current_user)):
    """Wake the PDF maker. Answers at once; the call to forge-tex runs in the background, at most every 5 minutes."""
    s = get_settings()
    if not s.tex_url:
        return {"tex": False, "woken": False}
    now = time.monotonic()
    if now - _woken["at"] < 300:
        return {"tex": True, "woken": False}
    _woken["at"] = now
    task = asyncio.create_task(_wake_tex(s.tex_url))
    _wake_tasks.add(task)
    task.add_done_callback(_wake_tasks.discard)
    return {"tex": True, "woken": True}


@router.post("/pdf", response_model=PaperPdfOut)
async def paper_pdf(body: PaperPdfIn, user: User = Depends(get_current_user)):
    s = get_settings()
    if not s.tex_url:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE,
                            "This server can't make the PDF yet (its admin hasn't set up forge-tex). Use Open in Overleaf.")
    if body.main not in body.files or any(not TEX_NAME.match(n) for n in body.files):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Send the LaTeX project's .tex and .bib files.")
    if sum(len(t) for t in body.files.values()) > TEX_MAX_CHARS:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, "The paper is too long to make a PDF from.")
    key = str(user.id)
    pdf_per_user.limit = max(1, s.tex_per_hour)
    if pdf_per_user.blocked(key):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS,
                            f"You made {s.tex_per_hour} PDFs in the last hour. Try again later, or use Open in Overleaf.")
    pdf_per_user.hit(key)
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(s.tex_timeout_s, connect=30)) as client:
            r = await client.post(s.tex_url.rstrip("/") + "/compile", json={"files": body.files, "main": body.main},
                                  headers={"Authorization": f"Bearer {s.tex_token}"})
    except httpx.TimeoutException:
        raise HTTPException(status.HTTP_504_GATEWAY_TIMEOUT,
                            "Making the PDF took too long. Press it again: the PDF maker may have been asleep.")
    except httpx.HTTPError:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "The PDF maker didn't answer. Try again in a minute.")
    if r.status_code == 503:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "The PDF maker is busy with other papers. Try again in a minute.")
    if r.status_code in (401, 403):
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "The PDF maker refused this server (TEX_TOKEN doesn't match).")
    try:
        data = r.json()
    except ValueError:
        data = None
    if not isinstance(data, dict) or "ok" not in data:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "The PDF maker sent back something unexpected. Try again later.")
    return PaperPdfOut(**{k: data[k] for k in PaperPdfOut.model_fields if k in data})
