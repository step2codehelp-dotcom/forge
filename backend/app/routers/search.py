"""Web search for the Sources tab. Uses SearXNG (self-hosted, free) or Tavily, Exa or Serper with a key.
When none is set up, /api/search answers 503 and the app hides the Sources tab."""
import httpx
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from ..config import get_settings
from ..deps import get_current_user
from ..models import User
from ..ratelimit import SlidingWindow

router = APIRouter(prefix="/api/search", tags=["search"])
settings = get_settings()
per_user = SlidingWindow(limit=20, window_seconds=60)


class SearchIn(BaseModel):
    query: str = Field(min_length=2, max_length=400)
    max_results: int = Field(default=6, ge=1, le=10)


class SearchResult(BaseModel):
    title: str
    url: str
    snippet: str = ""


class SearchOut(BaseModel):
    provider: str
    results: list[SearchResult]


def provider_name() -> str | None:
    if settings.searxng_url.strip():
        return "searxng"
    if settings.tavily_api_key.strip():
        return "tavily"
    if settings.exa_api_key.strip():
        return "exa"
    if settings.serper_api_key.strip():
        return "serper"
    return None


def _clean(items: list[dict], n: int) -> list[SearchResult]:
    out, seen = [], set()
    for it in items:
        url = str(it.get("url") or "").strip()
        if not url.startswith(("http://", "https://")) or url in seen:
            continue
        seen.add(url)
        out.append(SearchResult(title=str(it.get("title") or url)[:300], url=url[:2000],
                                snippet=" ".join(str(it.get("snippet") or "").split())[:500]))
        if len(out) >= n:
            break
    return out


async def run_search(query: str, n: int) -> tuple[str, list[SearchResult]]:
    name = provider_name()
    if name is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Web search is not set up on this server.")
    async with httpx.AsyncClient(timeout=settings.search_timeout_s) as client:
        if name == "searxng":
            r = await client.get(settings.searxng_url.rstrip("/") + "/search",
                                 params={"q": query, "format": "json", "safesearch": 1})
            r.raise_for_status()
            items = [{"title": x.get("title"), "url": x.get("url"), "snippet": x.get("content")}
                     for x in r.json().get("results", [])]
        elif name == "tavily":
            r = await client.post("https://api.tavily.com/search",
                                  headers={"Authorization": f"Bearer {settings.tavily_api_key}"},
                                  json={"query": query, "max_results": n})
            r.raise_for_status()
            items = [{"title": x.get("title"), "url": x.get("url"), "snippet": x.get("content")}
                     for x in r.json().get("results", [])]
        elif name == "exa":
            r = await client.post("https://api.exa.ai/search", headers={"x-api-key": settings.exa_api_key},
                                  json={"query": query, "numResults": n, "contents": {"text": {"maxCharacters": 400}}})
            r.raise_for_status()
            items = [{"title": x.get("title"), "url": x.get("url"), "snippet": x.get("text")}
                     for x in r.json().get("results", [])]
        else:
            r = await client.post("https://google.serper.dev/search", headers={"X-API-KEY": settings.serper_api_key},
                                  json={"q": query, "num": n})
            r.raise_for_status()
            items = [{"title": x.get("title"), "url": x.get("link"), "snippet": x.get("snippet")}
                     for x in r.json().get("organic", [])]
    return name, _clean(items, n)


@router.post("", response_model=SearchOut)
async def search(body: SearchIn, user: User = Depends(get_current_user)):
    key = str(user.id)
    if per_user.blocked(key):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many searches. Try again in a minute.")
    per_user.hit(key)
    try:
        name, results = await run_search(body.query.strip(), body.max_results)
    except HTTPException:
        raise
    except (httpx.HTTPError, ValueError):
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "The search provider didn't answer. Try again later.")
    return SearchOut(provider=name, results=results)
