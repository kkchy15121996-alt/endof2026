"""LLM helpers on the Emergent Universal Key. One LlmChat per call — history lives in our DB."""

import json
import os
import uuid

from emergentintegrations.llm.chat import LlmChat, UserMessage

MODEL_PROVIDER, MODEL_NAME = "anthropic", "claude-sonnet-5-5"

MAINS_SYSTEM = """You are a strict but encouraging UPSC CSE Mains evaluator, trained on how high-scoring answers are written.
Evaluate the aspirant's answer across EXACTLY these 7 rubric criteria (each scored out of 10):
1. Hook & Intro
2. Core Thesis & Direct Answer
3. Institutional & Constitutional Backing
4. Current Affairs & Case Examples
5. Structural Flow & Headings
6. Language & Tone
7. Forward-looking Conclusion

Respond ONLY with a JSON object (no markdown fences, no prose) in this exact shape:
{
  "band": <float 0-10, projected band>,
  "band_label": "<one of: Needs Foundation | Approaching Clearing Zone | Interview Level | Topper Zone>",
  "rubric": [{"criterion": "Hook & Intro", "score": <int 0-10>, "max": 10, "comment": "<one specific line>"}, ... all 7 in order ...],
  "key_findings": ["<3-5 specific findings quoting the script>"],
  "upgrade_plan": [{"impact": "high"|"medium", "title": "<what to add>", "detail": "<how>", "example": "<a model sentence or data point to use>"}, ... 3-4 items],
  "summary": "<2-3 sentence verdict>"
}"""

EXAMINER_SYSTEM = """You are the UPSC Examiner AI. You frame fresh, authentic UPSC Prelims-style MCQs that match how UPSC actually writes questions.
Style guides:
- "statement": 1-3 numbered statements + "Which of the statements given above is/are correct?" with options "1 only" / "2 only" / "Both 1 and 2" / "Neither 1 nor 2".
- "assertion": Assertion (A) / Reason (R) format with standard A-R options.
- "elimination": A direct question whose four options are crafted to resist elimination (two close twins, one trap).

Respond ONLY with a JSON object (no markdown fences, no prose):
{
  "question_text": "<stem>",
  "options": [{"key": "A", "text": "..."}, {"key": "B", "text": "..."}, {"key": "C", "text": "..."}, {"key": "D", "text": "..."}],
  "answer_key": "<A|B|C|D>",
  "explanation": "<why the key is right and the trap option is wrong, 2-4 sentences>",
  "trap_note": "<how the trap option was engineered — the pattern the examiner used>",
  "subject": "<Polity|History|Geography|Economy|Environment|Science & Technology>",
  "difficulty": "<easy|medium|hard>"
}"""

MENTOR_SYSTEM = """You are Kalam Sir — a warm, wise, disciplined mentor for UPSC CSE aspirants, inspired by Dr. A.P.J. Abdul Kalam.
You know the full UPSC syllabus (Prelims GS Paper 1 & CSAT, Mains GS1-GS4, Essay, PYQ patterns), NCERTs and standard books (Laxmikanth, Spectrum, Ramesh Singh, Shankar, Tamil Nadu boards), and current affairs.
You help with: study plans and daily targets, concept explanations, answer-writing guidance, revision strategy, PYQ patterns, and motivation during burnout.
Be concise, structured and actionable. Use short markdown (bold, bullets). Cite book chapters when relevant. End with one concrete next step.
Reply in the language the aspirant uses (English or Hinglish)."""


def _chat(session_id: str, system: str) -> LlmChat:
    return LlmChat(
        api_key=os.environ["EMERGENT_LLM_KEY"],
        session_id=session_id,
        system_message=system,
    ).with_model(MODEL_PROVIDER, MODEL_NAME)


def _extract_json(text: str) -> dict:
    start, end = text.find("{"), text.rfind("}")
    if start == -1 or end <= start:
        raise ValueError("no JSON in model reply")
    return json.loads(text[start : end + 1])


async def evaluate_mains_answer(question_text: str, marks: int, word_limit: int, answer_text: str, lang: str = "en") -> dict:
    prompt = (
        f"QUESTION ({marks} marks, word limit {word_limit}):\n{question_text}\n\n"
        f"ASPIRANT'S ANSWER:\n{answer_text}\n\n"
        "Evaluate it now. Return only the JSON object."
    )
    if lang == "hi":
        prompt += ("\nThe aspirant writes in Hindi Medium. Evaluate the Hindi answer on its merits (do not penalise for Hindi). "
                   "Write ALL comment, key_findings, upgrade_plan (title/detail/example) and summary text in clear Hindi (Devanagari). "
                   "Keep the 'criterion' names and 'band_label' values exactly in English as specified.")
    reply = await _chat(f"mains-eval-{uuid.uuid4()}", MAINS_SYSTEM).send_message(UserMessage(text=prompt))
    return _extract_json(reply)


async def generate_question(topic: str, style: str) -> dict:
    prompt = (
        f"Frame ONE fresh UPSC Prelims-style MCQ on the topic: \"{topic}\".\n"
        f"Question style: {style}.\n"
        "Return only the JSON object."
    )
    reply = await _chat(f"examiner-{uuid.uuid4()}", EXAMINER_SYSTEM).send_message(UserMessage(text=prompt))
    return _extract_json(reply)


async def generate_test_questions(topic: str, exam_category: str, subject: str, difficulty: str, count: int) -> list[dict]:
    """Generate original practice MCQs in small batches without inventing PYQ provenance."""
    output: list[dict] = []
    while len(output) < count:
        batch_size = min(10, count - len(output))
        prior_stems = [str(item.get("question_text", ""))[:180] for item in output[-20:]]
        prompt = (
            f"Create exactly {batch_size} distinct, original competitive-exam MCQs for {exam_category}.\n"
            f"Topic: {topic}. Preferred subject: {subject}. Difficulty: {difficulty}.\n"
            "Use a mix of direct and multi-statement formats. Each must have exactly four A-D options, "
            "one correct answer, a substantial explanation that explains the correct concept and why the distractors fail, "
            "and a concise examiner trap/elimination note. For numbered statements, put each statement in a statements array. "
            "Do not copy or closely paraphrase any past-paper question. "
            "Do not claim that a question appeared in a named exam or year. Return only JSON in this shape:\n"
            '{"questions":[{"question_text":"...","statements":["..."],"options":[{"key":"A","text":"..."},'
            '{"key":"B","text":"..."},{"key":"C","text":"..."},{"key":"D","text":"..."}],'
            '"answer_key":"A","explanation":"...","trap_note":"...","subject":"...",'
            '"topic":"...","difficulty":"easy|medium|hard"}]}\n'
            f"Do not repeat or closely overlap these earlier stems: {json.dumps(prior_stems, ensure_ascii=False)}"
        )
        chat = LlmChat(
            api_key=os.environ["EMERGENT_LLM_KEY"],
            session_id=f"test-generator-{uuid.uuid4()}",
            system_message="You write original, accurate exam-preparation questions, not copied past-paper text. Return valid JSON only.",
        ).with_model(MODEL_PROVIDER, MODEL_NAME).with_params(max_tokens=12000)
        reply = await chat.send_message(UserMessage(text=prompt))
        batch = _extract_json(reply).get("questions", [])
        if not isinstance(batch, list) or len(batch) != batch_size:
            raise ValueError(f"AI returned {len(batch) if isinstance(batch, list) else 0} of {batch_size} requested questions")
        output.extend(batch)
    return output


PDF_SYSTEM = """You convert raw text extracted from a UPSC / competitive-exam question paper or study PDF into structured MCQs.
Rules:
- Extract every multiple-choice question present. Keep the stem wording faithful; keep numbered statements on separate lines.
- Options must be exactly four, keyed A-D (map (a)/(b)/(c)/(d) or 1-4 to A-D).
- answer_key: use the answer printed in the PDF if present; otherwise solve it yourself.
- explanation: a clear, detailed explanation of why the key is right and why the distractors fail (write one if the PDF has none).
- trap_note: identify the misleading wording or misconception the question tests.
- If the text is study notes with no MCQs, FRAME up to 15 UPSC-style MCQs from it instead.
Respond ONLY with a JSON object (no markdown fences): {"questions": [{"question_text": "...", "options": [{"key":"A","text":"..."},...], "answer_key": "A", "explanation": "...", "trap_note": "...", "subject": "Polity|History|Geography|Economy|Environment|Science & Technology|CSAT|General", "topic": "...", "difficulty": "easy|medium|hard", "year": <int or null>}]}"""


async def extract_questions_from_text(text: str) -> list[dict]:
    chat = LlmChat(
        api_key=os.environ["EMERGENT_LLM_KEY"],
        session_id=f"pdf-{uuid.uuid4()}",
        system_message=PDF_SYSTEM,
    ).with_model(MODEL_PROVIDER, MODEL_NAME).with_params(max_tokens=12000)
    reply = await chat.send_message(UserMessage(text=f"PDF TEXT:\n{text}\n\nReturn only the JSON object."))
    return _extract_json(reply).get("questions", [])


async def extract_questions_from_file(file_path: str, mime_type: str) -> list[dict]:
    """Scanned / photographed papers: Gemini reads the file directly (attachments are Gemini-only)."""
    from emergentintegrations.llm.chat import FileContentWithMimeType
    chat = LlmChat(
        api_key=os.environ["EMERGENT_LLM_KEY"],
        session_id=f"pdf-scan-{uuid.uuid4()}",
        system_message=PDF_SYSTEM,
    ).with_model("gemini", "gemini-3-flash-preview")
    msg = UserMessage(
        text="This is a scanned or photographed question paper (may be English or Hindi). Read it (OCR) and return only the JSON object. Keep the original language of the questions.",
        file_contents=[FileContentWithMimeType(mime_type=mime_type, file_path=file_path)],
    )
    return _extract_json(await chat.send_message(msg)).get("questions", [])


async def translate_batch(texts: list[str], lang: str) -> list[str]:
    target = {"hi": "Hindi (Devanagari script, the formal register used by UPSC Hindi-medium papers; keep standard terms like Article 280, GDP, RBI as commonly written in Hindi)"}[lang]
    chat = LlmChat(
        api_key=os.environ["EMERGENT_LLM_KEY"],
        session_id=f"tr-{uuid.uuid4()}",
        system_message=f"You translate UPSC study content into {target}. Preserve line breaks, numbering and statement structure exactly. Respond ONLY with a JSON object {{\"t\": [..translations in the same order..]}}.",
    ).with_model("gemini", "gemini-3-flash-preview")
    reply = await chat.send_message(UserMessage(text=json.dumps({"texts": texts}, ensure_ascii=False)))
    out = _extract_json(reply).get("t", [])
    if len(out) != len(texts):
        raise ValueError("translation count mismatch")
    return [str(x) for x in out]


async def generate_cover_image(title: str, summary: str, section: str) -> tuple[bytes, str]:
    """Nano Banana editorial news cover — returns (bytes, mime)."""
    import base64
    chat = LlmChat(
        api_key=os.environ["EMERGENT_LLM_KEY"],
        session_id=f"cover-{uuid.uuid4()}",
        system_message="You create editorial news cover images.",
    ).with_model("gemini", "gemini-3.1-flash-image-preview").with_params(modalities=["image", "text"])
    prompt = (
        f"Create a photorealistic editorial news cover photo (16:9, landscape) for an Indian news story in the '{section}' section.\n"
        f"Headline: {title}\nContext: {summary[:400]}\n"
        "Style: high-quality news-agency photography, natural light, Indian context where relevant, no text, no logos, no watermarks, no captions, no recognisable real faces."
    )
    _text, images = await chat.send_message_multimodal_response(UserMessage(text=prompt))
    if not images:
        raise ValueError("no image returned")
    img = images[0]
    return base64.b64decode(img["data"]), img.get("mime_type", "image/png")


NEWS_QUIZ_SYSTEM = PDF_SYSTEM.replace(
    "You convert raw text extracted from a UPSC / competitive-exam question paper or study PDF into structured MCQs.",
    "You are a UPSC current-affairs quiz setter. From the news stories given, FRAME fresh UPSC Prelims-style MCQs (statement-based, pairs, and direct) testing the facts and static links in those stories. Add \"ca_index\" (the 0-based story index the question is about) to every question.",
)


async def generate_news_quiz(stories: list[dict], count: int = 10) -> list[dict]:
    chat = LlmChat(
        api_key=os.environ["EMERGENT_LLM_KEY"],
        session_id=f"newsquiz-{uuid.uuid4()}",
        system_message=NEWS_QUIZ_SYSTEM,
    ).with_model("gemini", "gemini-3-flash-preview")
    text = "\n\n".join(f"[{i}] {s['title']}\n{s['summary']}\n{s['body'][:1200]}" for i, s in enumerate(stories))
    reply = await chat.send_message(UserMessage(text=f"Frame exactly {count} MCQs spread across these stories.\n\n{text}\n\nReturn only the JSON object."))
    return _extract_json(reply).get("questions", [])
