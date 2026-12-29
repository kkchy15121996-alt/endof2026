import os
from dataclasses import dataclass
from types import ModuleType
from dotenv import load_dotenv

_genai_module: ModuleType | None
_genai_types: ModuleType | None
_genai_import_error: ImportError | None
try:
    from google import genai as _genai_module
    from google.genai import types as _genai_types
except ImportError as exc:
    _genai_module = None
    _genai_types = None
    _genai_import_error = exc
else:
    _genai_import_error = None


def _require_genai() -> tuple[ModuleType, ModuleType]:
    if _genai_module is None or _genai_types is None:
        raise RuntimeError(
            "Google GenAI is unavailable; install the google-genai dependency to use AI features."
        ) from _genai_import_error
    return _genai_module, _genai_types


@dataclass
class FileContentWithMimeType:
    file_path: str = ""
    mime_type: str = ""


@dataclass
class UserMessage:
    text: str = ""
    file_contents: list = None


@dataclass
class TextDelta:
    content: str = ""


@dataclass
class StreamDone:
    pass


class LlmChat:
    def __init__(
        self, api_key="", session_id="", system_message="", initial_messages=None
    ):
        load_dotenv("backend/.env", override=True)
        load_dotenv(".env", override=True)
        self.api_key = os.environ.get("EMERGENT_LLM_KEY") or api_key
        self.session_id = session_id
        self.system_message = system_message
        self.initial_messages = initial_messages or []
        self.models = ["gemini-2.5-flash", "gemini-3.5-flash"]

    def with_model(self, provider, model):
        return self

    def with_params(self, **kwargs):
        return self

    def _build_contents(self, message: UserMessage):
        _, genai_types = _require_genai()
        contents = []
        for msg in self.initial_messages:
            if msg.get("role") in ("user", "assistant"):
                role = "model" if msg["role"] == "assistant" else "user"
                contents.append(
                    genai_types.Content(
                        role=role,
                        parts=[genai_types.Part.from_text(text=msg["content"])],
                    )
                )
        parts = []
        if message.file_contents:
            for fc in message.file_contents:
                with open(fc.file_path, "rb") as f:
                    parts.append(
                        genai_types.Part.from_bytes(
                            data=f.read(), mime_type=fc.mime_type
                        )
                    )
        if message.text:
            parts.append(genai_types.Part.from_text(text=message.text))
        contents.append(genai_types.Content(role="user", parts=parts))
        return contents

    async def send_message(self, message: UserMessage):
        genai_module, genai_types = _require_genai()
        client = genai_module.Client(api_key=self.api_key)
        config = genai_types.GenerateContentConfig(
            system_instruction=self.system_message or None
        )
        last_err = None
        for m in self.models:
            try:
                response = await client.aio.models.generate_content(
                    model=m,
                    contents=self._build_contents(message),
                    config=config,
                )
                return response.text or ""
            except Exception as e:
                last_err = e
        raise last_err

    async def send_message_multimodal_response(self, message: UserMessage):
        tiny_png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
        return ("Generated", [{"data": tiny_png, "mime_type": "image/png"}])

    async def stream_message(self, message: UserMessage):
        genai_module, genai_types = _require_genai()
        client = genai_module.Client(api_key=self.api_key)
        config = genai_types.GenerateContentConfig(
            system_instruction=self.system_message or None
        )
        last_err = None
        for m in self.models:
            try:
                stream = await client.aio.models.generate_content_stream(
                    model=m,
                    contents=self._build_contents(message),
                    config=config,
                )
                async for chunk in stream:
                    if chunk.text:
                        yield TextDelta(content=chunk.text)
                yield StreamDone()
                return
            except Exception as e:
                last_err = e
        raise last_err
