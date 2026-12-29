import uuid

import pytest

from lib.db import db
from lib.invoices import ensure_order_invoice, gst_amount_paise


def test_gst_amount_rounds_to_paise() -> None:
    assert gst_amount_paise(10001, 18) == 1800
    assert gst_amount_paise(1, 5) == 0


def test_zero_rate_has_no_tax() -> None:
    assert gst_amount_paise(12550, 0) == 0


@pytest.mark.asyncio
async def test_paid_order_invoice_number_is_stable() -> None:
    order_id = f"invoice-test-{uuid.uuid4()}"
    await db.orders.insert_one({
        "order_id": order_id,
        "payment": {"status": "paid"},
        "invoice_prefix": "TEST/",
    })
    try:
        first = await ensure_order_invoice(order_id)
        second = await ensure_order_invoice(order_id)
        assert first is not None
        assert first["number"] == second["number"]
        assert first["number"].startswith("TEST/")
    finally:
        await db.orders.delete_one({"order_id": order_id})
