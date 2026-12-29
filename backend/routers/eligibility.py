"""Student exam profiles and configurable exam age/attempt rules."""

from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator

from exam_rules import CATEGORY_RELAXATION_BASELINE, ensure_exam_rule_catalog, seed_rule_catalog
from lib.auth import require_admin, require_user
from lib.db import db

router = APIRouter()
admin_router = APIRouter(prefix="/admin")


class ExamProfile(BaseModel):
    dob: str = ""
    category: Literal["General / UR", "EWS", "OBC", "SC", "ST", "PwD"] = "General / UR"
    gender: Literal["Female", "Male", "Other", "Prefer not to say"] = "Prefer not to say"
    qualification: Literal["10th", "12th", "Graduate", "Post-Graduate"] = "10th"
    home_state: str = ""
    target_exams: list[str] = Field(default_factory=list, max_length=100)
    used_attempts: dict[str, int] = Field(default_factory=dict)

    @field_validator("dob")
    @classmethod
    def validate_dob(cls, value: str) -> str:
        if not value:
            return value
        try:
            parsed = date.fromisoformat(value)
        except ValueError as exc:
            raise ValueError("DOB must be a valid YYYY-MM-DD date") from exc
        if parsed > date.today() or parsed < date(1900, 1, 1):
            raise ValueError("DOB must be between 1900 and today")
        return value

    @field_validator("home_state")
    @classmethod
    def trim_home_state(cls, value: str) -> str:
        return value.strip()[:100]

    @field_validator("target_exams")
    @classmethod
    def clean_targets(cls, values: list[str]) -> list[str]:
        return list(dict.fromkeys(value.strip()[:100] for value in values if value.strip()))[:30]

    @field_validator("used_attempts")
    @classmethod
    def validate_attempts(cls, values: dict[str, int]) -> dict[str, int]:
        if any(value < 0 or value > 100 for value in values.values()):
            raise ValueError("Used attempts must be between 0 and 100")
        return {key.strip()[:100]: value for key, value in values.items() if key.strip()}


class ExamRule(BaseModel):
    id: str = Field(min_length=1, max_length=80)
    name: str = Field(min_length=1, max_length=100)
    exam_group: str = Field(default="", max_length=100)
    match_terms: list[str] = Field(default_factory=list, max_length=20)
    min_age: int | None = Field(default=None, ge=0, le=100)
    max_age: int | None = Field(default=None, ge=0, le=100)
    qualification: str = Field(default="", max_length=30)
    age_cutoff_date: str = ""
    cutoff_month_day: str = ""
    cutoff_rule: str = Field(default="", max_length=250)
    category_relaxation_years: dict[str, int] = Field(default_factory=dict)
    category_max_age: dict[str, int] = Field(default_factory=dict)
    max_attempts: dict[str, int | None] = Field(default_factory=dict)
    official_reference_url: str = Field(default="", max_length=1000)
    official_cycle: str = Field(default="", max_length=80)
    verified: bool = False
    verification_notes: str = Field(default="", max_length=1000)


class EligibilityRules(BaseModel):
    default_relaxation_years: dict[str, int] = Field(default_factory=dict)
    exams: list[ExamRule] = Field(default_factory=list, max_length=100)


def _default_rules() -> dict:
    return EligibilityRules(
        default_relaxation_years=CATEGORY_RELAXATION_BASELINE,
        exams=seed_rule_catalog(),
    ).model_dump()


async def _get_rules() -> dict:
    await ensure_exam_rule_catalog()
    saved = await db.app_settings.find_one({"_id": "exam_eligibility_defaults"}, {"_id": 0})
    rules = [ExamRule(**doc) for doc in await db.exam_rules.find({}, {"_id": 0}).sort([("exam_group", 1), ("name", 1)]).to_list(200)]
    try:
        return EligibilityRules(
            default_relaxation_years=(saved or {}).get("default_relaxation_years", CATEGORY_RELAXATION_BASELINE),
            exams=rules,
        ).model_dump()
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Saved official exam rules are invalid") from exc


@router.get("/exam-profile")
async def get_exam_profile(user: dict = Depends(require_user)):
    try:
        profile = ExamProfile(**user.get("exam_profile", {}))
    except Exception as exc:
        raise HTTPException(status_code=500, detail="Saved exam profile is invalid") from exc
    return profile.model_dump()


@router.put("/exam-profile")
async def save_exam_profile(body: ExamProfile, user: dict = Depends(require_user)):
    await db.users.update_one({"id": user["id"]}, {"$set": {"exam_profile": body.model_dump()}})
    return body.model_dump()


@router.get("/exam-eligibility/rules")
async def public_rules():
    return await _get_rules()


@admin_router.get("/exam-eligibility/rules")
async def admin_get_rules(_: dict = Depends(require_admin)):
    return await _get_rules()


@admin_router.put("/exam-eligibility/rules")
async def admin_save_rules(body: EligibilityRules, _: dict = Depends(require_admin)):
    ids = [rule.id for rule in body.exams]
    if len(ids) != len(set(ids)):
        raise HTTPException(status_code=422, detail="Exam rule IDs must be unique")
    for category, years in body.default_relaxation_years.items():
        if years < 0 or years > 100:
            raise HTTPException(status_code=422, detail=f"Invalid age relaxation for {category}")
    for rule in body.exams:
        if rule.age_cutoff_date:
            try:
                date.fromisoformat(rule.age_cutoff_date)
            except ValueError as exc:
                raise HTTPException(status_code=422, detail=f"Invalid cutoff date for {rule.name}") from exc
        if rule.cutoff_month_day:
            try:
                month, day = (int(part) for part in rule.cutoff_month_day.split("-", maxsplit=1))
                date(2000, month, day)
            except (ValueError, TypeError) as exc:
                raise HTTPException(status_code=422, detail=f"Invalid annual cutoff for {rule.name}") from exc
        if rule.min_age is not None and rule.max_age is not None and rule.min_age > rule.max_age:
            raise HTTPException(status_code=422, detail=f"Minimum age exceeds maximum age for {rule.name}")
        if any(value < 0 or value > 100 for value in rule.category_relaxation_years.values()):
            raise HTTPException(status_code=422, detail=f"Invalid category relaxation for {rule.name}")
        if any(value < 0 or value > 100 for value in rule.category_max_age.values()):
            raise HTTPException(status_code=422, detail=f"Invalid category maximum age for {rule.name}")
        if any(value is not None and (value < 0 or value > 100) for value in rule.max_attempts.values()):
            raise HTTPException(status_code=422, detail=f"Invalid attempt limit for {rule.name}")
        if rule.official_reference_url and not rule.official_reference_url.startswith("https://"):
            raise HTTPException(status_code=422, detail=f"Official reference must be an HTTPS URL for {rule.name}")
        if rule.verified and (not rule.official_reference_url or not rule.official_cycle):
            raise HTTPException(status_code=422, detail=f"Verified rules need an official reference URL and cycle for {rule.name}")
    await db.app_settings.update_one(
        {"_id": "exam_eligibility_defaults"},
        {"$set": {"default_relaxation_years": body.default_relaxation_years}},
        upsert=True,
    )
    ids = []
    for rule in body.exams:
        normalized = rule.model_dump()
        ids.append(rule.id)
        await db.exam_rules.update_one({"id": rule.id}, {"$set": normalized}, upsert=True)
    await db.exam_rules.delete_many({"id": {"$nin": ids}})
    return await _get_rules()
