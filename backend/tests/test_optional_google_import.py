import builtins
import importlib.util
import sys
from pathlib import Path

import pytest


@pytest.mark.asyncio
async def test_llm_chat_imports_and_reports_missing_optional_sdk(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    original_import = builtins.__import__

    def import_without_google(name, globals=None, locals=None, fromlist=(), level=0):
        if name == "google" or name.startswith("google."):
            raise ImportError("Google GenAI intentionally unavailable in this test")
        return original_import(name, globals, locals, fromlist, level)

    monkeypatch.setattr(builtins, "__import__", import_without_google)
    module_name = "chat_without_google_genai"
    module_path = Path(__file__).parents[1] / "emergentintegrations" / "llm" / "chat.py"
    spec = importlib.util.spec_from_file_location(module_name, module_path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    monkeypatch.setitem(sys.modules, module_name, module)

    spec.loader.exec_module(module)

    llm = module.LlmChat.__new__(module.LlmChat)
    with pytest.raises(RuntimeError, match="Google GenAI is unavailable"):
        await llm.send_message(module.UserMessage(text="test"))

    monkeypatch.syspath_prepend(str(module_path.parents[2]))
    import server

    assert server.app is not None
