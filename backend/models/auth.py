"""Auth models — mirror in frontend/src/lib/types.ts (UserOut)."""

from datetime import datetime

from pydantic import BaseModel, EmailStr


class UserCreate(BaseModel):
    name: str
    email: EmailStr
    password: str
    student_referral_code: str = ""


class UserLogin(BaseModel):
    email: EmailStr
    password: str


class PasswordChange(BaseModel):
    current_password: str
    new_password: str


class ForgotPassword(BaseModel):
    email: EmailStr


class ResetPassword(BaseModel):
    token: str
    new_password: str


class UserOut(BaseModel):
    id: str
    name: str
    email: str
    streak_count: int = 0
    streak_last: str | None = None
    xp: int = 0
    role: str = "student"  # student | admin | partner
    portal_role: str | None = None
    demo_role: str | None = None
    is_admin: bool = False
    created_at: datetime


class AuthResponse(BaseModel):
    token: str
    user: UserOut
