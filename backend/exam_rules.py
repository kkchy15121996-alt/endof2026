"""Exam catalog and idempotent seed records for official-rule verification."""

import re
from typing import Any

from lib.db import db


EXAM_CATALOG: tuple[tuple[str, tuple[tuple[str, tuple[str, ...]], ...]], ...] = (
    ("Civil Services & State PCS", (
        ("UPSC CSE (IAS/IPS/IFS)", ("UPSC CSE", "Civil Services Examination", "IAS", "IPS", "IFS")),
        ("UPSC CAPF (AC)", ("CAPF Assistant Commandant", "CAPF AC")),
        ("UPSC CMS", ("Combined Medical Services", "CMS")),
        ("UPSC ESE", ("Engineering Services Examination", "ESE")),
        ("RPSC RAS (Rajasthan)", ("RPSC RAS", "Rajasthan Administrative Service")),
        ("UPPSC PCS", ("UPPSC PCS", "Combined State/Upper Subordinate Services")),
        ("BPSC (Bihar)", ("BPSC", "Bihar Public Service Commission")),
        ("MPPSC (Madhya Pradesh)", ("MPPSC", "Madhya Pradesh Public Service Commission")),
        ("HPSC HCS", ("HPSC HCS", "Haryana Civil Services")),
        ("UKPSC", ("UKPSC", "Uttarakhand Public Service Commission")),
        ("WBCS", ("West Bengal Civil Service", "WBCS")),
        ("MPSC", ("Maharashtra Public Service Commission", "MPSC")),
        ("GPSC", ("Gujarat Public Service Commission", "GPSC")),
        ("TNPSC", ("Tamil Nadu Public Service Commission", "TNPSC")),
        ("KPSC", ("Karnataka Public Service Commission", "KPSC")),
    )),
    ("SSC & Central Govt", (
        ("SSC CGL", ("Combined Graduate Level",)),
        ("SSC CHSL", ("Combined Higher Secondary Level",)),
        ("SSC MTS", ("Multi Tasking Staff",)),
        ("SSC CPO", ("Central Police Organisation",)),
        ("SSC GD Constable", ("Constable GD",)),
        ("SSC JE", ("Junior Engineer",)),
        ("SSC Stenographer", ("Stenographer Grade C", "Stenographer Grade D")),
        ("IB ACIO", ("Intelligence Bureau ACIO", "Assistant Central Intelligence Officer")),
    )),
    ("Banking & Insurance", (
        ("IBPS PO", ("IBPS Probationary Officer", "CRP PO")),
        ("IBPS Clerk", ("IBPS Customer Service Associate", "CRP Clerk")),
        ("IBPS RRB PO/Clerk", ("IBPS RRB Officer Scale", "IBPS RRB Office Assistant")),
        ("SBI PO", ("State Bank of India Probationary Officer",)),
        ("SBI Clerk", ("SBI Junior Associate",)),
        ("RBI Grade B", ("Reserve Bank Grade B",)),
        ("RBI Assistant", ("Reserve Bank Assistant",)),
        ("NABARD Grade A", ("NABARD Assistant Manager",)),
        ("LIC AAO / ADO", ("LIC Assistant Administrative Officer", "LIC Apprentice Development Officer")),
        ("NIACL AO", ("New India Assurance Administrative Officer",)),
    )),
    ("Railways (RRB)", (
        ("RRB NTPC (Graduate & Undergraduate)", ("Railway NTPC",)),
        ("RRB Group D", ("Railway Group D",)),
        ("RRB ALP", ("Assistant Loco Pilot",)),
        ("RRB Technician", ("Railway Technician",)),
        ("RRB JE", ("Railway Junior Engineer",)),
        ("RPF SI / Constable", ("Railway Protection Force",)),
    )),
    ("Defence & Paramilitary", (
        ("UPSC CDS", ("Combined Defence Services",)),
        ("UPSC NDA", ("National Defence Academy",)),
        ("AFCAT", ("Air Force Common Admission Test",)),
        ("Indian Coast Guard", ("Coast Guard Navik", "Coast Guard Assistant Commandant")),
        ("Agniveer (Army/Navy/Airforce)", ("Agniveer",)),
    )),
    ("Teaching & Research", (
        ("CTET", ("Central Teacher Eligibility Test",)),
        ("UGC NET / JRF", ("UGC NET", "National Eligibility Test")),
        ("KVS (PRT/TGT/PGT)", ("Kendriya Vidyalaya Sangathan",)),
        ("NVS", ("Navodaya Vidyalaya Samiti",)),
        ("DSSSB", ("Delhi Subordinate Services Selection Board",)),
        ("REET / State TET", ("REET", "State Teacher Eligibility Test")),
    )),
    ("Management & PSU Entrance", (
        ("CAT (IIM)", ("Common Admission Test",)),
        ("XAT", ("Xavier Aptitude Test",)),
        ("CMAT", ("Common Management Admission Test",)),
        ("MAT", ("Management Aptitude Test",)),
        ("GATE (PSU Recruitment)", ("Graduate Aptitude Test in Engineering",)),
        ("CUET PG", ("Common University Entrance Test PG",)),
    )),
)

CATEGORY_RELAXATION_BASELINE = {
    "General / UR": 0, "EWS": 0, "OBC": 3, "SC": 5, "ST": 5, "PwD": 10,
}


def _rule_id(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def seed_rule_catalog() -> list[dict[str, Any]]:
    return [
        {
            "id": _rule_id(name),
            "name": name,
            "exam_group": group,
            "match_terms": list(dict.fromkeys((name, *aliases))),
            "min_age": None,
            "max_age": None,
            "qualification": "",
            "age_cutoff_date": "",
            "cutoff_month_day": "",
            "cutoff_rule": "",
            "category_relaxation_years": {},
            "category_max_age": {},
            "max_attempts": {},
            "official_reference_url": "",
            "official_cycle": "",
            "verified": False,
            "verification_notes": "Verify this exam's current official notification before entering or marking rules as official.",
        }
        for group, exams in EXAM_CATALOG
        for name, aliases in exams
    ]


def _complete_rule(rule: dict[str, Any]) -> dict[str, Any]:
    catalog = {item["id"]: item for item in seed_rule_catalog()}
    name = str(rule.get("name") or "Custom exam")
    defaults = catalog.get(rule.get("id"), {
        "id": rule.get("id") or _rule_id(name),
        "name": name,
        "exam_group": "Other",
        "match_terms": [name],
        "min_age": None,
        "max_age": None,
        "qualification": "",
        "age_cutoff_date": "",
        "cutoff_month_day": "",
        "cutoff_rule": "",
        "category_relaxation_years": {},
        "category_max_age": {},
        "max_attempts": {},
        "official_reference_url": "",
        "official_cycle": "",
        "verified": False,
        "verification_notes": "Verify this exam's current official notification before entering or marking rules as official.",
    })
    completed = {**defaults, **{key: value for key, value in rule.items() if key != "_id"}}
    if completed.get("verified") and not (completed.get("official_reference_url") and completed.get("official_cycle")):
        completed["verified"] = False
    return completed


async def ensure_exam_rule_catalog() -> None:
    legacy = await db.app_settings.find_one({"_id": "exam_eligibility_rules"}, {"_id": 0})
    if legacy:
        for rule in legacy.get("exams", []):
            if rule.get("id") and rule.get("name"):
                await db.exam_rules.update_one({"id": rule["id"]}, {"$setOnInsert": _complete_rule(rule)}, upsert=True)
        if "default_relaxation_years" in legacy:
            await db.app_settings.update_one(
                {"_id": "exam_eligibility_defaults"},
                {"$setOnInsert": {"default_relaxation_years": legacy["default_relaxation_years"]}},
                upsert=True,
            )
    existing_rules = await db.exam_rules.find({}, {"_id": 0}).to_list(200)
    for rule in existing_rules:
        await db.exam_rules.update_one({"id": rule["id"]}, {"$set": _complete_rule(rule)})
    for rule in seed_rule_catalog():
        await db.exam_rules.update_one({"id": rule["id"]}, {"$setOnInsert": rule}, upsert=True)
    await db.app_settings.update_one(
        {"_id": "exam_eligibility_defaults"},
        {"$setOnInsert": {"default_relaxation_years": CATEGORY_RELAXATION_BASELINE}},
        upsert=True,
    )
