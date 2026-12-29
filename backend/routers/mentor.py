"""AI Mentor chat (Kalam Sir): SSE streaming, history persisted per user."""

import json
import os
import uuid

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from emergentintegrations.llm.chat import LlmChat, StreamDone, TextDelta, UserMessage

from lib.access import require_ai_quota
from lib.activity import record_activity
from lib.ai import MENTOR_SYSTEM
from lib.auth import require_user
from lib.db import db
from models.content import MentorChatRequest, MentorMessage

router = APIRouter(prefix="/mentor")


@router.get("/history", response_model=list[MentorMessage])
async def history(user: dict = Depends(require_user)):
    docs = await db.mentor_messages.find({"user_id": user["id"]}).sort("created_at", -1).to_list(50)
    return [MentorMessage(**d) for d in reversed(docs)]


@router.post("/chat")
async def chat(input: MentorChatRequest, user: dict = Depends(require_user)):
    user_id = user["id"]
    await require_ai_quota(user, "mentor")
    history_docs = await db.mentor_messages.find({"user_id": user_id}).sort("created_at", -1).to_list(20)
    history = [{"role": d["role"], "content": d["content"]} for d in reversed(history_docs)]
    await db.mentor_messages.insert_one({
        "id": str(uuid.uuid4()), "user_id": user_id, "role": "user",
        "content": input.message, "created_at": __import__("datetime").datetime.now(__import__("datetime").timezone.utc),
    })
    await record_activity(user_id, "ai_mentor_used", "/ai-mentor", {"characters": len(input.message)})

    site = await db.site_settings.find_one({"key": "main"}, {"mentor_name": 1, "brand_name": 1}) or {}
    name = (site.get("mentor_name") or "Kalam Sir")[:40]
    system = MENTOR_SYSTEM.replace("You are Kalam Sir", f"You are {name}", 1) + ("\nThe aspirant uses Hindi Medium mode: ALWAYS reply in clear Hindi (Devanagari)." if input.lang == "hi" else "")
    llm = LlmChat(
        api_key=os.environ["EMERGENT_LLM_KEY"],
        session_id=f"mentor-{user_id}",
        system_message=system,
        initial_messages=[{"role": "system", "content": system}, *history],
    ).with_model("anthropic", "claude-sonnet-5-5")

    async def events():
        reply: list[str] = []
        try:
            async for ev in llm.stream_message(UserMessage(text=input.message)):
                if isinstance(ev, TextDelta):
                    reply.append(ev.content)
                    yield f"data: {json.dumps({'delta': ev.content})}\n\n"
                elif isinstance(ev, StreamDone):
                    break
            await db.mentor_messages.insert_one({
                "id": str(uuid.uuid4()), "user_id": user_id, "role": "assistant",
                "content": "".join(reply), "created_at": __import__("datetime").datetime.now(__import__("datetime").timezone.utc),
            })
            yield f"data: {json.dumps({'done': True})}\n\n"
        except Exception as exc:  # never end the stream silently
            yield f"data: {json.dumps({'error': str(exc)})}\n\n"

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
