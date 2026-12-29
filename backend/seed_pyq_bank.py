"""Idempotent original practice sampler plus a home for authorized PYQ imports."""

from datetime import datetime, timezone

from lib.db import db


ORIGINAL_SOURCE = "Original PYQ-style practice; not an official past-paper question. No year/shift attribution."


def _question(
    question_id: str,
    category: str,
    subject: str,
    topic: str,
    text: str,
    options: tuple[str, str, str, str],
    answer: str,
    explanation: str,
    trap: str,
    statements: tuple[str, ...] = (),
) -> dict:
    return {
        "id": question_id,
        "kind": "ai",
        "year": None,
        "exam": f"{category} original practice",
        "subject": subject,
        "topic": topic,
        "topic_tag": topic,
        "question_text": text,
        "statements": list(statements),
        "options": [
            {"key": key, "text": value}
            for key, value in zip(("A", "B", "C", "D"), options)
        ],
        "answer_key": answer,
        "explanation": explanation,
        "heavy_explanation": explanation,
        "source": ORIGINAL_SOURCE,
        "pyq_source": ORIGINAL_SOURCE,
        "source_url": None,
        "trap_note": trap,
        "trap_analysis": trap,
        "difficulty": "medium",
        "ca_id": None,
        "image_url": None,
        "created_by": None,
        "created_at": datetime.now(timezone.utc),
    }


def _test(test_id: str, title: str, description: str, category: str, questions: list[dict]) -> dict:
    return {
        "id": test_id,
        "title": title,
        "description": description,
        "subject": "Mixed",
        "subjects": sorted({question["subject"] for question in questions}),
        "exam_category": category,
        "kind": "sectional",
        "difficulty": "medium",
        "content_provenance": "original_practice",
        "duration_mins": max(10, len(questions) * 2),
        "marks_per_q": 2.0,
        "negative": 0.5,
        "question_ids": [question["id"] for question in questions],
        "owner_id": None,
        "course_id": "",
        "created_at": datetime.now(timezone.utc),
    }


def _build_bank() -> list[tuple[dict, list[dict]]]:
    packs: list[tuple[dict, list[dict]]] = []

    upsc = "UPSC CSE (IAS/IPS)"
    upsc_questions = [
        _question("q-pyqbank-upsc-01", upsc, "Polity", "Finance Commission",
                  "Which statements about the Finance Commission are correct?",
                  ("1 and 3 only", "1 and 2 only", "2 and 3 only", "1, 2 and 3"),
                  "A", "Statements 1 and 3 are correct. Article 280 provides for a Finance Commission appointed by the President, ordinarily every five years. Its recommendations include tax devolution and grants-in-aid. It is not a permanent elected body, and its chair is not the Chief Justice.",
                  "Separate the Commission's constitutional basis and recommendatory role from the GST Council and the judiciary.",
                  ("The Finance Commission is constituted under Article 280.", "Its members are elected by Parliament.", "It recommends principles for tax distribution between the Union and States.", "It is chaired by the Chief Justice of India.")),
        _question("q-pyqbank-upsc-02", upsc, "History", "Indian National Congress",
                  "The split at the Surat session of the Indian National Congress took place in which year?",
                  ("1905", "1906", "1907", "1909"), "C",
                  "The Surat split occurred in 1907 amid differences between Moderates and Extremists over leadership and methods. The 1905 session at Banaras and 1906 session at Calcutta preceded it; the Morley-Minto reforms came in 1909.",
                  "Do not interchange the Bengal partition year (1905), the Calcutta session (1906), and the Surat split (1907)."),
        _question("q-pyqbank-upsc-03", upsc, "Geography", "Ocean Currents",
                  "The large-scale deflection of ocean currents from a straight path is primarily associated with which effect?",
                  ("Coriolis effect", "Tidal friction", "Seafloor topography", "Latent heat release"), "A",
                  "Earth's rotation produces the Coriolis effect, deflecting moving air and water to the right in the Northern Hemisphere and to the left in the Southern Hemisphere. Tides are driven mainly by lunar and solar gravity; the other options do not explain this systematic directional deflection.",
                  "The direction changes with hemisphere; avoid treating the deflection as universally eastward or westward."),
        _question("q-pyqbank-upsc-04", upsc, "Economy", "Inflation Targeting",
                  "Under India's notified flexible inflation-targeting framework, the CPI target is:",
                  ("4%, with a tolerance band of ±2 percentage points", "3%, with a tolerance band of ±1 percentage point", "5%, with a tolerance band of ±2 percentage points", "2%, with no tolerance band"), "A",
                  "The notified target is 4% CPI inflation with a lower tolerance limit of 2% and an upper limit of 6%. The MPC sets the policy rate to achieve the target; the distractors alter either the central value or the statutory band.",
                  "Read '±2 percentage points' around 4%; it is not a relative two-percent change."),
        _question("q-pyqbank-upsc-05", upsc, "Environment", "Mangrove Ecosystems",
                  "Which adaptation is commonly found in mangrove plants growing in waterlogged, oxygen-poor soils?",
                  ("Pneumatophores that aid gas exchange", "Needle-shaped leaves that prevent snow loading", "A complete absence of roots", "Water storage in hollow stems for desert drought"), "A",
                  "Many mangroves develop aerial roots, including pneumatophores, that project above waterlogged sediment and facilitate gas exchange. Needle-shaped leaves are a cold-climate adaptation; mangroves do have extensive roots, and the desert-stem option describes a different ecological strategy.",
                  "Match the adaptation to the actual stress: mangroves face saline, unstable and oxygen-poor sediments."),
        _question("q-pyqbank-upsc-06", upsc, "Science & Technology", "Geostationary Orbits",
                  "A geostationary satellite appears nearly stationary above one point on Earth because it:",
                  ("Orbits in Earth's equatorial plane with a period matching Earth's rotation", "Moves in a polar orbit once every 24 hours", "Remains outside Earth's gravitational field", "Has no orbital velocity"), "A",
                  "A geostationary satellite follows a circular equatorial orbit in Earth's direction of rotation with an orbital period equal to one sidereal day. The matching angular motion keeps it above approximately the same longitude; gravity and orbital velocity remain essential.",
                  "A 24-hour period alone is insufficient: inclination and direction of orbit also matter."),
    ]
    packs.append((_test(
        "t-pyqbank-upsc", "UPSC CSE — Original Prelims Practice Sampler",
        "Original practice across Polity, History, Geography, Economy, Environment and Science & Technology. Not an official 2011–2025 PYQ compilation.",
        upsc, upsc_questions,
    ), upsc_questions))

    state = "State PCS (RAS/UPPSC/BPSC/MPPSC)"
    state_questions = [
        _question("q-pyqbank-state-01", state, "Polity", "State Finance Commission",
                  "Which constitutional provision requires a State Finance Commission to review the financial position of Panchayats?",
                  ("Article 243-I", "Article 243-K", "Article 280", "Article 324"), "A",
                  "Article 243-I provides for a State Finance Commission to review Panchayat finances and recommend principles for sharing State revenues and grants. Article 243-K concerns Panchayat elections; Article 280 establishes the Union-level Finance Commission; Article 324 concerns election supervision.",
                  "Distinguish the State Finance Commission (Article 243-I) from the Union Finance Commission (Article 280)."),
        _question("q-pyqbank-state-02", state, "State Special", "Rajasthan Archaeology",
                  "The Harappan site of Kalibangan is located in which present-day State?",
                  ("Rajasthan", "Bihar", "Madhya Pradesh", "Uttar Pradesh"), "A",
                  "Kalibangan is in Rajasthan's Hanumangarh district, in the Ghaggar-Hakra region. The other States contain important archaeological sites, but not Kalibangan.",
                  "The 'Kali' in Kalibangan is not a cue for a central-Indian location; anchor the site to Hanumangarh."),
        _question("q-pyqbank-state-03", state, "History", "Ancient Universities",
                  "Nalanda Mahavihara is most closely associated with which ancient ruling dynasty in its early development?",
                  ("Gupta", "Chola", "Kakatiya", "Ahom"), "A",
                  "Nalanda's early development is commonly associated with the Gupta period, including the reign of Kumaragupta I. The other dynasties belong to different regions and periods and are not the standard association for Nalanda's foundation.",
                  "Do not confuse Nalanda with later Buddhist centres or with the regional dynasties of southern and north-eastern India."),
        _question("q-pyqbank-state-04", state, "Geography", "Peninsular Rivers",
                  "The Narmada generally flows westward to the Arabian Sea through a rift valley between which ranges?",
                  ("Vindhya and Satpura", "Aravalli and Himalaya", "Nilgiri and Cardamom", "Eastern and Western Ghats"), "A",
                  "The Narmada follows a west-flowing rift valley bounded broadly by the Vindhya to the north and Satpura to the south before reaching the Arabian Sea. The other pairs do not describe its course.",
                  "The Narmada and Tapi are west-flowing exceptions; do not apply the usual east-flowing peninsular pattern."),
        _question("q-pyqbank-state-05", state, "State Special", "Protected Areas",
                  "Keoladeo National Park is located near which Rajasthan city?",
                  ("Bharatpur", "Jaisalmer", "Kota", "Udaipur"), "A",
                  "Keoladeo National Park is near Bharatpur and is a renowned wetland and bird habitat. The other cities are in Rajasthan but are not the location of this park.",
                  "Separate a site's State from its district/city; options may all be geographically plausible."),
        _question("q-pyqbank-state-06", state, "Economy", "State Public Finance",
                  "A State's revenue deficit is measured as:",
                  ("Revenue expenditure minus revenue receipts", "Capital expenditure minus capital receipts", "Total receipts minus borrowings", "Fiscal deficit minus interest payments"), "A",
                  "Revenue deficit is revenue expenditure in excess of revenue receipts. Capital-account transactions and borrowings belong to different deficit measures, so the other options mix accounting categories.",
                  "Keep revenue and capital accounts separate when interpreting State budget indicators."),
    ]
    packs.append((_test(
        "t-pyqbank-state-pcs", "State PCS — Original GS & State-Special Sampler",
        "Original practice covering Polity, History, Geography and State Special facts; no official exam/year attribution.",
        state, state_questions,
    ), state_questions))

    ssc = "SSC (CGL/CHSL/CPO)"
    ssc_questions = [
        _question("q-pyqbank-ssc-01", ssc, "Quantitative Aptitude", "Percentages",
                  "A value increases from 800 to 920. What is the percentage increase?",
                  ("12%", "15%", "20%", "120%"), "B",
                  "The increase is 920 − 800 = 120. Dividing by the original value gives 120/800 × 100 = 15%. The new value is 115% of the original, so the increase is 15%, not 115%.",
                  "Use the original value as the denominator, not the new value."),
        _question("q-pyqbank-ssc-02", ssc, "Reasoning", "Number Series",
                  "Choose the next number: 2, 6, 12, 20, 30, __.",
                  ("40", "41", "42", "44"), "C",
                  "The successive differences are 4, 6, 8 and 10; the next difference is 12. Therefore 30 + 12 = 42. The sequence also follows n(n+1) for n = 1, 2, 3, and so on.",
                  "Check differences before assuming a fixed ratio."),
        _question("q-pyqbank-ssc-03", ssc, "English", "Subject-Verb Agreement",
                  "Choose the grammatically correct completion: 'Neither of the answers __ correct.'",
                  ("are", "were", "is", "have been"), "C",
                  "'Neither' is treated as singular in this construction, so the present-tense verb is 'is'. 'Are' and 'were' use plural agreement; 'have been' is also plural here.",
                  "Nearby plural nouns such as 'answers' can distract from the singular head word 'neither'."),
        _question("q-pyqbank-ssc-04", ssc, "Quantitative Aptitude", "Simple Interest",
                  "Find the simple interest on ₹5,000 at 8% per annum for 2 years.",
                  ("₹400", "₹800", "₹1,000", "₹1,600"), "B",
                  "Simple interest is P × R × T / 100 = 5,000 × 8 × 2 / 100 = ₹800. ₹1,600 would result from doubling the principal or using an incorrect rate calculation.",
                  "Do not confuse simple interest with the total amount or compound interest."),
        _question("q-pyqbank-ssc-05", ssc, "General Awareness", "Constitutional Amendments",
                  "Fundamental Duties were added to the Constitution of India by which amendment?",
                  ("24th Amendment", "42nd Amendment", "44th Amendment", "52nd Amendment"), "B",
                  "The 42nd Constitutional Amendment Act, 1976 added Fundamental Duties in Part IVA. The 44th Amendment followed the Emergency period and changed other provisions; the 52nd is associated with anti-defection.",
                  "Keep amendment numbers paired with their headline subject; 42nd, 44th and 52nd are common distractors."),
    ]
    packs.append((_test(
        "t-pyqbank-ssc", "SSC — Original Quant, Reasoning, English & GA Sampler",
        "Original Tier-1-style practice across Quantitative Aptitude, Reasoning, English and General Awareness; not an official shift paper.",
        ssc, ssc_questions,
    ), ssc_questions))

    banking = "Banking (IBPS/SBI/RBI)"
    banking_questions = [
        _question("q-pyqbank-bank-01", banking, "Banking Awareness", "Repo Operations",
                  "In a standard repo transaction with the RBI, which party obtains short-term liquidity against eligible securities?",
                  ("The borrowing bank", "The depositor", "The stock exchange", "The State legislature"), "A",
                  "A bank borrows funds from the RBI and provides eligible securities under the repo arrangement, subject to RBI rules. The securities and repayment terms distinguish the transaction from an unsecured deposit or a capital-market trade.",
                  "Track the direction of funds: the bank receives liquidity and the RBI provides it."),
        _question("q-pyqbank-bank-02", banking, "Economy", "Cash Reserve Ratio",
                  "A bank's CRR is maintained as a cash balance with which institution?",
                  ("RBI", "SEBI", "NABARD only", "The Ministry of Corporate Affairs"), "A",
                  "Banks maintain the prescribed Cash Reserve Ratio with the Reserve Bank of India. CRR is a cash reserve requirement; it is distinct from SLR, which is maintained in specified liquid assets.",
                  "Do not conflate CRR's cash balance with SLR's broader eligible assets."),
        _question("q-pyqbank-bank-03", banking, "Data Interpretation", "Percentage Change",
                  "A bank reports deposits of ₹120 crore in one quarter and ₹150 crore in the next. What is the percentage increase?",
                  ("20%", "25%", "30%", "125%"), "B",
                  "The increase is ₹30 crore. Relative to the original ₹120 crore, the increase is 30/120 × 100 = 25%. The final value is 125% of the original, which is not the increase itself.",
                  "A final-to-initial ratio of 125% means a 25% increase, not a 125% increase."),
        _question("q-pyqbank-bank-04", banking, "Reasoning", "Logical Deduction",
                  "All scheduled commercial banks are regulated entities. Some regulated entities are payment-system participants. Which conclusion must follow?",
                  ("All banks are payment-system participants.", "Some scheduled commercial banks are payment-system participants.", "All scheduled commercial banks are regulated entities.", "No payment-system participant is a bank."), "C",
                  "The first statement directly establishes that all scheduled commercial banks are regulated entities. The second statement does not specify that any of those participants are banks, so options A and B cannot be inferred; D is an unsupported contradiction.",
                  "Do not transfer the word 'some' between overlapping groups without a stated intersection."),
        _question("q-pyqbank-bank-05", banking, "Banking Awareness", "Deposit Insurance",
                  "Deposit insurance under DICGC is generally capped per depositor per bank, in the same right and capacity, at:",
                  ("₹1 lakh", "₹2 lakh", "₹5 lakh", "₹10 lakh"), "C",
                  "The notified DICGC cover is up to ₹5 lakh per depositor per bank in the same right and capacity, including principal and interest. It is not a separate ₹5 lakh limit for every account held at that bank.",
                  "The unit is depositor-per-bank-per-capacity, not per account."),
    ]
    packs.append((_test(
        "t-pyqbank-banking", "Banking — Original Awareness, Economy & DI Sampler",
        "Original practice across Banking Awareness, Economy, Data Interpretation and Reasoning; not an official bank-exam paper.",
        banking, banking_questions,
    ), banking_questions))

    rail = "Railways (RRB NTPC/Group D)"
    rail_questions = [
        _question("q-pyqbank-rail-01", rail, "General Science", "Photosynthesis",
                  "Which substances are the principal raw materials used by green plants in photosynthesis?",
                  ("Carbon dioxide and water", "Oxygen and glucose", "Nitrogen and oxygen", "Glucose and minerals only"), "A",
                  "Photosynthesis uses carbon dioxide and water, with light energy captured by chlorophyll, to form carbohydrates and release oxygen. Oxygen is a product rather than a principal raw material.",
                  "Distinguish inputs from outputs in the overall photosynthesis equation."),
        _question("q-pyqbank-rail-02", rail, "Static GK", "Indian Heritage",
                  "The Ajanta cave complex is located in which State?",
                  ("Maharashtra", "Odisha", "Karnataka", "Gujarat"), "A",
                  "The Ajanta caves are in Maharashtra and are celebrated for Buddhist rock-cut architecture and paintings. The other States also have major heritage sites, but not Ajanta.",
                  "Avoid substituting other well-known cave or temple sites for Ajanta."),
        _question("q-pyqbank-rail-03", rail, "Quantitative Aptitude", "Speed and Distance",
                  "A train covers 180 kilometres in 3 hours at a constant speed. What is its speed?",
                  ("45 km/h", "50 km/h", "60 km/h", "90 km/h"), "C",
                  "Speed equals distance divided by time: 180 ÷ 3 = 60 kilometres per hour. The other choices result from incorrect multiplication or division.",
                  "Keep units consistent and divide distance by elapsed time."),
        _question("q-pyqbank-rail-04", rail, "Reasoning", "Number Series",
                  "Choose the next number: 3, 7, 13, 21, 31, __.",
                  ("39", "41", "43", "45"), "C",
                  "The differences are 4, 6, 8 and 10; the next is 12. Thus 31 + 12 = 43. The difference pattern, not a constant multiplier, governs the sequence.",
                  "Check the second-level pattern in the differences."),
        _question("q-pyqbank-rail-05", rail, "General Awareness", "Indian Railways",
                  "The first passenger train service in India, in 1853, ran between which places?",
                  ("Bori Bunder and Thane", "Howrah and Hooghly", "Chennai and Arakkonam", "Delhi and Agra"), "A",
                  "The first passenger train ran from Bori Bunder in Bombay (now Mumbai) to Thane on 16 April 1853. The other routes became important rail corridors later.",
                  "Remember the original Bombay-to-Thane route rather than a later regional line."),
    ]
    packs.append((_test(
        "t-pyqbank-railways", "Railways — Original CBT Practice Sampler",
        "Original practice across General Science, Static GK, Maths, Reasoning and General Awareness; not an official CBT paper.",
        rail, rail_questions,
    ), rail_questions))

    defence = "Defence (CDS/NDA/AFCAT)"
    defence_questions = [
        _question("q-pyqbank-defence-01", defence, "Polity", "Supreme Command",
                  "Who holds the supreme command of the Defence Forces of India under the Constitution?",
                  ("The President of India", "The Prime Minister", "The Chief of Defence Staff", "The Defence Secretary"), "A",
                  "Article 53(2) vests the supreme command of the Defence Forces in the President, while its exercise is regulated by law. This constitutional position is distinct from operational command and civilian administration.",
                  "Do not confuse the constitutional Supreme Commander with operational military leadership."),
        _question("q-pyqbank-defence-02", defence, "History", "Indian National Army",
                  "Who is associated with the first formation of the Indian National Army in Southeast Asia in 1942?",
                  ("Mohan Singh", "Bhagat Singh", "Lala Lajpat Rai", "C. Rajagopalachari"), "A",
                  "Captain Mohan Singh was central to the INA's first formation in 1942. Subhas Chandra Bose later reorganised and led the INA; conflating the initial formation with the later reorganisation is a common chronology error.",
                  "Separate the first formation from the later leadership and reorganisation under Subhas Chandra Bose."),
        _question("q-pyqbank-defence-03", defence, "Geography", "Latitude and Insolation",
                  "Which latitudes mark the limits of the tropical zone?",
                  ("23½° north and 23½° south", "45° north and 45° south", "66½° north and 66½° south", "The Equator and the poles"), "A",
                  "The Tropic of Cancer and Tropic of Capricorn lie approximately 23½ degrees north and south. The polar circles are near 66½ degrees; 45 degrees is not a defining tropical boundary.",
                  "Match the named parallels: tropics are near 23½°, polar circles near 66½°."),
        _question("q-pyqbank-defence-04", defence, "Science & Technology", "Newton's Laws",
                  "A swimmer pushes water backward and moves forward. Which principle best explains this?",
                  ("Newton's third law of motion", "Newton's law of universal gravitation alone", "Archimedes' principle", "Ohm's law"), "A",
                  "The swimmer exerts a backward force on water; the water exerts an equal and opposite force on the swimmer. That action-reaction pair produces forward motion. Buoyancy and electrical resistance do not explain the propulsion mechanism.",
                  "Identify the interacting force pair rather than selecting a law based only on the presence of water."),
        _question("q-pyqbank-defence-05", defence, "Defence GK", "Training Institutions",
                  "The National Defence Academy is located at:",
                  ("Khadakwasla near Pune", "Dehradun", "Wellington", "Secunderabad"), "A",
                  "The National Defence Academy is at Khadakwasla near Pune. Dehradun is associated with the Indian Military Academy, Wellington with the Defence Services Staff College, and Secunderabad hosts other defence establishments.",
                  "Pair each institution with its location; several distractors are genuine defence-training centres."),
    ]
    packs.append((_test(
        "t-pyqbank-defence", "Defence — Original CDS/NDA/AFCAT GS Sampler",
        "Original practice across Polity, History, Geography, Science and Defence GK; not an official CDS/NDA/AFCAT paper.",
        defence, defence_questions,
    ), defence_questions))

    return packs


async def main() -> None:
    added_questions = 0
    added_tests = 0
    for test, questions in _build_bank():
        for question in questions:
            if not await db.questions.find_one({"id": question["id"]}):
                await db.questions.insert_one(question)
                added_questions += 1
        if not await db.tests.find_one({"id": test["id"]}):
            await db.tests.insert_one(test)
            added_tests += 1
    print(f"seed_pyq_bank: added {added_questions} original practice questions and {added_tests} category samplers")
