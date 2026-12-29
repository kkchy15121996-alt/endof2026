import asyncio
import html
import re
import time
from datetime import datetime, timezone
from html.parser import HTMLParser
from urllib.parse import urljoin

import httpx
from fastapi import APIRouter, HTTPException


router = APIRouter(prefix="/sarkari-result")

SOURCE_URL = "https://www.sarkariresult.com/"
PAGE_API_URL = "https://www.sarkariresult.com/wp-json/wp/v2/pages/7251"
CACHE_SECONDS = 300
_cache: dict | None = None
_cache_at = 0.0
_sync_task: asyncio.Task | None = None
_last_sync_error: str | None = None

SECTION_NAMES = (
    "Result",
    "Admit Card",
    "Latest Job",
    "Answer Key",
    "Syllabus",
    "Admission",
    "Important",
    "Certificate Verification",
)

SECTION_PAGES = {
    "Result": "result",
    "Admit Card": "admitcard",
    "Latest Job": "latestjob",
    "Answer Key": "answerkey",
    "Syllabus": "syllabus",
    "Admission": "admission",
}


class SectionPageParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.in_li = False
        self.current_anchor: dict | None = None
        self.items: list[dict] = []

    def handle_starttag(self, tag, attrs):
        attrs_dict = dict(attrs)
        if tag == "li":
            self.in_li = True
        if tag == "a" and attrs_dict.get("href"):
            self.current_anchor = {"href": attrs_dict["href"], "text": []}

    def handle_data(self, data):
        if self.current_anchor is not None:
            self.current_anchor["text"].append(data)

    def handle_endtag(self, tag):
        if tag == "a" and self.current_anchor is not None:
            title = _clean_text("".join(self.current_anchor["text"]))
            url = urljoin(SOURCE_URL, self.current_anchor["href"])
            if self.in_li and title and url:
                if not any(item["url"] == url for item in self.items):
                    self.items.append({"title": title, "url": url})
            self.current_anchor = None
        if tag == "li":
            self.in_li = False


def _clean_text(value: str) -> str:
    value = html.unescape(value)
    value = re.sub(r"\s+", " ", value)
    return value.strip()


class HomepageParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.current_section = "Other"
        self.in_p = False
        self.p_text: list[str] = []
        self.in_heading = False
        self.heading_tag = ""
        self.heading_text: list[str] = []
        self.in_li = False
        self.in_marquee = 0
        self.in_job_grid = 0
        self.div_depth = 0
        self.job_grid_depth = 0
        self.current_anchor: dict | None = None
        self.links: list[dict] = []
        self.featured: list[dict] = []
        self.sections: dict[str, list[dict]] = {}

    def handle_starttag(self, tag, attrs):
        attrs_dict = dict(attrs)
        classes = attrs_dict.get("class", "")
        if tag == "div":
            self.div_depth += 1
        if tag == "p":
            self.in_p = True
            self.p_text = []
        if tag in {"h1", "h2", "h3", "h4", "h5", "h6"}:
            self.in_heading = True
            self.heading_tag = tag
            self.heading_text = []
        if tag == "li":
            self.in_li = True
        if tag == "marquee":
            self.in_marquee += 1
        if tag == "div" and "job-grid" in classes:
            self.in_job_grid = 1
            self.job_grid_depth = self.div_depth
        if tag == "a" and attrs_dict.get("href"):
            self.current_anchor = {"href": attrs_dict["href"], "text": []}

    def handle_data(self, data):
        if self.in_p:
            self.p_text.append(data)
        if self.in_heading:
            self.heading_text.append(data)
        if self.current_anchor is not None:
            self.current_anchor["text"].append(data)

    def handle_endtag(self, tag):
        if tag == "a" and self.current_anchor is not None:
            title = _clean_text("".join(self.current_anchor["text"]))
            url = urljoin(SOURCE_URL, self.current_anchor["href"])
            item = {"title": title, "url": url}
            if title and url:
                self.links.append(item)
                section_items = self.sections.setdefault(self.current_section, [])
                if self.in_li and not any(existing["url"] == url for existing in section_items):
                    section_items.append(item)
                if self.in_marquee or self.in_job_grid:
                    if not any(existing["url"] == url for existing in self.featured):
                        self.featured.append(item)
            self.current_anchor = None
        if tag == "li":
            self.in_li = False
        if tag == "marquee":
            self.in_marquee = max(0, self.in_marquee - 1)
        if tag == "div":
            if self.in_job_grid and self.div_depth == self.job_grid_depth:
                self.in_job_grid = 0
                self.job_grid_depth = 0
            self.div_depth = max(0, self.div_depth - 1)
        if tag == "p":
            text = _clean_text("".join(self.p_text))
            for name in SECTION_NAMES:
                if text.lower() == name.lower():
                    self.current_section = name
                    break
            self.in_p = False
            self.p_text = []
        if tag in {"h1", "h2", "h3", "h4", "h5", "h6"}:
            text = _clean_text("".join(self.heading_text))
            if tag != "h1" and text:
                for name in SECTION_NAMES:
                    if text.lower() == name.lower():
                        self.current_section = name
                        break
            self.in_heading = False
            self.heading_text = []


async def _fetch_homepage():
    async with httpx.AsyncClient(timeout=20, follow_redirects=True, headers={"User-Agent": "Mozilla/5.0"}) as client:
        response = await client.get(PAGE_API_URL)
        if response.status_code != 200:
            raise HTTPException(status_code=502, detail=f"Sarkari Result returned HTTP {response.status_code}")
        page = response.json()
    content = page.get("content", {}).get("rendered", "")
    if not content:
        raise HTTPException(status_code=502, detail="Sarkari Result homepage content was empty")

    parser = HomepageParser()
    parser.feed(content)
    unique_links = []
    seen = set()
    for item in parser.links:
        key = item["url"]
        if key not in seen:
            seen.add(key)
            unique_links.append(item)

    sections = {
        name: items
        for name, items in parser.sections.items()
        if name != "Other" and items
    }
    return page, {
        "source": SOURCE_URL,
        "modified": page.get("modified"),
        "title": page.get("title", {}).get("rendered", ""),
        "featured": parser.featured,
        "sections": sections,
        "all_links": unique_links,
    }


async def _fetch_section(client: httpx.AsyncClient, name: str, slug: str):
    response = await client.get(
        "https://www.sarkariresult.com/wp-json/wp/v2/pages",
        params={"slug": slug, "per_page": 10, "_fields": "id,slug,title,link,modified,content"},
    )
    if response.status_code != 200:
        raise HTTPException(status_code=502, detail=f"Sarkari Result {name} returned HTTP {response.status_code}")
    pages = response.json()
    if not pages:
        raise HTTPException(status_code=502, detail=f"Sarkari Result {name} page was not found")
    page = pages[0]
    parser = SectionPageParser()
    parser.feed(page.get("content", {}).get("rendered", ""))
    return {
        "name": name,
        "source": page.get("link"),
        "modified": page.get("modified"),
        "items": parser.items,
    }


async def refresh_sarkari_result():
    global _cache, _cache_at, _last_sync_error
    try:
        async with httpx.AsyncClient(
            timeout=30,
            follow_redirects=True,
            headers={"User-Agent": "Mozilla/5.0"},
        ) as client:
            page_response = await client.get(PAGE_API_URL)
            if page_response.status_code != 200:
                raise HTTPException(status_code=502, detail=f"Sarkari Result returned HTTP {page_response.status_code}")
            page = page_response.json()
            content = page.get("content", {}).get("rendered", "")
            if not content:
                raise HTTPException(status_code=502, detail="Sarkari Result homepage content was empty")

            parser = HomepageParser()
            parser.feed(content)
            unique_links = []
            seen = set()
            for item in parser.links:
                if item["url"] not in seen:
                    seen.add(item["url"])
                    unique_links.append(item)

            section_pages = await asyncio.gather(
                *(_fetch_section(client, name, slug) for name, slug in SECTION_PAGES.items()),
                return_exceptions=True,
            )
            section_feed = {}
            section_status = {}
            for name, result in zip(SECTION_PAGES, section_pages):
                if isinstance(result, Exception):
                    section_status[name] = {"ok": False, "error": str(result)}
                    continue
                section_status[name] = {
                    "ok": True,
                    "source": result["source"],
                    "modified": result["modified"],
                    "count": len(result["items"]),
                }
                section_feed[name] = result["items"]

            homepage_sections = {
                name: items
                for name, items in parser.sections.items()
                if name != "Other" and items
            }
            for name, items in section_feed.items():
                if items:
                    homepage_sections[name] = items

            now = datetime.now(timezone.utc).isoformat()
            data = {
                "source": SOURCE_URL,
                "modified": page.get("modified"),
                "title": page.get("title", {}).get("rendered", ""),
                "featured": parser.featured,
                "sections": homepage_sections,
                "all_links": unique_links,
                "section_pages": section_feed,
                "section_status": section_status,
                "synced_at": now,
            }
            _cache = data
            _cache_at = time.monotonic()
            _last_sync_error = None
            return data
    except Exception as exc:
        _last_sync_error = str(exc)
        raise


async def sync_loop(interval_seconds: int = 60):
    try:
        await refresh_sarkari_result()
    except Exception:
        pass
    while True:
        await asyncio.sleep(interval_seconds)
        try:
            await refresh_sarkari_result()
        except Exception:
            pass


def start_sync():
    global _sync_task
    if _sync_task is None or _sync_task.done():
        _sync_task = asyncio.create_task(sync_loop())
    return _sync_task


async def stop_sync():
    global _sync_task
    if _sync_task is not None:
        _sync_task.cancel()
        try:
            await _sync_task
        except asyncio.CancelledError:
            pass
        _sync_task = None


@router.get("")
async def sarkari_result_homepage():
    global _cache, _cache_at
    now = time.monotonic()
    if _cache is not None and now - _cache_at < CACHE_SECONDS:
        return _cache
    return await asyncio.wait_for(refresh_sarkari_result(), timeout=40)


@router.get("/status")
async def sarkari_result_status():
    return {
        "synced_at": _cache.get("synced_at") if _cache else None,
        "cached": _cache is not None,
        "last_error": _last_sync_error,
        "sections": _cache.get("section_status", {}) if _cache else {},
    }
