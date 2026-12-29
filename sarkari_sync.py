import subprocess, re, html, uuid, asyncio
from datetime import datetime, timezone

BASE_SR = "https://www." + "sarkariresult.com"
FEEDS = [
    ("Latest Jobs", f"{BASE_SR}/latestjob/"),
    ("Admit Card", f"{BASE_SR}/admitcard/"),
    ("Result", f"{BASE_SR}/result/"),
    ("Answer Key", f"{BASE_SR}/answerkey/"),
    ("Syllabus", f"{BASE_SR}/syllabus/"),
    ("Admission", f"{BASE_SR}/admission/"),
]
SKIP = {"latestjob","admitcard","result","answerkey","syllabus","admission","about-us","contactus","terms-and-conditions","privacy-policy"}

def _ps_get(url: str) -> str:
    cmd = f'(Invoke-WebRequest -Uri "{url}" -UseBasicParsing -TimeoutSec 8).Content'
    res = subprocess.run(["powershell", "-NoProfile", "-Command", cmd], capture_output=True, text=True, encoding="utf-8", errors="ignore")
    return res.stdout or ""

def _strip_tags(s: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", s))).strip()

async def run_sarkari_sync(db):
    board = await db.boards.find_one({"slug": {"$in": ["exam-notifications", "sarkari-result"]}}) or await db.boards.find_one({})
    if not board:
        return 0
    bid, added = board["id"], 0
    for cat, url in FEEDS:
        h = await asyncio.to_thread(_ps_get, url)
        seen = set()
        for href, inner in re.findall(r'<a[^>]+href=["\']([^"\']+)["\'][^>]*>(.*?)</a>', h, flags=re.I|re.S):
            title = _strip_tags(inner)
            if len(title) < 12 or len(title) > 160 or title.lower() in seen:
                continue
            if href.startswith("/"):
                href = BASE_SR + href
            low = href.lower().rstrip("/")
            if "https://sarkariresult.com" not in low:
                continue
            tail = low.split("https://sarkariresult.com", 1)[-1]
            if not tail or tail in SKIP or any(x in tail for x in ["#","javascript:","youtube","instagram","twitter","facebook","telegram"]):
                continue
            seen.add(title.lower())
            if len(seen) > 5:
                break
            if await db.board_posts.find_one({"board_id": bid, "title": title}):
                continue
            d_html = await asyncio.to_thread(_ps_get, href)
            lines = [f"- {_strip_tags(li)}" for li in re.findall(r'<li[^>]*>(.*?)</li>', d_html, flags=re.I|re.S) if 8 < len(_strip_tags(li)) < 240]
            details = "\n".join(lines[:20]) if lines else f"{cat}: {title}"
            ext_link = href
            for u, lbl in re.findall(r'<a[^>]+href=["\'](https?://[^"\']+)["\'][^>]*>(.*?)</a>', d_html, flags=re.I|re.S):
                if "sarkariresult.com" not in u.lower() and any(k in _strip_tags(lbl).lower() for k in ["official","apply","download","click here","website","notification"]):
                    ext_link = u
                    break
            await db.board_posts.insert_one({
                "id": str(uuid.uuid4()), "board_id": bid, "category": cat, "title": title,
                "slug": f"sr-{uuid.uuid4().hex[:8]}", "org": "Official Recruitment Board",
                "short": f"{cat}: {title}", "details": details,
                "official_link": ext_link, "link": ext_link,
                "is_new": len(seen) <= 3, "is_live": len(seen) <= 2, "featured": len(seen) == 1,
                "published": True, "status": "published", "created_at": datetime.now(timezone.utc).isoformat()
            })
            added += 1
    return added
