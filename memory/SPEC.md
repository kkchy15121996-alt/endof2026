# KalamRobot — UPSC AI Prep (SPEC)

Combines superkalam.com (UI: light sky palette, Lora serif headings, daily targets/streaks, AI mentor, mains evaluation) with examrobot.com functions (PYQ practice with explanations + trap notes + community stats, priority current affairs, reinforcement test series with palette, AI examiner/question generator).

## Stack
FastAPI (`/api` via api_router, routers in backend/routers) + MongoDB; React 19 + Vite + Tailwind v4 + shadcn. AI = Emergent Universal Key, model anthropic/claude-sonnet-5-5 (backend/lib/ai.py).

## Auth
Email + password, pbkdf2 hash, httpOnly cookie `kr_session` (30 days). Routes: POST /api/auth/signup|login|logout, GET /api/auth/me. Single role (aspirant). Demo user seeded (see test_credentials.md).
Public (no login): landing, current-affairs list/detail, PYQ question fetch, tests catalog/paper, mains question list. Login needed: attempts, CA mark-read, test submit, mains evaluate, examiner generate, mentor, dashboard.

## Routes (frontend)
/ landing · /login · /dashboard (auth-gated) · /current-affairs · /pyq-practice · /test-series · /test-series/:testId · /mains-evaluator · /ai-examiner · /ai-mentor

## API
- GET /api/current-affairs?priority= · GET /api/current-affairs/{id} (article + linked MCQs) · POST /api/current-affairs/{id}/read
- GET /api/questions?kind=&subject=&year= · GET /api/questions/next?subject=&year=&difficulty= (unseen first) · POST /api/questions/{id}/attempt {selected} → verdict, explanation, trap_note, community %, xp
- POST /api/examiner/generate {topic, style: statement|assertion|elimination} (AI) · GET /api/examiner/my-questions
- GET /api/tests · GET /api/tests/{id} · POST /api/tests/{id}/submit {answers:{qid:key}} (+2 / −0.66) · GET /api/tests/my-attempts
- GET /api/mains/questions · GET /api/mains/today · POST /api/mains/questions/{id}/submit {answer_text ≥30 words} (AI 7-point rubric) · GET /api/mains/my-answers
- GET /api/mentor/history · POST /api/mentor/chat {message} (SSE stream: data:{delta}|{done}|{error})
- GET /api/dashboard → user, days_to_exam (Prelims 2026-05-24), targets (ca/mcq/mains), weekly (7 days), subjects accuracy

## Data (collections)
users, sessions, current_affairs, questions (kind pyq|ca|ai), attempts, tests, test_attempts, mains_questions, mains_answers, ca_reads, mentor_messages.

## Seed (backend/seed.py, idempotent, insert-if-empty)
- 46 questions: 40 PYQs (ids q-pol-001..010, q-his-001..006, q-geo-001..006, q-eco-001..006, q-env-001..006, q-sci-001..006) + 6 CA-linked (q-ca-001..006).
  e.g. q-pol-001 Finance Commission → answer A; q-geo-001 (2025) → answer D.
- 6 current affairs ca-001..ca-006 dated today..today-5 (ca-001 BRICS, must_read, today).
- 3 tests: t-pol-001 (10 Qs, 12 min), t-env-001 (6 Qs, 8 min), t-gs-001 (20 Qs, 25 min).
- 3 mains questions mq-001 (today, GS-2 Finance Commission), mq-002, mq-003.
- Demo user with ~25 attempts over last 5 days, 1 CA read, 1 evaluated mains answer; streak 6 (last=yesterday) xp 168.

## Streak / XP
Any authenticated study action (login, attempt, CA read, test submit, mains submit) advances streak once per day. XP: correct +5, wrong +1, CA read +2, test +4/correct, mains +15.

## v2 — Admin panel, media, PDF→Test, analytics, dynamic landing
- **Admin role**: derived at request time from `ADMIN_EMAILS` in backend/.env (currently `hellobooksdom@gmail.com`). The admin account is seeded at startup by `lib.auth.seed_admin` with `ADMIN_PASSWORD` (backend/.env, currently `Admin@1234`). It is applied once for each new value (a fingerprint is kept in `db.app_settings`), so a password changed in the app survives restarts, and changing ADMIN_PASSWORD resets the admin login. Admin → "Admin Password" tab (and user menu → Change password) uses POST /api/auth/change-password. Login trims and lowercases the email. `require_admin` guards every /api/admin/* route (students → 403).
- **/admin** page tabs: Overview (platform stats, signups 14d, most-missed questions) · Landing & Banners (hero title/subtitle/badge/CTA/announcement/hero image, banner carousel, stats, testimonials → /api/admin/site) · PDF → Test · Current Affairs · Questions · Tests · Mains · Study Material · Media Library.
- Generic CRUD: GET/POST /api/admin/content/{name}, PUT/DELETE /api/admin/content/{name}/{id} for name ∈ current_affairs, questions, tests, mains_questions, materials (validated by the Pydantic model). Delete is a hard delete by id (explicit admin action); media is soft-deleted.
- **Media**: POST /api/admin/media/upload (multipart, ≤50 MB; jpg/png/gif/webp/svg/pdf/mp4/webm/mov/mp3/wav/m4a/ogg) → Emergent Object Storage, path `kalamrobot/uploads/{admin_id}/{uuid}.{ext}`; served publicly at GET /api/files/{path} only if a non-deleted `media` record exists. YouTube links are accepted anywhere a URL is (embedded automatically).
- Media placement: current_affairs.media[] (gallery in CA detail), questions.image_url (shown in PYQ/CA/test MCQs), site hero image + banners, materials (url + thumbnail_url).
- **PDF → Test**: POST /api/admin/pdf-import (text PDF ≤20 MB, pypdf text → Claude JSON extraction, first ~24k chars) returns draft; admin edits/deletes/changes answer keys, then POST /api/admin/pdf-import/save creates questions (kind pyq) + a test. Scanned-image PDFs are rejected (422).
- **Public**: GET /api/site (defaults if never saved; hero = generated LBSNAA watercolor), GET /api/materials?kind=&subject=.
- **Student analytics**: GET /api/analytics/me → accuracy, attempts, XP percentile, streak, CA reads, tests, mains count/avg band, by subject/difficulty/year, weak topics, 30-day daily volume, test score trend, mains band trend, rubric averages (radar). Page /analytics (login required).
- Pages: /study-material (filter by kind, viewer dialog), /analytics, /admin. Nav shows Admin only for admin role.
- Landing (/) is fully driven by /api/site with SuperKalam-style motion: animated green arc, word-by-word serif title reveal, drifting clouds, parallax LBSNAA illustration, scroll reveals, auto-rotating banner carousel.

## v3 — News desk, Hindi Medium, leaderboard, revision, scanned PDFs
- **Current Affairs = "Kalam News Desk"** (/current-affairs): breaking ticker (must_read headlines, CSS keyframes `ticker`), masthead + search, sticky navy section bar (Home + 8 sections with counts: National, International, Economy, Polity & Governance, Environment, Science & Tech, Sports & Awards, Editorial) + dropdowns (GS Papers, Priority, Date: today/3d/week/month/all). Home view: lead story + Top Stories + per-section blocks; filtered view: chips + grid. Article page /current-affairs/:caId (marks read, media gallery, drop-cap body, key points, linked MCQ, "More from section").
  - API: GET /api/current-affairs?section=&gs=&priority=&days=&q=&lang= · GET /api/current-affairs/sections. `section` field on CurrentAffair (admin select). Seed has 14 articles (ca-001..ca-014).
- **Hindi Medium mode**: EN/हिं toggle in header (localStorage `kr_lang`, lib/lang.ts). `?lang=hi` on CA list/detail, /questions/next, /questions/{id}/attempt, /tests/{id}; nav labels + section names translated in UI; mentor gets `lang` in body and replies in Hindi. Translation = Gemini gemini-3-flash-preview, cached forever per string in db.translations (lib/i18n.py); failures fall back to English.
- **Leaderboard**: TestResult now has rank/participants/percentile (best attempt per student); GET /api/tests/{id}/leaderboard (auth) → top 20 + my rank. Shown on test result screen.
- **Weak-topic revision**: POST /api/revision/start → personal test (kind "revision", owner_id set, hidden from /api/tests catalog) from 3 weakest subjects: previously-wrong questions first, then unseen pyq/ca. Button on Dashboard (Subject Mastery) and Analytics; opens /test-series/{id}.
- **PDF → Test** now accepts text PDFs (pypdf → Claude), scanned PDFs (<200 chars text) and photos jpg/png/webp → Gemini OCR (FileContentWithMimeType).

## v4 — Live news desk, AI covers, Daily News Quiz, Hindi Mains
- **Live desk**: CA list + breaking ticker + article auto-refresh every 30s; masthead blinking LIVE dot + "updated Ns ago"; toast for stories that arrive while open. `is_live` bool on CurrentAffair (admin checkbox) → pulsing LIVE tag on cards/lead/article ("Live updates"). Video media: lead plays uploaded mp4 muted/looped; YouTube → thumbnail + play icon; cards show play overlay.
- **AI cover**: POST /api/admin/current-affairs/{id}/cover → Gemini Nano Banana (gemini-3.1-flash-image-preview) → Object Storage → media record → prepended to ca.media (caption "AI-generated illustration"; regenerating replaces it). Admin CA rows have "AI cover" / "New AI cover" button. ca-001, ca-007, ca-008 have covers.
- **Daily News Quiz**: GET /api/news-quiz/today → lazily builds once per date (db.daily_quizzes unique date, asyncio lock) 10 MCQs via Gemini flash from top ≤8 stories of last 3 days; questions stored kind "ca" with ca_id (so they also appear under the article); test kind "daily_quiz" (10 min) hidden from /api/tests catalog; per-test leaderboard reused. Banner on news desk home. Admin Overview: "Rebuild today's News Quiz" → POST /api/admin/news-quiz/regenerate.
- **Hindi Mains**: MainsSubmit.lang; with lang=hi the evaluator scores the Hindi answer and returns comments/findings/upgrade plan/summary in Hindi (criterion names stay English keys, UI maps them to Hindi labels). GET /api/mains/questions?lang=hi translates question/topic/directive. mains_answers store `lang`.
- Fix: POST /api/current-affairs/{id}/read is now an atomic upsert (double-fire no longer 500s).

## v5 — Brand/theme editor, page builder, desks, courses, live timeline, footer products
- **Brand & Theme** (Admin → "Brand, Theme & Page Builder"): SiteSettings gains brand_name, brand_tag, logo_url, primary_color, accent_color, heading_font (Lora/Playfair/Outfit/Sora/DM Sans, all @fontsource), footer_text, explore_label/link, products[{name,url}], blocks[]. `ThemeApplier` (hooks/useSite.ts, mounted in main.tsx) re-points Tailwind `--color-sky-*` (primary) and `--color-emerald-*` (accent) CSS vars via color-mix, so the whole site re-themes. Logo/brand name everywhere comes from /api/site. GET /api/site merges defaults under the saved doc (new fields appear on old docs).
- **Page builder**: landing renders `blocks` after the hero (types text | image | video | audio | features | cta | courses; each with bg/text colour, button, items; reorder, show/hide, delete in admin). Defaults: features, courses, cta.
- **Footer** (SiteFooter, used by AppShell + Landing): orange "Explore more features" button + "Our Products :" links (default placeholder "Our Book Store" → "#", replace with the real bookstore URL).
- **Desks** (duplicable sections): `boards` {name, slug, tagline, color, categories[], show_in_nav} + `board_posts` {board_id, category, title, org, post_date, last_date, link, body, media[], is_new (blinking NEW), is_live}. Public: GET /api/boards, /api/boards/{slug}, /api/board-posts/{id}; pages /desk/:slug (sarkariresult-style category boxes + live ticker, 30s refresh) and /desk/:slug/:postId. Desks with show_in_nav appear in the top menu. Admin tabs Desks (CRUD + Duplicate → POST /api/admin/boards/{id}/duplicate?with_posts=) and Desk Posts. Seed (seed_v5.py): "Exam Notifications" desk (slug exam-notifications, 6 boxes, 12 SAMPLE posts).
- **Courses**: `courses` {title, subtitle, exam, kind course|subscription, period, price, mrp, badge, features[], thumbnail_url, video_url, published}; GET /api/courses; /courses page + "courses" block; Admin Courses tab. **Buy/Subscribe buttons are NOT wired to payments yet** (toast "payments coming soon").
- **Live Story Timeline**: CurrentAffair.updates[{time, text, media_url}] newest first. Admin CA row "Live" → dialog: POST /api/admin/current-affairs/{id}/updates (also sets is_live) and DELETE …/updates/{index}. Article shows a pulsing timeline.
- Fix: article mark-read only fires for signed-in users.

## v7 — Restored on new pod + Razorpay checkout wired
- Code fixes: base-ui DropdownMenuItem `asChild` → `render` (AppShell), Landing DEFAULTS / Block / BlockItem drift fixed, missing routes /my-courses and /alerts added (auth-gated).
- Razorpay keys (owner's own account) via Emergent secure key card: RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET (optional) — Test slot used in preview, Live slot in production after publishing.
- GET /api/billing/config → {enabled, key_id, mode: test|live|"", webhook}. Mode is derived from the key prefix (rzp_test_ / rzp_live_).
- Courses Buy/Subscribe buttons now: signed-out → /login; keys missing → toast "not set up"; else POST /api/billing/checkout → Razorpay modal → POST /api/billing/verify → /my-courses. Owned courses show "Open course".
- Admin → Courses tab shows PaymentStatus card (mode, key id, webhook URL to register: <site>/api/razorpay/webhook).

## v8 — Admin login
- `seed_admin()` (lib/auth.py, called in lifespan) creates each ADMIN_EMAILS account with ADMIN_PASSWORD (backend/.env) only when missing; never modifies an existing user.
- Login/signup redirect admins to /admin, students to /dashboard.
- POST /api/auth/change-password {current_password, new_password} (auth; 400 wrong current, 422 <8 chars; other sessions revoked). UI: user menu → Change password (ChangePasswordDialog).

## v9 — Forgot password
- POST /api/auth/forgot-password {email} → always {ok:true} (no account enumeration); 1 email/min per account; stores sha256(token) in `password_resets` (30 min expiry, single use); email via emailer.send_email with link `APP_URL/reset-password?token=…`.
- POST /api/auth/reset-password {token,new_password} → 400 invalid/expired/used, 422 <8 chars; sets password, deletes all sessions.
- UI: /reset-password (email form; with ?token → new-password form); "Forgot password?" link on /login.
- Razorpay keys (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET, test+live slots) are entered only via the secure key card.

## v7 — Kapa Pay & Ship merged (store, delivery, payment + shipping admin)
Merged from the user's `kapapayandship-main` zip into the current PTYCHY/KalamRobot code (base kept: admin login + password tab + forgot password).
- **Razorpay keys in Admin → Payments → "Razorpay keys"**: Test/Demo box + Live/Production box + Test/Live mode switch, masked secrets (preserve-on-save), Test connection (real `GET /v1/items` ping), webhook URL + secret. Stored in `db.payment_settings` (`_id: singleton_config`, `india_gateways.razorpay.{mode,test_key_id,test_key_secret,live_key_id,live_key_secret,webhook_secret,status_test,status_live,enabled}`). `lib/pay_settings.razorpay_creds()` picks the active mode's keys (falls back to env RAZORPAY_KEY_ID/SECRET when that mode's boxes are empty).
- **DEMO mode**: Test mode with the dummy key `rzp_test_DEMO…` (default) or no test key → purchases are simulated, clearly labelled DEMO, no money moves. Courses: `/api/billing/checkout` returns `mode:"demo"` → `/api/billing/demo-confirm` grants access. Store: `/api/store/orders/{id}/demo-pay`. Both refuse (403) once real keys are active.
- Other gateway settings (Cashfree, PhonePe, Paytm, PayU, Zoho, Stripe, PayPal, GoKwik) are saved + connection-tested only; customer checkout collects via Razorpay, UPI QR, COD.
- **UPI Direct**: VPA (default kapabookbazaar69179.rzpx@icici), merchant name, time-to-pay, confirmation mode, HMAC signing secret; bank callback `POST /api/payments/webhook/upi_direct` (X-HOD-Signature HMAC-SHA256, only valid signatures settle) logged in `db.payment_callbacks`; admin "Send test callback". Confirm queue: customer submits 12-digit UTR → `awaiting_review` → admin Approve (settles) / Reject.
- **COD**: enabled toggle + extra fee; never offered when the order contains a course.
- **Store** (`/store`, products in `db.products`, admin CRUD tab "Store (books & notes)"; 3 sample products seeded once, marker `app_settings.store_seeded`). Cart in localStorage. `/checkout` (address, state, pincode → `/api/store/quote` computes delivery charge from shipping groups + serviceable pincodes + available methods) → `POST /api/store/orders`. Courses with `ships_kit: true` (admin course field) skip direct Razorpay and check out via `/checkout?course=ID` (address + kit delivery); paid → entitlement granted (`lib/orders.mark_paid`, idempotent). Sample: "SSC CGL Complete Course" ships a kit (preview DB).
- **Orders** `db.orders` {order_id KRyymmdd####, user_id, lines, subtotal, delivery_fee, cod_fee, total, address, payment{method,status: pending|awaiting_review|paid|cod_pending|cod_collected|rejected|expired, demo, utr, customer_utr, txn_ref, vpa, expires_at, razorpay_order_id}, shipping{status, carrier, awb, tracking_url, rider_*, timeline[]}}. Customer: `/orders`, `/orders/:id` tracking (5 steps + history + courier/AWB + returns policy, polls 10s). Admin → Orders: filter, set status/courier/AWB, mark COD collected.
- **Shipping** (Admin → Shipping, `db.shipping_settings` `_id: singleton_shipping`): pickup address, 15 courier partner cards (connect/test/disconnect; real pings for Shiprocket, Delhivery, EasyPost, Shipday, Shadowfax, NimbusPost, ParcelX; others format-checked), delivery charge groups (all-India + state groups; flat / free / per item / per 500 g, free-above), serviceable pincodes, hyperlocal Shadowfax pricing + calculator + geocode, returns policy, courier webhooks `POST /api/shipping/webhook/{carrier}` (Shipday token check) + demo "push next status".
- All `/api/admin/payments/*`, `/api/admin/shipping/*`, `/api/admin/orders*` require the admin role (Kapa had them open).
