"""Billing + exam-alert models — mirrored in frontend/src/lib/types.ts."""

from datetime import datetime

from pydantic import BaseModel, Field

from models.content import BoardPost


class BillingConfig(BaseModel):
    enabled: bool
    key_id: str = ""  # Razorpay Key ID is publishable; the secret never leaves the server
    mode: str = ""  # test | live (admin switch) | "" when Razorpay is turned off
    demo: bool = False  # test mode on the dummy key: simulated payment, no money moves
    webhook: bool = False  # webhook secret present


class CheckoutIn(BaseModel):
    course_id: str
    coins_to_apply: int = Field(default=0, ge=0, le=1000000)
    checkout_id: str = Field(default="", max_length=120)


class CheckoutOut(BaseModel):
    mode: str  # order | subscription | demo | coins
    key_id: str
    order_id: str = ""
    subscription_id: str = ""
    amount: int  # paise, from the server catalog
    currency: str = "INR"
    name: str
    description: str
    prefill_name: str = ""
    prefill_email: str = ""
    original_amount: int = 0
    coins_used: int = 0
    coin_discount_paise: int = 0


class DemoConfirmIn(BaseModel):
    order_id: str


class VerifyIn(BaseModel):
    razorpay_payment_id: str
    razorpay_signature: str
    razorpay_order_id: str = ""
    razorpay_subscription_id: str = ""


class EntitlementOut(BaseModel):
    course_id: str
    course_title: str
    kind: str  # course | subscription
    active: bool
    cancelled: bool = False
    expires_at: datetime | None = None


class AiUsage(BaseModel):
    mains_used: int
    mains_limit: int
    mentor_used: int
    mentor_limit: int


class MyAccess(BaseModel):
    premium: bool
    course_ids: list[str]
    entitlements: list[EntitlementOut]
    usage: AiUsage


class CourseContents(BaseModel):
    course_id: str
    unlocked: bool
    materials: list[dict] = Field(default_factory=list)  # Material dumps (locked ones stripped)
    tests: list[dict] = Field(default_factory=list)  # TestSeriesOut dumps


class AlertPrefs(BaseModel):
    exams: list[str]
    email_alerts: bool
    phone: str = ""  # masked
    phone_verified: bool = False
    available_exams: list[str]
    sms_enabled: bool


class AlertPrefsIn(BaseModel):
    exams: list[str]
    email_alerts: bool = True


class AlertItem(BaseModel):
    post: BoardPost
    board_slug: str
    unread: bool


class AlertFeed(BaseModel):
    unread: int
    items: list[AlertItem]


class OtpRequest(BaseModel):
    mobile: str


class OtpVerify(BaseModel):
    mobile: str
    otp: str
