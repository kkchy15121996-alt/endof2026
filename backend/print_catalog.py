import re
from copy import deepcopy


_CATALOG_SEEDS = [
    (
        "Document Printing",
        "FileText",
        "page",
        0.26,
        [
            "PDF Printing",
            "Notes & Study Material Printing",
            "Project Report Printing",
            "Dissertation & Thesis Printing",
            "Spiral Bound Documents",
            "Bulk Document Printing",
            "Legal & Office Printing",
            "Question Bank & Worksheets",
            "Color Document Printing",
            "B&W Economy Printing",
            "Training Manual Printing",
            "Workshop Handouts",
            "Conference Booklet Printing",
            "Resume & Portfolio Printing",
        ],
    ),
    (
        "Book Printing",
        "BookOpen",
        "page",
        0.40,
        [
            "Paperback Book Printing",
            "Hardcover Book Printing",
            "Short-Run Book Printing",
            "Print-on-Demand (1+ Copy)",
            "Self-Published Author Books",
            "Competitive Exam Guidebooks",
            "School Textbooks (White-Label)",
            "Coaching Institute Modules",
            "Novel & Fiction Printing",
            "Poetry & Literature Books",
            "Children's Illustrated Books",
            "Comic & Graphic Books",
            "Religious & Spiritual Books",
            "Biography & Memoir Printing",
            "Reference & Law Books",
            "Medical & Engineering Books",
            "Workbook & Practice Sets",
            "Pocket Handbook Printing",
            "Spiral Reference Books",
        ],
    ),
    (
        "Academic Printing",
        "GraduationCap",
        "page",
        0.35,
        [
            "OMR Answer Sheets",
            "Exam Question Papers (Sealed)",
            "School Diaries & Planners",
            "Lab Manuals & Practical Journals",
        ],
    ),
    (
        "Cards & Stationery",
        "IdCard",
        "item",
        5.00,
        [
            "Merit & Course Certificates",
            "PVC Student & Staff ID Cards",
            "Admit Cards & Hall Tickets",
            "Business & Visiting Cards",
            "Custom Letterheads & Envelopes",
            "Custom Branded Notebooks (Copies)",
        ],
    ),
    (
        "Marketing Materials",
        "Megaphone",
        "item",
        8.00,
        [
            "Coaching Flyers & Pamphlets",
            "Tri-Fold Brochures & Prospectus",
            "Standees & Roll-Up Banners",
            "Stickers, Holograms & Book Labels",
        ],
    ),
    (
        "Posters & Art",
        "Image",
        "item",
        25.00,
        [
            "Educational Wall Charts & Maps",
            "Motivational & Formula Posters",
            "Framed & Canvas Prints",
        ],
    ),
    (
        "Personalised Gifts",
        "Gift",
        "item",
        75.00,
        [
            "Custom Printed Mugs",
            "Photo Calendars",
            "Custom T-Shirts & Batch Hoodies",
            "Lanyards & Event Neck Tags",
            "Metal / Acrylic Lapel Badges",
        ],
    ),
]


def _slug(value: str) -> str:
    return re.sub(r"-+", "-", re.sub(r"[^a-z0-9]+", "-", value.lower())).strip("-")


def default_print_catalog() -> dict:
    categories = []
    for category_name, icon, rate_unit, base_rate, service_names in _CATALOG_SEEDS:
        category_slug = _slug(category_name)
        services = []
        for service_name in service_names:
            service_slug = _slug(service_name)
            rate_label = f"₹{base_rate:g} per {'page' if rate_unit == 'page' else 'item'}"
            services.append(
                {
                    "id": service_slug,
                    "slug": service_slug,
                    "name": service_name,
                    "icon": icon,
                    "thumbnail_url": "",
                    "rate_unit": rate_unit,
                    "base_rate": base_rate,
                    "bw_per_page": base_rate if rate_unit == "page" else 0,
                    "colour_per_page": round(base_rate * 3.5, 2) if rate_unit == "page" else 0,
                    "tag": f"From {rate_label}",
                    "active": True,
                }
            )
        categories.append(
            {
                "id": category_slug,
                "slug": category_slug,
                "name": category_name,
                "icon": icon,
                "thumbnail_url": "",
                "tag": f"From ₹{base_rate:g}/{'page' if rate_unit == 'page' else 'item'}",
                "active": True,
                "services": services,
            }
        )
    return {"categories": categories}


PRINT_CATALOG_DEFAULTS = default_print_catalog()


def clone_print_catalog() -> dict:
    return deepcopy(PRINT_CATALOG_DEFAULTS)
