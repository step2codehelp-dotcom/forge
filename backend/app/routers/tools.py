"""Real-world data for Agent mode's live apps (A2UI): places from OpenStreetMap, films now showing from TMDB,
and the web search of the Sources tab. The agent may only show what these return; it never makes up a place,
a film or a price. Booking and paying always happen on the provider's own page: Forge only links to it.

OpenStreetMap needs no key (data © OpenStreetMap contributors, ODbL). Its public servers ask for light use, an
identifying User-Agent and at most one Nominatim request a second, so results are cached and Nominatim is paced.
Overpass servers are often busy: each one in OVERPASS_URL is tried in turn, then Nominatim's own search for the kind
of place. A busy deployment should point NOMINATIM_URL and OVERPASS_URL at its own copies or a paid provider."""
import asyncio
import math
import time
from urllib.parse import quote_plus

import httpx
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from ..config import get_settings
from ..deps import get_current_user
from ..models import User
from ..ratelimit import SlidingWindow
from . import search as web

router = APIRouter(prefix="/api/tools", tags=["tools"])
settings = get_settings()
per_user = SlidingWindow(limit=30, window_seconds=60)

OSM_ATTRIBUTION = "Data © OpenStreetMap contributors (ODbL)"
TMDB_ATTRIBUTION = "Film data from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB."

# What the agent may ask for, and the OpenStreetMap tags that mean it.
KINDS = {
    "restaurant": '["amenity"="restaurant"]',
    "cafe": '["amenity"="cafe"]',
    "fast_food": '["amenity"="fast_food"]',
    "food": '["amenity"~"^(restaurant|fast_food|cafe|food_court)$"]',
    "bar": '["amenity"~"^(bar|pub)$"]',
    "cinema": '["amenity"="cinema"]',
    "theatre": '["amenity"="theatre"]',
    "bus_station": '["amenity"="bus_station"]',
    "train_station": '["railway"="station"]',
    "hotel": '["tourism"~"^(hotel|guest_house|hostel)$"]',
    "pharmacy": '["amenity"="pharmacy"]',
    "hospital": '["amenity"~"^(hospital|clinic|doctors)$"]',
}


class PlacesIn(BaseModel):
    kind: str = Field(min_length=2, max_length=32)
    near: str = Field(min_length=2, max_length=160)
    cuisine: str = Field(default="", max_length=40)
    radius_m: int = Field(default=2500, ge=300, le=8000)
    limit: int = Field(default=8, ge=1, le=15)


class MoviesIn(BaseModel):
    region: str = Field(default="IN", min_length=2, max_length=2)
    limit: int = Field(default=10, ge=1, le=20)


class SearchIn(BaseModel):
    query: str = Field(min_length=2, max_length=400)
    limit: int = Field(default=6, ge=1, le=10)


def available() -> dict:
    return {"places": bool(settings.osm_tools and settings.nominatim_url),
            "movies": bool(settings.tmdb_api_key.strip()), "web_search": web.provider_name() is not None}


@router.get("")
async def list_tools(user: User = Depends(get_current_user)):
    return available()


def _limit(user: User) -> None:
    key = str(user.id)
    if per_user.blocked(key):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many lookups. Try again in a minute.")
    per_user.hit(key)


# ---------------------------------------------------------------- small cache and pacing
_cache: dict[str, tuple[float, object]] = {}
CACHE_S = 900


def _cached(key: str):
    hit = _cache.get(key)
    return hit[1] if hit and time.time() - hit[0] < CACHE_S else None


def _keep(key: str, value) -> None:
    if len(_cache) > 2000:
        for k in sorted(_cache, key=lambda k: _cache[k][0])[:500]:
            del _cache[k]
    _cache[key] = (time.time(), value)


_geo_lock = asyncio.Lock()
_geo_last = 0.0


def _headers() -> dict:
    return {"User-Agent": settings.tools_user_agent, "Accept-Language": "en"}


async def _nominatim(client: httpx.AsyncClient, params: dict) -> list[dict]:
    global _geo_last
    async with _geo_lock:   # at most one request a second to the public server
        wait = 1.05 - (time.monotonic() - _geo_last)
        if wait > 0:
            await asyncio.sleep(wait)
        _geo_last = time.monotonic()
        r = await client.get(settings.nominatim_url.rstrip("/") + "/search", params={"format": "jsonv2", **params}, headers=_headers())
    r.raise_for_status()
    rows = r.json()
    return rows if isinstance(rows, list) else []


async def geocode(client: httpx.AsyncClient, place: str) -> dict | None:
    """Where a place is: {lat, lon, name}, or None when nothing matches."""
    key = "geo:" + place.lower().strip()
    hit = _cached(key)
    if hit is not None:
        return hit or None
    rows = await _nominatim(client, {"q": place, "limit": 1})
    out = {"lat": float(rows[0]["lat"]), "lon": float(rows[0]["lon"]), "name": str(rows[0].get("display_name") or place)[:200]} if rows else {}
    _keep(key, out)
    return out or None


def _distance_m(a_lat: float, a_lon: float, b_lat: float, b_lon: float) -> int:
    r = 6371000
    p1, p2 = math.radians(a_lat), math.radians(b_lat)
    dp, dl = p2 - p1, math.radians(b_lon - a_lon)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return int(2 * r * math.asin(math.sqrt(h)))


def _place(el: dict, center: dict) -> dict | None:
    tags = el.get("tags") or {}
    name = (tags.get("name:en") or tags.get("name") or "").strip()
    lat = el.get("lat") or (el.get("center") or {}).get("lat")
    lon = el.get("lon") or (el.get("center") or {}).get("lon")
    if not name or lat is None or lon is None:
        return None
    street = " ".join(x for x in (tags.get("addr:housenumber"), tags.get("addr:street")) if x)
    address = ", ".join(x for x in (street, tags.get("addr:suburb") or tags.get("addr:neighbourhood"), tags.get("addr:city")) if x)
    website = tags.get("website") or tags.get("contact:website") or ""
    if website and not website.startswith(("http://", "https://")):
        website = "https://" + website
    kind = el.get("type", "node")
    query = f"{name} {lat},{lon}"
    return {
        "id": f"{kind}{el.get('id')}",
        "name": name[:120],
        "cuisine": (tags.get("cuisine") or "").replace("_", " ").replace(";", ", ")[:80],
        "address": address[:200],
        "phone": (tags.get("phone") or tags.get("contact:phone") or "")[:40],
        "website": website[:300] if website.startswith(("http://", "https://")) else "",
        "opening_hours": (tags.get("opening_hours") or "")[:120],
        "delivery": tags.get("delivery") == "yes",
        "takeaway": tags.get("takeaway") == "yes",
        "lat": round(float(lat), 6), "lon": round(float(lon), 6),
        "distance_m": _distance_m(center["lat"], center["lon"], float(lat), float(lon)),
        "maps_url": "https://www.google.com/maps/search/?api=1&query=" + quote_plus(query),
        "osm_url": f"https://www.openstreetmap.org/{kind}/{el.get('id')}",
    }


# Nominatim's words for each kind of place, for when no Overpass server answers.
PHRASES = {"restaurant": "restaurant", "cafe": "cafe", "fast_food": "fast food", "food": "restaurant", "bar": "bar", "cinema": "cinema",
           "theatre": "theatre", "bus_station": "bus station", "train_station": "railway station", "hotel": "hotel",
           "pharmacy": "pharmacy", "hospital": "hospital"}


def overpass_urls() -> list[str]:
    return [u.strip() for u in settings.overpass_url.split(",") if u.strip().startswith(("http://", "https://"))]


async def _overpass(client: httpx.AsyncClient, query: str) -> list[dict] | None:
    """The elements from the first Overpass server that answers with data; None when none does."""
    for url in overpass_urls():
        try:
            r = await client.post(url, data={"data": query}, headers=_headers(), timeout=min(settings.tools_timeout_s, 15.0))
            if r.status_code == 200 and r.headers.get("content-type", "").startswith("application/json"):
                return r.json().get("elements", [])
        except (httpx.HTTPError, ValueError):
            pass
    return None


async def _nominatim_places(client: httpx.AsyncClient, center: dict, kind: str, cuisine: str, radius: int) -> list[dict]:
    """The same search through Nominatim: places of that kind inside a box around the point, as Overpass elements."""
    dlat = radius / 111_320
    dlon = radius / (111_320 * max(0.2, math.cos(math.radians(center["lat"]))))
    box = f'{center["lon"] - dlon},{center["lat"] + dlat},{center["lon"] + dlon},{center["lat"] - dlat}'
    phrase = ((cuisine.replace("_", " ") + " ") if cuisine else "") + PHRASES[kind]
    rows = await _nominatim(client, {"q": phrase, "viewbox": box, "bounded": 1, "limit": 40, "extratags": 1, "addressdetails": 1, "namedetails": 1})
    out = []
    for x in rows:
        names, extra, addr = x.get("namedetails") or {}, x.get("extratags") or {}, x.get("address") or {}
        tags = {"name": names.get("name") or x.get("name") or "", "name:en": names.get("name:en") or "",
                "addr:housenumber": addr.get("house_number") or "", "addr:street": addr.get("road") or "",
                "addr:suburb": addr.get("suburb") or addr.get("neighbourhood") or "", "addr:city": addr.get("city") or addr.get("town") or ""}
        tags.update({k: v for k, v in extra.items() if k in ("website", "contact:website", "opening_hours", "phone", "contact:phone", "cuisine", "delivery", "takeaway")})
        out.append({"type": x.get("osm_type") or "node", "id": x.get("osm_id"), "lat": x.get("lat"), "lon": x.get("lon"), "tags": tags})
    return out


@router.post("/places")
async def places(body: PlacesIn, user: User = Depends(get_current_user)):
    if not available()["places"]:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Place lookups are not set up on this server.")
    kind = body.kind.strip().lower().replace(" ", "_")
    if kind not in KINDS:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Unknown kind of place. Use one of: " + ", ".join(KINDS) + ".")
    _limit(user)
    cuisine = "".join(c for c in body.cuisine.lower().replace(" ", "_") if c.isalnum() or c == "_")[:40]
    key = f"places:{kind}:{cuisine}:{body.radius_m}:{body.near.lower().strip()}"
    hit = _cached(key)
    if hit is None:
        async def search(client: httpx.AsyncClient, center: dict, cuisine: str) -> list[dict]:
            tag = KINDS[kind] + (f'["cuisine"~"{cuisine}",i]' if cuisine else "")
            q = f'[out:json][timeout:20];nwr{tag}(around:{body.radius_m},{center["lat"]},{center["lon"]});out center tags 80;'
            elements = await _overpass(client, q)
            if elements is None:   # every Overpass server is busy
                elements = await _nominatim_places(client, center, kind, cuisine, body.radius_m)
            found = [p for p in (_place(el, center) for el in elements) if p]
            seen, items = set(), []
            for p in sorted(found, key=lambda p: p["distance_m"]):
                if p["name"].lower() not in seen:
                    seen.add(p["name"].lower())
                    items.append(p)
            return items

        widened = False
        try:
            async with httpx.AsyncClient(timeout=settings.tools_timeout_s) as client:
                center = await geocode(client, body.near.strip())
                if center is None:
                    return {"tool": "places", "results": [], "note": f"No place called {body.near!r} was found on the map.", "attribution": OSM_ATTRIBUTION}
                items = await search(client, center, cuisine)
                # Few places on the map say what they serve: then every place of that kind, those named for the dish first.
                if not items and cuisine:
                    widened = True
                    word = cuisine.replace("_", " ")
                    items = sorted(await search(client, center, ""), key=lambda p: (word not in (p["name"] + " " + p["cuisine"]).lower(), p["distance_m"]))
        except (httpx.HTTPError, ValueError, KeyError):
            raise HTTPException(status.HTTP_502_BAD_GATEWAY, "The map service didn't answer. Try again in a minute.")
        hit = {"center": center, "items": items, "widened": widened}
        _keep(key, hit)
    note = ("" if hit["items"] else "Nothing of that kind is on the map within that distance. Try a larger area or another kind.")
    if hit.get("widened") and hit["items"]:
        note = (f"No place nearby is marked on the map as serving {body.cuisine.strip()}, so these are all the places of that kind nearby, "
                "any named for it first. Check the menu on their page.")
    return {"tool": "places", "near": hit["center"]["name"], "results": hit["items"][: body.limit], "note": note, "attribution": OSM_ATTRIBUTION}


@router.post("/movies")
async def movies(body: MoviesIn, user: User = Depends(get_current_user)):
    token = settings.tmdb_api_key.strip()
    if not token:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Film listings are not set up on this server (TMDB_API_KEY).")
    _limit(user)
    region = body.region.upper()
    key = f"movies:{region}"
    hit = _cached(key)
    if hit is None:
        # A v4 read token is a JWT; a v3 key goes in the query.
        headers, params = {"Accept": "application/json"}, {"region": region, "language": "en-US", "page": 1}
        if token.startswith("eyJ"):
            headers["Authorization"] = "Bearer " + token
        else:
            params["api_key"] = token
        try:
            async with httpx.AsyncClient(timeout=settings.tools_timeout_s) as client:
                r = await client.get(settings.tmdb_url.rstrip("/") + "/3/movie/now_playing", params=params, headers=headers)
                r.raise_for_status()
                rows = r.json().get("results", [])
        except (httpx.HTTPError, ValueError):
            raise HTTPException(status.HTTP_502_BAD_GATEWAY, "The film listing service didn't answer. Try again later.")
        hit = [{"id": f"tmdb{m.get('id')}", "title": str(m.get("title") or "")[:120], "release_date": str(m.get("release_date") or "")[:10],
                "rating": round(float(m.get("vote_average") or 0), 1), "overview": " ".join(str(m.get("overview") or "").split())[:300],
                "poster_url": f"https://image.tmdb.org/t/p/w342{m['poster_path']}" if m.get("poster_path") else "",
                "tmdb_url": f"https://www.themoviedb.org/movie/{m.get('id')}"} for m in rows if m.get("title")]
        _keep(key, hit)
    return {"tool": "movies", "region": region, "results": hit[: body.limit],
            "note": "Films in cinemas in this region now. Show times and seats are on the booking site.", "attribution": TMDB_ATTRIBUTION}


@router.post("/web_search")
async def web_search(body: SearchIn, user: User = Depends(get_current_user)):
    if web.provider_name() is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Web search is not set up on this server.")
    _limit(user)
    try:
        name, results = await web.run_search(body.query.strip(), body.limit)
    except (httpx.HTTPError, ValueError):
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "The search provider didn't answer. Try again later.")
    return {"tool": "web_search", "results": [r.model_dump() for r in results], "note": "", "attribution": f"Web search ({name})"}
