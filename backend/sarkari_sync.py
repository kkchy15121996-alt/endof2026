import asyncio
import hashlib
import html
import re
import uuid
from datetime import datetime, timedelta, timezone
from html.parser import HTMLParser
from urllib.parse import urljoin

import httpx


BASE_SR = "https://www.sarkariresult.com"
CATEGORIES = (
    ("Latest Jobs", "latestjob"),
    ("Admit Card", "admitcard"),
    ("Result", "result"),
    ("Answer Key", "answerkey"),
    ("Syllabus", "syllabus"),
    ("Admission", "admission"),
)
ITEM_LIMIT = 8
RECENCY_DAYS = 25


def _clean(value: str) -> str:
    value = html.unescape(re.sub(r"<[^>]+>", " ", value or ""))
    value = re.sub(r"\s+", " ", value).strip()
    value = re.sub(r"\bsarkari\s*(?:result|job\s*alert)\b(?:\.com)?", "", value, flags=re.I)
    return re.sub(r"\s+", " ", value).strip(" |")


class CategoryLinkParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.links = []
        self.in_li = False
        self.current = None

    def handle_starttag(self, tag, attrs):
        if tag == "li":
            self.in_li = True
        if tag == "a" and self.in_li:
            href = dict(attrs).get("href")
            if href:
                self.current = [urljoin(BASE_SR + "/", href), []]

    def handle_data(self, data):
        if self.current is not None:
            self.current[1].append(data)

    def handle_endtag(self, tag):
        if tag == "a" and self.current is not None:
            title = _clean(" ".join(self.current[1]))
            if title:
                self.links.append({"title": title, "url": self.current[0]})
            self.current = None
        if tag == "li":
            self.in_li = False


class TextParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.hidden = 0

    def handle_starttag(self, tag, attrs):
        if tag in {"script", "style", "noscript"}:
            self.hidden += 1

    def handle_endtag(self, tag):
        if tag in {"script", "style", "noscript"} and self.hidden:
            self.hidden -= 1

    def handle_data(self, data):
        if not self.hidden:
            self.parts.append(data)


def _plain(detail_html: str) -> str:
    parser = TextParser()
    parser.feed(detail_html)
    return re.sub(r"\s+", " ", html.unescape(" ".join(parser.parts))).strip()


class SectionLiParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.sections = {}
        self.current = None
        self.heading = False
        self.heading_parts = []
        self.in_li = False
        self.li_parts = []

    def handle_starttag(self, tag, attrs):
        if tag in {"h2", "h3", "h4"} or (tag == "strong" and not self.in_li):
            self.heading = True
            self.heading_parts = []
        if tag == "li":
            self.in_li = True
            self.li_parts = []

    def handle_data(self, data):
        if self.heading:
            self.heading_parts.append(data)
        if self.in_li:
            self.li_parts.append(data)

    def handle_endtag(self, tag):
        if tag in {"h2", "h3", "h4", "strong"} and self.heading:
            heading = _clean(" ".join(self.heading_parts))
            if heading:
                if re.search(r"Important Dates", heading, re.I):
                    self.current = "important_dates"
                elif re.search(r"Application Fee", heading, re.I):
                    self.current = "application_fee"
                elif re.search(r"Age Limit", heading, re.I):
                    self.current = "age_limit"
                elif re.search(r"Vacancy Details?", heading, re.I):
                    self.current = None
            self.heading = False
        if tag == "li" and self.in_li:
            line = _clean(" ".join(self.li_parts))
            if line and self.current:
                self.sections.setdefault(self.current, []).append(line)
            self.in_li = False


class VacancyTableParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tables = []
        self.table = None
        self.row = None
        self.cell = None
        self.cell_parts = []
        self.rowspan = {}
        self.column = 0

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "table":
            self.table = []
            self.rowspan = {}
        elif tag == "tr" and self.table is not None:
            self.row = []
            self.column = 0
        elif tag in {"td", "th"} and self.row is not None:
            while self.column in self.rowspan:
                self.row.append(self.rowspan[self.column][0])
                self.rowspan[self.column][1] -= 1
                if self.rowspan[self.column][1] <= 0:
                    del self.rowspan[self.column]
                self.column += 1
            self.cell = attrs
            self.cell_parts = []

    def handle_data(self, data):
        if self.cell is not None:
            self.cell_parts.append(data)

    def handle_endtag(self, tag):
        if tag in {"td", "th"} and self.row is not None and self.cell is not None:
            value = _clean(" ".join(self.cell_parts))
            self.row.append(value)
            colspan = int(self.cell.get("colspan", "1"))
            rowspan = int(self.cell.get("rowspan", "1"))
            for offset in range(1, colspan):
                self.row.append("")
            for offset in range(colspan):
                if rowspan > 1:
                    self.rowspan[self.column + offset] = [value, rowspan - 1]
            self.column += colspan
            self.cell = None
        elif tag == "tr" and self.table is not None and self.row is not None:
            if any(self.row):
                self.table.append(self.row)
            self.row = None
        elif tag == "table" and self.table is not None:
            self.tables.append(self.table)
            self.table = None


def _post_date(text: str):
    match = re.search(
        r"Post Date\s*/\s*Update\s*:?\s*([0-9]{1,2}[\/\-][0-9]{1,2}[\/\-][0-9]{4}|"
        r"[0-9]{1,2}\s+[A-Za-z]+\s+[0-9]{4})",
        text,
        re.I,
    )
    if not match:
        return None
    raw = match.group(1)
    for fmt in ("%d/%m/%Y", "%d-%m-%Y", "%d %B %Y", "%d %b %Y"):
        try:
            return datetime.strptime(raw, fmt).replace(tzinfo=timezone.utc)
        except ValueError:
            pass
    return None


def _vacancy_table(detail_html: str):
    vacancy_match = re.search(r"Vacancy Details?", detail_html, re.I)
    if not vacancy_match:
        return []
    section = detail_html[vacancy_match.end():]
    zone = re.search(r"Zone Wise Vacancy Details", section, re.I)
    section = section[:zone.start()] if zone else section[:15000]
    rows = re.findall(r"<tr\b[^>]*>(.*?)</tr>", section, re.I | re.S)
    expanded_rows = []
    for row in rows:
        cells = re.findall(r"<t[dh]\b([^>]*)>(.*?)</t[dh]>", row, re.I | re.S)
        expanded = []
        for attrs, cell_html in cells:
            colspan_match = re.search(r"colspan\s*=\s*[\"']?(\d+)", attrs, re.I)
            colspan = int(colspan_match.group(1)) if colspan_match else 1
            value = _clean(re.sub(r"<[^>]+>", " ", cell_html))
            expanded.extend([value] + [""] * (colspan - 1))
        expanded_rows.append(expanded)

    header_index = None
    for i, row in enumerate(expanded_rows):
        joined = " ".join(row).lower()
        if "post" in joined and ("total" in joined or "vacancy" in joined) and ("eligibility" in joined or "qualification" in joined):
            header_index = i
            break
    if header_index is not None:
        header = [re.sub(r"\W+", " ", h).strip().lower() for h in expanded_rows[header_index]]
        post = next((i for i,h in enumerate(header) if "post" in h), None)
        branch = next((i for i,h in enumerate(header) if "branch" in h or "department" in h), None)
        total = next((i for i,h in enumerate(header) if "total" in h or "vacancy" in h), None)
        eligibility = next((i for i,h in enumerate(header) if "eligibility" in h or "qualification" in h), None)
        vacancies = []
        for row in expanded_rows[header_index + 1:]:
            if not row or post is None or len(row) <= post or not row[post]:
                continue
            if re.search(r"post name|total post", " ".join(row), re.I):
                continue
            post_name = row[post]
            if branch is not None and len(row) > branch and row[branch]:
                post_name = f"{post_name} - {row[branch]}".strip(" -")
            vacancies.append({
                "post": post_name,
                "post_name": post_name,
                "total": row[total] if total is not None and len(row) > total else "",
                "eligibility": row[eligibility] if eligibility is not None and len(row) > eligibility else "",
            })
        if vacancies:
            return vacancies

    tables_html = re.findall(r"<table\b.*?</table>", detail_html[vacancy_match.end():], re.I | re.S)
    candidates = []
    for table_html in tables_html[:10]:
        parser = VacancyTableParser()
        parser.feed(table_html)
        for table in parser.tables:
            header_index = None
            for i, row in enumerate(table):
                joined = " ".join(row).lower()
                if "post" in joined and ("total" in joined or "vacancy" in joined):
                    header_index = i
                    break
            if header_index is None:
                continue
            candidates.append((table, header_index))

    def score(candidate):
        table, header_index = candidate
        headers = " ".join(table[header_index]).lower()
        return (1 if "eligibility" in headers or "qualification" in headers else 0, len(table))

    if not candidates:
        return []
    table, header_index = max(candidates, key=score)
    start = header_index + 1
    headers = [re.sub(r"\W+", " ", h).strip().lower() for h in table[header_index]]
    post = next((i for i, h in enumerate(headers) if "post" in h), 0)
    total = next((i for i, h in enumerate(headers) if "total" in h or "vacancy" in h), 1)
    eligibility = next((i for i, h in enumerate(headers) if "eligibility" in h or "qualification" in h), None)
    vacancies = []
    for row in table[start:]:
        if len(row) <= post or not row[post]:
            continue
        joined = " ".join(row).lower()
        if "post name" in joined or "total post" in joined:
            continue
        vacancies.append({
            "post": row[post],
            "post_name": row[post],
            "total": row[total] if len(row) > total else "",
            "eligibility": row[eligibility] if eligibility is not None and len(row) > eligibility else "",
        })
    return vacancies


def _total_vacancies(text: str) -> str:
    match = re.search(r"Total\s+([0-9][0-9,]*)\s+Post", text, re.I)
    return match.group(1).replace(",", "") if match else ""


SOCIAL_DOMAINS = ("facebook.", "twitter.", "x.com", "instagram.", "telegram.", "whatsapp.", "t.me")


def _important_links(detail_html: str) -> list[dict]:
    start = re.search(r"Some Useful Important Links", detail_html, re.I)
    if not start:
        return []
    tail = detail_html[start.end():]
    end = re.search(r"(?:Frequently Asked Questions|SarkariResult\.com App)", tail, re.I)
    block = tail[:end.start()] if end else tail[:12000]

    links = []
    for row_match in re.finditer(r"<tr\b[^>]*>(.*?)</tr>", block, re.I | re.S):
        row = row_match.group(1)
        cells = re.findall(r"<td\b[^>]*>(.*?)</td>", row, re.I | re.S)
        if len(cells) < 2:
            continue
        left = _clean(re.sub(r"<[^>]+>", " ", cells[0]))
        canonical = None
        if re.search(r"apply\s+online|registration|direct apply", left, re.I):
            canonical = "Apply Online"
        elif re.search(r"download\s+result", left, re.I):
            canonical = "Download Result"
        elif re.search(r"download\s+admit\s*card|admit\s*card", left, re.I):
            canonical = "Download Admit Card"
        elif re.search(r"download\s+notification", left, re.I):
            canonical = "Download Notification"
        elif re.search(r"official\s+website", left, re.I):
            canonical = "Official Website"
        if not canonical:
            continue
        anchors = re.findall(r'<a\b[^>]*href=["\']([^"\']+)["\'][^>]*>(.*?)</a>', cells[1], re.I | re.S)
        for href, _ in anchors:
            url = urljoin(BASE_SR + "/", html.unescape(href))
            low = url.lower()
            if "sarkariresult.com" in low or any(domain in low for domain in SOCIAL_DOMAINS):
                continue
            links.append({"label": canonical, "url": url, "button_text": "Click Here"})
            break
    unique = []
    seen = set()
    for link in links:
        key = (link["label"].lower(), link["url"])
        if key not in seen:
            seen.add(key)
            unique.append(link)
    return unique


def _category_vacancies(detail_html: str) -> list[dict]:
    tables = []
    zone_heading = re.search(r"Zone Wise Vacancy Details|Category Wise Vacancy Details|Category Vacancy Details", detail_html, re.I)
    if zone_heading:
        zone_table = re.search(r"<table\b[^>]*>.*?</table>", detail_html[zone_heading.end():], re.I | re.S)
        if zone_table:
            tables = [zone_table.group(0)]
    if not tables:
        tables = re.findall(r"<table\b[^>]*>.*?</table>", detail_html, re.I | re.S)
    rows_out = []
    for table_html in tables:
        rows = re.findall(r"<tr\b[^>]*>(.*?)</tr>", table_html, re.I | re.S)
        parsed = []
        for row in rows:
            cells = re.findall(r"<t[dh]\b([^>]*)>(.*?)</t[dh]>", row, re.I | re.S)
            expanded = []
            for attrs, cell_html in cells:
                colspan = re.search(r"colspan\s*=\s*[\"']?(\d+)", attrs, re.I)
                count = int(colspan.group(1)) if colspan else 1
                value = _clean(re.sub(r"<[^>]+>", " ", cell_html))
                expanded.extend([value] + [""] * (count - 1))
            parsed.append(expanded)

        header_index = None
        for i, row in enumerate(parsed):
            joined = " ".join(row).lower()
            has_post = "post" in joined or "category" in joined
            category_count = sum(1 for k in ("general", " ur ", "ews", "obc", "sc", "st", "pwd", "ph") if k in f" {joined} ")
            has_total = "total" in joined
            if has_post and has_total and category_count >= 3:
                header_index = i
                break
        if header_index is None:
            continue

        headers = [re.sub(r"\W+", " ", h).strip().lower() for h in parsed[header_index]]

        def col(*needles):
            for i, header in enumerate(headers):
                for needle in needles:
                    if header == needle or (len(needle) > 2 and needle in header):
                        return i
            return None

        post_col = col("post", "category")
        ur_col = col("general", "ur")
        ews_col = col("ews")
        obc_col = col("obc")
        sc_col = col("sc")
        st_col = col("st")
        pwd_col = col("pwd", "ph")
        total_col = col("total")

        for row in parsed[header_index + 1:]:
            if not row or post_col is None or len(row) <= post_col or not row[post_col]:
                continue
            label = row[post_col].lower()
            if "post name" in label or "category" in label:
                continue
            if re.search(r"how to fill|apply online|download notification|join channel|official website|important links|interested candidates|download the .+ mobile app|android app|signature resizer|tools", label, re.I):
                continue

            def value(index):
                return row[index] if index is not None and len(row) > index else ""

            row_data = {
                "post_name": row[post_col],
                "ur": value(ur_col),
                "ews": value(ews_col),
                "obc": value(obc_col),
                "sc": value(sc_col),
                "st": value(st_col),
                "pwd": value(pwd_col),
                "total": value(total_col),
            }
            numeric_present = any(re.search(r"\d", str(v)) for k,v in row_data.items() if k not in ("post_name",))
            if not numeric_present:
                continue
            rows_out.append(row_data)

    unique = []
    seen = set()
    for row in rows_out:
        key = tuple(row.values())
        if key not in seen:
            seen.add(key)
            unique.append(row)
    return unique


def _old(title: str, url: str) -> bool:
    if re.search(r"\b(?:2015|2016|2017|2018|2019|2020|2021|2022|2023|2024|2025)\b", title + " " + url):
        return True
    return False


def _structured(detail_html: str, url: str, title: str) -> dict:
    text = re.sub(r"\s+", " ", _plain(detail_html))
    post_date = _post_date(text)
    cutoff = datetime.now(timezone.utc) - timedelta(days=RECENCY_DAYS)
    if post_date is None or post_date < cutoff:
        return {}
    if not re.search(r"2026|2027", title + " " + url):
        return {}

    parser = SectionLiParser()
    parser.feed(detail_html)
    important = parser.sections.get("important_dates", [])
    fees = parser.sections.get("application_fee", [])
    ages = parser.sections.get("age_limit", [])

    application_start = fee_last_date = admit_card_date = exam_date = result_date = last_date = ""
    for line in important:
        if ":" not in line:
            continue
        label, value = (part.strip() for part in line.split(":", 1))
        low = label.lower()
        if re.search(r"application begin|application start|apply online start|registration start", low):
            application_start = value
        elif re.search(r"last date for apply online|last date apply online", low):
            last_date = value
        elif re.search(r"pay exam fee last date|last date pay exam fee|fee payment", low):
            fee_last_date = value
        elif re.search(r"admit card available", low):
            admit_card_date = value
        elif re.search(r"exam date|examination date", low):
            exam_date = value
        elif re.search(r"result available|result declared", low):
            result_date = value

    fee_rows = []
    for line in fees:
        if ":" not in line:
            continue
        label, value = (part.strip() for part in line.split(":", 1))
        if label and value:
            amount = re.match(r"\d[\d,]*\s*(?:/-|/)", value)
            if amount:
                raw = amount.group(0).replace(" ", "")
                value = raw
            fee_rows.append({"label": label, "value": value})

    min_age = max_age = age_relaxation = ""
    for line in ages:
        if ":" in line:
            label, value = (part.strip() for part in line.split(":", 1))
        elif re.match(r"Age Relaxation\b", line, re.I):
            label, value = "Age Relaxation", re.sub(r"^Age Relaxation\s*", "", line, flags=re.I).strip()
        else:
            continue
        low = label.lower()
        if "minimum age" in low:
            min_age = value
        elif "maximum age" in low:
            max_age = value
        elif "age relaxation" in low:
            age_relaxation = value

    vacancies = _vacancy_table(detail_html)
    total_vacancies = _total_vacancies(text)
    source_key = "external:" + hashlib.sha256(url.encode()).hexdigest()
    return {
        "title": title,
        "org": "Official",
        "short_description": "",
        "body": "",
        "description_html": "",
        "important_dates": [],
        "application_start": application_start,
        "last_date": last_date,
        "fee_last_date": fee_last_date,
        "admit_card_date": admit_card_date,
        "exam_date": exam_date,
        "result_date": result_date,
        "fees": fee_rows,
        "application_fee": fee_rows,
        "age_limit": [],
        "min_age": min_age,
        "max_age": max_age,
        "age_relaxation": age_relaxation,
        "vacancies": vacancies,
        "total_posts": total_vacancies,
        "total_vacancies": _total_vacancies(text),
        "post_date": post_date.date().isoformat(),
        "release_date": post_date.date().isoformat(),
        "source_key": source_key,
        "link": "",
        "official_link": "",
    }


async def _category_links(client: httpx.AsyncClient, slug: str):
    response = await client.get(
        f"{BASE_SR}/wp-json/wp/v2/pages",
        params={"slug": slug, "per_page": 10, "_fields": "id,slug,title,link,modified,content"},
    )
    response.raise_for_status()
    pages = response.json()
    if not pages:
        return []
    parser = CategoryLinkParser()
    parser.feed(pages[0].get("content", {}).get("rendered", ""))
    return parser.links


async def run_sarkari_sync(db):
    board = await db.boards.find_one({"slug": "exam-notifications"}) or await db.boards.find_one({})
    if not board:
        board = {
            "id": uuid.uuid4().hex,
            "name": "Exam Notifications",
            "slug": "exam-notifications",
            "tagline": "Latest exam notifications",
            "color": "#B91C1C",
            "categories": [name for name, _ in CATEGORIES],
            "show_in_nav": True,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        await db.boards.insert_one(board)

    added = updated = 0
    async with httpx.AsyncClient(timeout=5, follow_redirects=True, headers={"User-Agent": "Mozilla/5.0"}) as client:
        for category, slug in CATEGORIES:
            try:
                links = (await _category_links(client, slug))[:ITEM_LIMIT]
            except Exception:
                continue

            async def fetch(item):
                title, url = item["title"], item["url"]
                if _old(title, url):
                    return None
                try:
                    response = await client.get(url)
                    response.raise_for_status()
                except Exception:
                    return None
                return _structured(response.text, url, title)

            fetched = await asyncio.gather(*(fetch(item) for item in links))
            for fields in fetched:
                if not fields:
                    continue
                source_key = fields["source_key"]
                existing = await db.board_posts.find_one({"source_key": source_key})
                if not existing:
                    existing = await db.board_posts.find_one({"title": fields["title"]})
                data = {
                    "id": existing["id"] if existing else uuid.uuid4().hex,
                    "board_id": board["id"],
                    "category": category,
                    "state": "published",
                    "status": "published",
                    "published": True,
                    "is_new": True,
                    "is_live": True,
                    "source_id": "external-feed",
                    "sync_enabled": True,
                    "created_at": existing["created_at"] if existing and existing.get("created_at") else datetime.now(timezone.utc).isoformat(),
                    "updated_at": datetime.now(timezone.utc).isoformat(),
                    **fields,
                }
                if existing:
                    if existing.get("admin_edited"):
                        continue
                    await db.board_posts.update_one(
                        {"id": existing["id"]},
                        {
                            "$set": data,
                            "$unset": {
                                field: ""
                                for field in (
                                    "qualification",
                                    "selection_process",
                                    "instructions",
                                    "correction_window",
                                    "answer_key_date",
                                    "exam_pattern",
                                    "syllabus",
                                    "how_to_apply",
                                    "links",
                                    "documents",
                                    "important_links",
                                    "category_vacancies",
                                    "custom_sections",
                                    "description_html",
                                    "body",
                                )
                            },
                        },
                    )
                    updated += 1
                else:
                    await db.board_posts.insert_one(data)
                    added += 1
    return added + updated
