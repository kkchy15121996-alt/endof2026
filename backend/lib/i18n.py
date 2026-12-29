"""Hindi Medium mode: AI translation with a permanent per-string cache (db.translations)."""

import hashlib
import logging

from lib.ai import translate_batch
from lib.db import db

SUPPORTED = {"hi"}
log = logging.getLogger("i18n")


def _key(lang: str, text: str) -> str:
    return hashlib.sha1(f"{lang}:{text}".encode()).hexdigest()


async def translate_many(texts: list[str], lang: str | None) -> list[str]:
    """Translate texts (cached). Unsupported lang or any failure → originals (never breaks a page)."""
    if lang not in SUPPORTED or not texts:
        return texts
    keys = [_key(lang, t) for t in texts]
    cached = {d["key"]: d["text"] async for d in db.translations.find({"key": {"$in": list(set(keys))}})}
    missing = list(dict.fromkeys(t for t, k in zip(texts, keys) if k not in cached and t.strip()))
    for start in range(0, len(missing), 40):
        chunk = missing[start : start + 40]
        try:
            done = await translate_batch(chunk, lang)
        except Exception as exc:  # degrade to English rather than fail the request
            log.warning("translation failed: %s", exc)
            continue
        for src, dst in zip(chunk, done):
            k = _key(lang, src)
            cached[k] = dst
            await db.translations.update_one({"key": k}, {"$set": {"key": k, "lang": lang, "text": dst}}, upsert=True)
    return [cached.get(k, t) for t, k in zip(texts, keys)]


async def translate_docs(docs: list[dict], fields: list[str], lang: str | None) -> list[dict]:
    """In-place translate string / list[str] / options fields across many docs in one batch."""
    if lang not in SUPPORTED or not docs:
        return docs
    slots: list[tuple[dict, str, int | None, str | None]] = []
    texts: list[str] = []
    for d in docs:
        for f in fields:
            v = d.get(f)
            if isinstance(v, str) and v:
                slots.append((d, f, None, None)); texts.append(v)
            elif isinstance(v, list):
                for i, item in enumerate(v):
                    if isinstance(item, str) and item:
                        slots.append((d, f, i, None)); texts.append(item)
                    elif isinstance(item, dict) and item.get("text"):
                        slots.append((d, f, i, "text")); texts.append(item["text"])
    out = await translate_many(texts, lang)
    for (d, f, i, sub), t in zip(slots, out):
        if i is None:
            d[f] = t
        elif sub is None:
            d[f][i] = t
        else:
            d[f][i] = {**d[f][i], sub: t}
    return docs
