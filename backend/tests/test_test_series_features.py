from types import SimpleNamespace

import pytest
from pydantic import ValidationError
from fastapi import HTTPException

import lib.site_config as site_config
from lib.channel_demo import channel_demo_storefront
from lib.exam_presets import EXAM_RULE_PRESETS
import seed_pyq_bank
import routers.admin as admin_router
from routers.tests import _resolve_answer_key
from models.content import SiteSettings, TestFilterOption as FilterOptionModel, TestSubmit as SubmitInputModel
from routers.admin import BulkTestImport, BulkTestQuestion, TestGenerationRequest as GenerationRequestModel


class MemoryCollection:
    def __init__(self) -> None:
        self.docs: list[dict] = []

    async def find_one(self, query: dict, _: dict) -> dict | None:
        return next((doc.copy() for doc in self.docs if doc.get("key") == query.get("key")), None)

    async def update_one(self, query: dict, update: dict, upsert: bool) -> None:
        current = await self.find_one(query, {})
        if current is None:
            if not upsert:
                return
            current = {"key": query["key"]}
            self.docs.append(current)
        current.update(update["$set"])

    async def insert_many(self, docs: list[dict]) -> None:
        self.docs.extend(docs)

    async def insert_one(self, doc: dict) -> None:
        self.docs.append(doc)


@pytest.mark.asyncio
async def test_test_ui_config_round_trips_through_site_config(monkeypatch: pytest.MonkeyPatch) -> None:
    settings = MemoryCollection()
    config = MemoryCollection()
    monkeypatch.setattr(site_config, "db", SimpleNamespace(site_settings=settings, site_config=config))
    site = SiteSettings()
    site.test_ui_config.texts["submit_test"] = "Finish paper"
    site.test_ui_config.subject_options.append(FilterOptionModel(value="Custom Subject", label="Custom Display Label"))

    await site_config.save_site_settings(site)
    loaded = await site_config.load_site_settings(SiteSettings())

    assert config.docs[0]["test_ui_config"]["texts"]["submit_test"] == "Finish paper"
    assert loaded.test_ui_config.texts["submit_test"] == "Finish paper"
    assert loaded.test_ui_config.subject_options[-1].label == "Custom Display Label"


@pytest.mark.asyncio
async def test_bulk_test_import_saves_exam_metadata_and_full_question_review(monkeypatch: pytest.MonkeyPatch) -> None:
    questions = MemoryCollection()
    tests = MemoryCollection()
    monkeypatch.setattr(admin_router, "db", SimpleNamespace(questions=questions, tests=tests))
    body = BulkTestImport(
        title="Polity practice",
        subject="Polity",
        exam_category="UPSC CSE (IAS/IPS)",
        kind="sectional",
        difficulty="hard",
        questions=[
            BulkTestQuestion(
                question_text="Which article establishes the Finance Commission?",
                options=[
                    {"key": "A", "text": "Article 280"},
                    {"key": "B", "text": "Article 324"},
                    {"key": "C", "text": "Article 356"},
                    {"key": "D", "text": "Article 368"},
                ],
                answer_key="a",
                heavy_explanation="Article 280 provides for the Finance Commission; the other articles address distinct constitutional subjects.",
                trap_analysis="Avoid confusing the Finance Commission with the Election Commission.",
                topic_tag="Finance Commission",
                pyq_source="Original practice item; no official source attribution.",
                statements=["Article 280 provides for the Finance Commission."],
            )
        ],
    )

    test = await admin_router._store_imported_test(body, "admin-1")

    assert test.exam_category == "UPSC CSE (IAS/IPS)"
    assert test.difficulty == "hard"
    assert test.subjects == ["Polity"]
    assert tests.docs[0]["question_ids"] == [questions.docs[0]["id"]]
    assert questions.docs[0]["answer_key"] == "A"
    assert questions.docs[0]["explanation"].startswith("Article 280")
    assert questions.docs[0]["heavy_explanation"].startswith("Article 280")
    assert questions.docs[0]["trap_note"].startswith("Avoid confusing")
    assert questions.docs[0]["topic"] == "Finance Commission"
    assert questions.docs[0]["pyq_source"].startswith("Original practice")
    assert questions.docs[0]["statements"] == ["Article 280 provides for the Finance Commission."]


@pytest.mark.asyncio
async def test_pyq_bank_seeds_each_category_idempotently(monkeypatch: pytest.MonkeyPatch) -> None:
    class SeedCollection:
        def __init__(self) -> None:
            self.docs: list[dict] = []

        async def find_one(self, query: dict) -> dict | None:
            return next((doc for doc in self.docs if doc.get("id") == query.get("id")), None)

        async def insert_one(self, doc: dict) -> None:
            self.docs.append(doc)

    questions = SeedCollection()
    tests = SeedCollection()
    monkeypatch.setattr(seed_pyq_bank, "db", SimpleNamespace(questions=questions, tests=tests))

    await seed_pyq_bank.main()
    await seed_pyq_bank.main()

    assert len(tests.docs) == 6
    assert len(questions.docs) == 32
    assert {test["exam_category"] for test in tests.docs} == {
        "UPSC CSE (IAS/IPS)",
        "State PCS (RAS/UPPSC/BPSC/MPPSC)",
        "SSC (CGL/CHSL/CPO)",
        "Banking (IBPS/SBI/RBI)",
        "Railways (RRB NTPC/Group D)",
        "Defence (CDS/NDA/AFCAT)",
    }
    assert all(
        question.get("statements") is not None
        and question.get("topic_tag")
        and question.get("heavy_explanation")
        and question.get("trap_analysis")
        and question.get("pyq_source") == seed_pyq_bank.ORIGINAL_SOURCE
        and question.get("year") is None
        for question in questions.docs
    )


@pytest.mark.asyncio
async def test_official_pyq_import_requires_explicit_source_tag(monkeypatch: pytest.MonkeyPatch) -> None:
    questions = MemoryCollection()
    tests = MemoryCollection()
    monkeypatch.setattr(admin_router, "db", SimpleNamespace(questions=questions, tests=tests))
    body = BulkTestImport(
        title="Imported paper",
        kind="pyq",
        questions=[
            BulkTestQuestion(
                question_text="Select the correct constitutional article.",
                options=[
                    {"key": "A", "text": "Article 280"},
                    {"key": "B", "text": "Article 324"},
                    {"key": "C", "text": "Article 356"},
                    {"key": "D", "text": "Article 368"},
                ],
                answer_key="A",
                explanation="Article 280 establishes the Finance Commission; the other options address different subjects.",
            )
        ],
    )

    with pytest.raises(HTTPException) as exc_info:
        await admin_router._store_imported_test(body, "admin-1")
    assert "require pyq_source" in exc_info.value.detail
    assert questions.docs == []
    assert tests.docs == []


@pytest.mark.asyncio
async def test_generated_pack_records_study_window_without_fake_pyq_years(monkeypatch: pytest.MonkeyPatch) -> None:
    questions = MemoryCollection()
    tests = MemoryCollection()
    monkeypatch.setattr(admin_router, "db", SimpleNamespace(questions=questions, tests=tests))

    async def fake_generate(**_: object) -> list[dict]:
        return [
            {
                "question_text": f"Original question {index}: select the correct answer.",
                "options": [
                    {"key": "A", "text": "Correct"},
                    {"key": "B", "text": "Alternative one"},
                    {"key": "C", "text": "Alternative two"},
                    {"key": "D", "text": "Alternative three"},
                ],
                "answer_key": "A",
                "explanation": "The first option is correct because it matches the stated concept; the alternatives do not.",
                "trap_note": "Check the defining condition before selecting a related term.",
                "subject": "Polity",
                "topic": "Constitution",
            }
            for index in range(25)
        ]

    monkeypatch.setattr(admin_router, "generate_test_questions", fake_generate)
    body = GenerationRequestModel(
        topic="Constitution",
        title="Original practice pack",
        year_from=2014,
        year_to=2024,
    )

    draft = await admin_router._generate_test_draft(body)

    assert draft.coverage_year_start == 2014
    assert draft.coverage_year_end == 2024
    assert "not official past-paper questions" in draft.description
    assert all(question.year is None and question.pyq_source and "No year/shift attribution" in question.pyq_source for question in draft.questions)

    published = await admin_router.generate_and_publish_test(body, {"id": "admin-1"})

    assert published.coverage_year_start == 2014
    assert published.coverage_year_end == 2024
    assert published.content_provenance == "original_practice"
    assert tests.docs[0]["question_ids"] == [question["id"] for question in questions.docs]


def test_generated_pack_rejects_reversed_year_range() -> None:
    with pytest.raises(ValidationError):
        GenerationRequestModel(topic="Constitution", title="Original practice pack", year_from=2025, year_to=2011)


def test_test_submit_rejects_elapsed_time_outside_supported_range() -> None:
    with pytest.raises(ValidationError):
        SubmitInputModel(answers={}, time_taken_seconds=36_001)


def test_official_exam_presets_and_channel_demo_are_populated() -> None:
    demo = channel_demo_storefront()

    assert set(EXAM_RULE_PRESETS) == {
        "ssc_cgl_chsl",
        "ibps_sbi_sectional",
        "rrb_ntpc_group_d",
        "upsc_state_custom",
    }
    assert EXAM_RULE_PRESETS["ibps_sbi_sectional"]["sectional_lock"] is True
    assert demo["creator"]["followers"] == 124800
    assert demo["creator"]["views"] == 1800000
    assert len(demo["reels"]) == 8
    assert len(demo["tests"]) == 32
    assert {folder["name"] for folder in demo["folders"]} == {"Quant", "Reasoning", "English", "GS"}
    assert len(demo["batches"]) == 4
    assert len(demo["articles"]) == 3


def test_shuffled_answer_selection_is_resolved_to_original_option_key() -> None:
    assert _resolve_answer_key("A", {"A": "C", "B": "A", "C": "D", "D": "B"}) == "C"
    assert _resolve_answer_key("D", {}) == "D"
    assert _resolve_answer_key(None, {}) is None
