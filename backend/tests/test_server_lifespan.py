import asyncio
import importlib

import pytest
from fastapi import FastAPI

import server


@pytest.mark.asyncio
async def test_lifespan_logs_startup_failures_and_still_serves(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    async def fail(*_args):
        raise RuntimeError("expected startup failure")

    async def idle():
        await asyncio.Event().wait()

    monkeypatch.setattr(server, "ensure_indexes", fail)
    monkeypatch.setattr(server, "_auto_seed_all", fail)
    monkeypatch.setattr(server, "_guardian_sync_loop", idle)
    monkeypatch.setattr(server, "client", type("Client", (), {"close": lambda self: None})())

    for module_name, function_name in (
        ("routers.notifications", "ensure_defaults"),
        ("lib.auth", "seed_admin"),
        ("lib.orders", "seed_store_samples"),
        ("exam_rules", "ensure_exam_rule_catalog"),
        ("sarkari_sync", "run_sarkari_sync"),
        ("routers.sarkari_result", "refresh_sarkari_result"),
    ):
        module = importlib.import_module(module_name)
        monkeypatch.setattr(module, function_name, fail)

    monkeypatch.setattr(importlib.import_module("lib.notif"), "sync_loop", idle)

    app = FastAPI(lifespan=server.lifespan)
    async with app.router.lifespan_context(app):
        await asyncio.sleep(0)

    assert "Startup warning: expected startup failure" in caplog.text
    assert all(task.done() for task in app.state.startup_tasks)
