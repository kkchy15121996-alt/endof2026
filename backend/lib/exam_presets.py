"""Default CBT exam rules. Admin/partner forms may edit every returned rule before saving."""

SECTION_NAMES = ["PART-A", "PART-B", "PART-C", "PART-D"]
EXAM_RULE_PRESETS = {
    "ssc_cgl_chsl": {
        "label": "SSC CGL / CHSL Official Pattern", "exam_template": "SSC_TCS", "duration_mins": 60,
        "timer_mode": "overall", "sectional_timer_enabled": False, "sectional_lock": False,
        "sectional_switching_allowed": True, "sections": SECTION_NAMES, "section_durations": {},
        "marks_correct": 2.0, "marks_wrong": 0.5, "allow_pause_test": True,
    },
    "ibps_sbi_sectional": {
        "label": "IBPS / SBI Banking — Sectional Lock", "exam_template": "BANKING_IBPS", "duration_mins": 80,
        "timer_mode": "sectional", "sectional_timer_enabled": True, "sectional_lock": True,
        "sectional_switching_allowed": False, "sections": SECTION_NAMES,
        "section_durations": {section: 20 for section in SECTION_NAMES},
        "marks_correct": 1.0, "marks_wrong": 0.25, "allow_pause_test": False,
    },
    "rrb_ntpc_group_d": {
        "label": "RRB NTPC / Group-D Official Pattern", "exam_template": "SSC_TCS", "duration_mins": 90,
        "timer_mode": "overall", "sectional_timer_enabled": False, "sectional_lock": False,
        "sectional_switching_allowed": True, "sections": SECTION_NAMES, "section_durations": {},
        "marks_correct": 1.0, "marks_wrong": 0.33, "allow_pause_test": True,
    },
    "upsc_state_custom": {
        "label": "UPSC / State PSC / Custom Practice", "exam_template": "NTA_JEE_NEET", "duration_mins": 120,
        "timer_mode": "overall", "sectional_timer_enabled": False, "sectional_lock": False,
        "sectional_switching_allowed": True, "sections": SECTION_NAMES, "section_durations": {},
        "marks_correct": 2.0, "marks_wrong": 0.66, "allow_pause_test": True,
    },
}
