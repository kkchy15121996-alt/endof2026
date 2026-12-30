"""Store, checkout, delivery and order models — mirrored in frontend/src/lib/types.ts (store section)."""

import uuid
from datetime import datetime, timezone

from pydantic import BaseModel, Field


def _uuid() -> str:
    return str(uuid.uuid4())


def _now() -> datetime:
    return datetime.now(timezone.utc)


class Product(BaseModel):
    """A physical item that is delivered: books, printed notes, kits."""
    id: str = Field(default_factory=_uuid)
    title: str
    subtitle: str = ""
    description: str = ""
    kind: str = "book"  # book | notes | kit
    price: float = 0
    mrp: float = 0
    image_url: str = ""
    weight_grams: int = 500
    published: bool = True
    created_at: datetime = Field(default_factory=_now)


class Address(BaseModel):
    name: str
    phone: str
    line1: str
    line2: str = ""
    city: str
    state: str
    pincode: str


class CartItemIn(BaseModel):
    product_id: str
    qty: int = 1


class QuoteIn(BaseModel):
    items: list[CartItemIn] = []
    course_id: str = ""  # a course that ships a printed kit
    state: str = ""
    pincode: str = ""
    coins_to_apply: int = Field(default=0, ge=0, le=1000000)


class OrderLine(BaseModel):
    kind: str  # product | course
    ref_id: str
    title: str
    qty: int
    unit_price: float
    amount: float


class PayMethod(BaseModel):
    key: str  # razorpay | upi_qr | cod
    label: str
    available: bool
    note: str = ""


class QuoteOut(BaseModel):
    lines: list[OrderLine]
    subtotal: float
    gst_amount: float = 0
    delivery_fee: float
    delivery_label: str
    cod_fee: float
    total: float
    coin_discount: float = 0
    needs_shipping: bool
    serviceable: bool
    serviceable_message: str = ""
    methods: list[PayMethod]
    states: list[str]


class OrderIn(QuoteIn):
    address: Address
    payment_method: str


class OrderPayment(BaseModel):
    method: str
    status: str  # pending | awaiting_review | paid | cod_pending | rejected | expired | failed
    demo: bool = False
    utr: str = ""
    customer_utr: str = ""
    reject_reason: str = ""


class OrderOut(BaseModel):
    order_id: str
    customer_name: str
    email: str = ""
    lines: list[OrderLine]
    subtotal: float
    gst_amount: float = 0
    coin_discount: float = 0
    coins_used: int = 0
    delivery_fee: float
    cod_fee: float
    total: float
    address: Address
    needs_shipping: bool
    payment: OrderPayment
    shipping_status: str
    carrier: str = ""
    awb: str = ""
    created_at: datetime


class RazorpayOpen(BaseModel):
    key_id: str
    order_id: str
    amount: int  # paise
    name: str
    prefill_name: str = ""
    prefill_email: str = ""
    prefill_contact: str = ""


class UpiQr(BaseModel):
    order_id: str
    amount: float
    vpa: str
    merchant_name: str
    upi_uri: str
    qr_png: str
    expires_at: float  # epoch seconds
    time_to_pay_mins: int
    verification_mode: str
    deep_links: dict[str, str]


class PlaceOrderOut(BaseModel):
    order: OrderOut
    razorpay: RazorpayOpen | None = None
    upi: UpiQr | None = None
    demo: bool = False


class RazorpayVerifyIn(BaseModel):
    razorpay_order_id: str
    razorpay_payment_id: str
    razorpay_signature: str


class UtrIn(BaseModel):
    utr: str


class TrackStep(BaseModel):
    key: str
    label: str
    done: bool
    current: bool


class TimelineEvent(BaseModel):
    status: str
    timestamp: str
    description: str


class TrackingOut(BaseModel):
    order_id: str
    customer_name: str
    total: float
    lines: list[OrderLine]
    needs_shipping: bool
    payment: OrderPayment
    status: str
    carrier: str = ""
    carrier_name: str = ""
    awb: str = ""
    tracking_url: str = ""
    rider_name: str = ""
    rider_phone: str = ""
    hyperlocal: bool = False
    steps: list[TrackStep]
    timeline: list[TimelineEvent]
    returns: dict


class ShipStatusIn(BaseModel):
    status: str
    carrier: str = ""
    awb: str = ""
    tracking_url: str = ""
    note: str = ""


class ReviewIn(BaseModel):
    utr: str = ""
    reason: str = ""
