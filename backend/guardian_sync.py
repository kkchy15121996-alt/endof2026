import os, re, html, uuid, json, asyncio, urllib.request, urllib.parse
from datetime import datetime, timezone

SECTION_QUERIES = [
    ("National", "India OR Delhi OR Parliament OR Supreme Court"),
    ("International", "world OR diplomacy OR UN OR global"),
    ("Economy", "economy OR RBI OR GDP OR finance OR budget"),
    ("Polity & Governance", "governance OR policy OR constitution OR election"),
    ("Environment", "climate OR environment OR biodiversity OR renewable"),
    ("Science & Tech", "science OR space OR ISRO OR technology OR AI"),
    ("Sports & Awards", "cricket OR Olympics OR sports OR awards"),
    ("Editorial", "editorial OR opinion OR analysis"),
]

def _clean_html_to_text(raw: str) -> str:
    if not raw:
        return ""
    txt = re.sub(r'</p\s*>', '\n\n', raw, flags=re.I)
    txt = re.sub(r'<br\s*/?>', '\n', txt, flags=re.I)
    txt = re.sub(r'<[^>]+>', '', txt)
    txt = html.unescape(txt)
    txt = re.sub(r'\n{3,}', '\n\n', txt).strip()
    return txt

def _extract_media(item: dict, title: str):
    fields = item.get("fields") or {}
    thumb = fields.get("thumbnail") or ""
    video_url = ""
    media_list = []

    for el in item.get("elements") or []:
        etype = el.get("type") or ""
        assets = el.get("assets") or []
        if etype == "image" and assets:
            best = sorted(assets, key=lambda a: int((a.get("typeData") or {}).get("width") or 0), reverse=True)[0]
            if best.get("file"):
                thumb = best["file"]
        elif etype == "video":
            for a in assets:
                td = a.get("typeData") or {}
                if td.get("embeddable") == "true" or a.get("file"):
                    video_url = a.get("file") or td.get("source") or ""
                    if video_url:
                        break

    body_html = fields.get("body") or ""
    yt = re.search(r'https?://(?:www\.)?(?:youtube\.com/embed/|youtube\.com/watch\?v=|youtu\.be/)([A-Za-z0-9_-]{6,})', body_html)
    if yt:
        video_url = f"https://youtube.com{yt.group(1)}"

    if thumb:
        media_list.append({"kind": "image", "url": thumb, "caption": title})
    if video_url:
        media_list.append({"kind": "video", "url": video_url, "caption": f"Video: {title}"})

    return thumb, video_url, media_list

def _fetch_guardian_section(api_key: str, query: str):
    host = "content." + "guardianapis.com"
    q_enc = urllib.parse.quote(query)
    url = (
        f"https://{host}/search"
        f"?api-key={api_key}"
        f"&q={q_enc}"
        "&show-fields=trailText,bodyText,body,thumbnail,byline"
        "&show-elements=all"
        "&page-size=10&order-by=newest"
    )
    req = urllib.request.Request(url, headers={"User-Agent": "KalamRobotNewsSync/2.2"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read().decode("utf-8")).get("response", {}).get("results", [])

async def run_guardian_sync(db):
    key = os.getenv("GUARDIAN_API_KEY", "").strip()
    if not key:
        return 0
    cols = await db.list_collection_names()
    col = db[next((c for c in ["current_affairs", "articles", "news"] if c in cols), "current_affairs")]
    synced = 0

    for sec_idx, (section, query) in enumerate(SECTION_QUERIES):
        try:
            results = await asyncio.to_thread(_fetch_guardian_section, key, query)
        except Exception:
            continue
        for idx, item in enumerate(results):
            gid = item.get("id", "")
            title = (item.get("webTitle") or "").strip()
            if not title:
                continue
            fields = item.get("fields") or {}
            summary = _clean_html_to_text(fields.get("trailText") or "") or title
            clean_body = _clean_html_to_text(fields.get("body") or fields.get("bodyText") or "") or summary
            thumb, video_url, media_list = _extract_media(item, title)

            now_iso = datetime.now(timezone.utc).isoformat()
            pub_date = (item.get("webPublicationDate") or now_iso)[:10]

            doc_fields = {
                "guardian_id": gid,
                "title": title,
                "section": section,
                "category": section,
                "priority": "must_read" if idx < 2 else "standard",
                "is_breaking": (sec_idx < 2 and idx == 0),
                "summary": summary,
                "content": clean_body,
                "body": clean_body,
                "author": fields.get("byline") or "The Guardian Desk",
                "source": "The Guardian",
                "source_url": item.get("webUrl", ""),
                "hero_image": thumb,
                "image": thumb,
                "image_url": thumb,
                "thumbnail": thumb,
                "thumbnail_url": thumb,
                "cover_image": thumb,
                "video_url": video_url,
                "has_video": bool(video_url),
                "media": media_list,
                "updates": [],
                "gs_tags": ["GS-II", "GS-III"] if section in ("Economy", "Polity & Governance") else ["Current Affairs"],
                "date": pub_date,
                "published_at": item.get("webPublicationDate") or now_iso,
                "published": True,
                "status": "published",
                "lang": "en",
                "tags": ["The Guardian", section, "Full Article", "Live Sync"],
            }

            existing = await col.find_one({"$or": [{"guardian_id": gid}, {"title": title}]})
            if existing:
                await col.update_one({"_id": existing["_id"]}, {"$set": doc_fields})
                synced += 1
            else:
                doc_fields["id"] = str(uuid.uuid4())
                doc_fields["slug"] = f"guardian-{uuid.uuid4().hex[:8]}"
                doc_fields["created_at"] = now_iso
                await col.insert_one(doc_fields)
                synced += 1

    return synced
