"""Seed data — idempotent (insert-if-empty, never drops). Run: cd /app/backend && python seed.py"""

import asyncio
import uuid
from datetime import date, datetime, timedelta, timezone

from lib.auth import hash_password
from lib.db import db, ensure_indexes
from lib.dates import today_iso

DEMO_EMAIL = "demo@kapaglobal.in"
DEMO_PASSWORD = "demo1234"


def d(offset: int) -> str:
    return (date.fromisoformat(today_iso()) - timedelta(days=offset)).isoformat()


def q(**kw) -> dict:
    kw.setdefault("kind", "pyq")
    kw.setdefault("difficulty", "medium")
    return kw


def opt(a: str, b: str, c: str, d_: str) -> list[dict]:
    return [{"key": "A", "text": a}, {"key": "B", "text": b}, {"key": "C", "text": c}, {"key": "D", "text": d_}]


QUESTIONS = [
    # --- Polity ---
    q(id="q-pol-001", year=2024, exam="UPSC Prelims 2024", subject="Polity", topic="Constitutional Bodies",
      question_text="Consider the following statements about the Finance Commission:\n1. It is a constitutional body constituted under Article 280.\n2. It is a permanent body with a fixed tenure.\nWhich of the statements given above is/are correct?",
      options=opt("1 only", "2 only", "Both 1 and 2", "Neither 1 nor 2"),
      answer_key="A",
      explanation="The Finance Commission is a constitutional body under Article 280, constituted by the President every fifth year to recommend tax-devolution. It is NOT permanent — each commission is ad hoc with a defined term, unlike statutory permanent bodies such as the Finance Commission's cousin, the GST Council's secretariat.",
      source="Laxmikanth, Indian Polity — 'Finance Commission' (Ch. 49)",
      trap_note="Type-3 word swap: 'constitutional' vs 'statutory' vs 'permanent body'. UPSC repeatedly tests body-type confusion — a permanent constitutional body does not exist for the Finance Commission."),
    q(id="q-pol-002", year=2023, exam="UPSC Prelims 2023", subject="Polity", topic="Basic Structure Doctrine",
      question_text="The 'basic structure' doctrine, limiting Parliament's power of constitutional amendment, was propounded by the Supreme Court in which case?",
      options=opt("Shankari Prasad case (1951)", "Golak Nath case (1967)", "Kesavananda Bharati case (1973)", "Minerva Mills case (1980)"),
      answer_key="C",
      explanation="Kesavananda Bharati v. State of Kerala (1973), a 13-judge bench, held that Parliament may amend the Constitution but cannot destroy its 'basic structure'. Shankari Prasad and Golak Nath dealt with amendment power earlier; Minerva Mills applied the doctrine to strikes down clauses of Article 368.",
      source="Laxmikanth, Indian Polity — 'Basic Structure of the Constitution'",
      trap_note="Chronological twins: Golak Nath (1967) precedes it and Minerva Mills (1980) follows it — elimination works only if you anchor the 1973 bench-of-13 fact."),
    q(id="q-pol-003", year=2022, exam="UPSC Prelims 2022", subject="Polity", topic="Anti-Defection",
      question_text="Under the Tenth Schedule of the Constitution, the question of disqualification of a legislator for defection is decided by:",
      options=opt("The Election Commission of India", "The Presiding Officer of the House", "The President / Governor on advice of Council of Ministers", "A tribunal appointed by the Chief Justice of India"),
      answer_key="B",
      explanation="The Chairman/Speaker of the House decides Tenth Schedule disqualification. Their decision is subject to judicial review (Kihoto Hollohan, 1992), but neither the ECI nor the President decides it.",
      source="Laxmikanth, Indian Polity — 'Anti-Defection Law'",
      trap_note="Institutional confusion trap: dragging the Election Commission in, which decides election petitions under Art 324, not defection."),
    q(id="q-pol-004", year=2021, exam="UPSC Prelims 2021", subject="Polity", topic="President's Rule",
      question_text="Which of the following recommendations were made by the Sarkaria Commission on Article 356 (President's Rule)?\n1. It should be used sparingly and only as a last resort.\n2. A warning should be issued to the State before imposing it.\n3. It should be imposed only after the Governor's report.",
      options=opt("1 only", "1 and 2 only", "2 and 3 only", "1, 2 and 3"),
      answer_key="D",
      explanation="The Sarkaria Commission recommended Article 356 be a last resort, preceded by a warning to the State, and normally imposed only on the Governor's report — though in exceptional cases it may be imposed without a report (so the 'only' in statement 3 is read with the Commission's own qualification; UPSC keyed 1, 2 and 3).",
      source="Laxmikanth — 'President's Rule'; Punchhi Commission follow-up",
      trap_note="Absolute-word trap: 'only after the Governor's report' — sweepingly worded options under Art 356 questions fail most aspirants."),
    q(id="q-pol-005", year=2019, exam="UPSC Prelims 2019", subject="Polity", topic="GST Council",
      question_text="Article 279A of the Constitution, which provides for the constitution of the GST Council, was inserted by:",
      options=opt("101st Constitutional Amendment Act", "100th Constitutional Amendment Act", "122nd Constitutional Amendment Act", "97th Constitutional Amendment Act"),
      answer_key="A",
      explanation="The 101st Amendment Act, 2016 introduced the GST and Article 279A (GST Council). The 122nd was the original GST Bill number before passage; the 97th Amendment concerned cooperative societies.",
      source="Laxmikanth — 'GST Council'",
      trap_note="Bill-number vs Act-number swap — the 122nd Amendment Bill became the 101st Amendment Act."),
    q(id="q-pol-006", year=2020, exam="UPSC Prelims 2020", subject="Polity", topic="DPSP",
      question_text="Which Article of the Constitution of India contains the directive that the State shall endeavour to secure for the citizens a Uniform Civil Code?",
      options=opt("Article 40", "Article 44", "Article 48", "Article 51"),
      answer_key="B",
      explanation="Article 44 (DPSP) directs the State towards a uniform civil code for all citizens. Article 40 covers village panchayats, 48 agriculture and animal husbandry, 51 international peace.",
      source="Laxmikanth — 'Directive Principles: Art 44'"),
    q(id="q-pol-007", year=2018, exam="UPSC Prelims 2018", subject="Polity", topic="Money Bill",
      question_text="Who certifies whether a bill introduced in the Lok Sabha is a Money Bill?",
      options=opt("The President", "The Finance Minister", "The Speaker of the Lok Sabha", "The Attorney General"),
      answer_key="C",
      explanation="Under Article 110(3), the Speaker of the Lok Sabha certifies a Money Bill, and the decision is final. The Aadhaar Act's certification was later challenged on precisely this ground.",
      source="Laxmikanth — 'Money Bill'"),
    q(id="q-pol-008", year=2023, exam="UPSC Prelims 2023", subject="Polity", topic="Constitutional Offices",
      question_text="Which of the following statements is/are correct regarding the Attorney General of India?\n1. He must be qualified to be appointed a judge of the Supreme Court.\n2. He has the right of audience in all courts of India.\n3. His term of office is fixed at five years.",
      options=opt("1 and 2 only", "2 and 3 only", "1 and 3 only", "1, 2 and 3"),
      answer_key="A",
      explanation="Article 76: the AG must be qualified to be an SC judge and has audience in all courts. The term is NOT fixed — the AG holds office during the pleasure of the President.",
      source="Laxmikanth — 'Attorney-General of India'"),
    q(id="q-pol-009", year=2021, exam="UPSC Prelims 2021", subject="Polity", topic="Local Government",
      question_text="The 73rd Constitutional Amendment Act, 1992 inserted which of the following in the Constitution?\n1. Eleventh Schedule\n2. Articles 243A to 243O\n3. Provision for a State Election Commission",
      options=opt("1 and 2 only", "2 and 3 only", "1 and 3 only", "1, 2 and 3"),
      answer_key="D",
      explanation="The 73rd Amendment added Part IX (Articles 243A–243O), the Eleventh Schedule (29 subjects), and provisions for a State Election Commission (Art 243K) — the full Panchayati Raj framework.",
      source="Laxmikanth — 'Panchayati Raj and 73rd Amendment'"),
    q(id="q-pol-010", year=2017, exam="UPSC Prelims 2017", subject="Polity", topic="Fundamental Rights",
      question_text="Which of the following Fundamental Rights is/are available ONLY to citizens of India?\n1. Equality before law and equal protection of laws\n2. Freedom of speech, assembly and association\n3. Protection of life and personal liberty",
      options=opt("1 only", "2 only", "1 and 3 only", "2 and 3 only"),
      answer_key="B",
      explanation="Article 19 freedoms belong only to citizens. Equality before law (Art 14) and protection of life and liberty (Art 21) extend to all persons, including foreigners.",
      source="Laxmikanth — 'Fundamental Rights: Persons vs Citizens'",
      trap_note="Scope-of-right trap: Art 14 vs Art 19 applicability is the classic citizen/foreigner discriminator."),

    # --- History ---
    q(id="q-his-001", year=2020, exam="CDS-I 2020", subject="History", topic="Indus Valley Civilisation",
      question_text="The Harappa site showing evidence of two cultural phases, Harappan and pre-Harappan, is:",
      options=opt("Lothal", "Mohenjodaro", "Chanhudaro", "Banawali"),
      answer_key="D",
      explanation="Banawali (Hissar district, Haryana), on the Saraswati's lost course, shows a clear pre-Harappan (Sothi) phase beneath the Harappan phase. Lothal is known for its dockyard; Chanhudaro for bead-making without a citadel.",
      source="NCERT Class XI — 'Bricks, Beads and Bones'; Old NCERT 'Indus Civilisation'",
      trap_note="Site-signature confusion: every Harappan site has one signature find — pair them (Lothal-dock, Chanhudaro-beads, Banawali-two phases)."),
    q(id="q-his-002", year=2019, exam="UPSC Prelims 2019", subject="History", topic="British Land Revenue",
      question_text="The Ryotwari settlement, under which revenue was collected directly from cultivators, was introduced in Madras by:",
      options=opt("Lord Cornwallis", "Thomas Munro", "John Shore", "Warren Hastings"),
      answer_key="B",
      explanation="Thomas Munro, Governor of Madras (1820–27), extended the ryotwari system there. Cornwallis introduced the Permanent Settlement (zamindari) in Bengal; John Shore favoured it; Hastings' period saw the farming-of-revenue system.",
      source="Spectrum, Modern India — 'Land Revenue Systems'"),
    q(id="q-his-003", year=2021, exam="UPSC Prelims 2021", subject="History", topic="National Movement",
      question_text="The Non-Cooperation Movement was withdrawn by Gandhiji following the violence at:",
      options=opt("Jallianwala Bagh", "Chauri Chaura", "Kakori", "Champaran"),
      answer_key="B",
      explanation="After the arson at Chauri Chaura police station (February 1922), Gandhi suspended the NCM, believing the movement had turned violent before it had disciplined enough satyagrahis.",
      source="Spectrum, Modern India — 'Non-Cooperation Movement'"),
    q(id="q-his-004", year=2018, exam="UPSC Prelims 2018", subject="History", topic="Permanent Settlement",
      question_text="The Permanent Settlement of 1793 introduced by Cornwallis covered which of the following regions?\n1. Bengal\n2. Bihar\n3. Odisha (Cuttack region)",
      options=opt("1 only", "1 and 2 only", "2 and 3 only", "1, 2 and 3"),
      answer_key="D",
      explanation="The Permanent Settlement applied to Bengal, Bihar and Odisha, fixing zamindari revenue in perpetuity and making zamindars proprietors.",
      source="Spectrum, Modern India — 'Economic Impact of British Rule'"),
    q(id="q-his-005", year=2022, exam="UPSC Prelims 2022", subject="History", topic="Home Rule Movement",
      question_text="The All India Home Rule League was founded in 1916 by:",
      options=opt("B.G. Tilak at Pune", "Annie Besant at Madras", "Both Tilak and Besant in their respective cities", "Gokhale at Bombay"),
      answer_key="C",
      explanation="Tilak founded his Home Rule League at Poona in April 1916; Besant founded hers at Madras in September 1916. The two worked in cooperation, dividing their activity geographically.",
      source="Spectrum, Modern India — 'Home Rule Movement'"),
    q(id="q-his-006", year=2017, exam="UPSC Prelims 2017", subject="History", topic="Concepts",
      question_text="The term 'Sanskritization' was coined by the sociologist:",
      options=opt("M.N. Srinivas", "B.R. Ambedkar", "G.S. Ghurye", "D.P. Mukerji"),
      answer_key="A",
      explanation="M.N. Srinivas defined Sanskritization as the process by which lower castes emulate the customs and rituals of higher castes. Ghurye was the first to systematically study Indian tribes.",
      source="NCERT Class XI/XII Sociology — 'Social Change'"),

    # --- Geography ---
    q(id="q-geo-001", year=2025, exam="UPSC Prelims 2025", subject="Geography", topic="Atmosphere & Insolation",
      question_text="Statement-I: The atmosphere is heated more by incoming solar radiation than by terrestrial radiation.\nStatement-II: Carbon dioxide is transparent to incoming solar radiation but opaque to outgoing terrestrial radiation.\nWhich one of the following is correct in respect of the above statements?",
      options=opt("Both Statement-I and Statement-II are correct and Statement-II explains Statement-I", "Both Statement-I and Statement-II are correct but Statement-II does not explain Statement-I", "Statement-I is correct but Statement-II is incorrect", "Statement-I is incorrect but Statement-II is correct"),
      answer_key="D",
      explanation="Statement-I is incorrect: the bulk of incoming solar radiation passes through and is absorbed by the Earth's surface; the atmosphere is heated more by terrestrial (longwave) radiation. Statement-II is correct: CO2 is largely transparent to shortwave but absorbs outgoing longwave radiation — the greenhouse mechanism.",
      source="NCERT Class XI Geography — 'Composition and Structure of Atmosphere'; IPCC WG1 FAQ",
      trap_note="Cause-effect pairing: verify EACH statement independently first — S-I's plausibility hides its incorrectness."),
    q(id="q-geo-002", year=2021, exam="UPSC Prelims 2021", subject="Geography", topic="Atmosphere",
      question_text="The 'atmospheric window' refers to the range of wavelengths:",
      options=opt("at which incoming solar radiation is fully absorbed by ozone", "8-14 μm at which the atmosphere is transparent to outgoing terrestrial radiation", "at which clouds reflect all incoming shortwave radiation", "at which carbon dioxide absorbs both incoming and outgoing radiation"),
      answer_key="B",
      explanation="Between about 8 and 14 μm, the atmosphere is transparent to outgoing terrestrial radiation and heat escapes to space. Clouds and water vapour can close this window — the reason cloudy nights are warmer.",
      source="NCERT Class XI Geography — 'Heat Budget'; Shankar IAS Environment — 'Climate'"),
    q(id="q-geo-003", year=2019, exam="UPSC Prelims 2019", subject="Geography", topic="Indian Soils",
      question_text="Laterite soil, heavily leached and poor in fertility, is best suited for:",
      options=opt("Wheat cultivation", "Cashew and tea plantations", "Sugarcane cultivation", "Bajra cultivation"),
      answer_key="B",
      explanation="Laterites (found in Kerala, Karnataka coast, Odisha highlands) are leached of silica and rich in iron — poor for crops but useful for cashew, tea, coffee and rubber with manuring.",
      source="NCERT Class XI — 'India: Soils'"),
    q(id="q-geo-004", year=2020, exam="UPSC Prelims 2020", subject="Geography", topic="Oceanography",
      question_text="Ocean currents in the open ocean are deflected from their straight path primarily because of:",
      options=opt("the Coriolis force", "salinity differences", "seafloor topography", "the gravitational pull of the Moon"),
      answer_key="A",
      explanation="The Coriolis effect deflects currents (rightward in the Northern Hemisphere), spinning them into gyres. The Moon's gravity drives tides, not currents' lateral deflection.",
      source="NCERT Class XI — 'Water (Oceans)'"),
    q(id="q-geo-005", year=2022, exam="UPSC Prelims 2022", subject="Geography", topic="Monsoon",
      question_text="The 'burst' of the monsoon refers to:",
      options=opt("the sudden withdrawal of the monsoon in September", "the onset of rains over Kerala in early June after a pre-onset dry spell", "breaks in the monsoon over central India", "cyclonic rainfall in the Bay of Bengal"),
      answer_key="B",
      explanation="'Burst' describes the dramatic onset — rain lashing Kerala in early June after a build-up — as the southwesterlies arrive in force.",
      source="NCERT Class XI — 'Indian Monsoon'"),
    q(id="q-geo-006", year=2018, exam="UPSC Prelims 2018", subject="Geography", topic="Jet Streams",
      question_text="Consider the following statements about jet streams:\n1. They are narrow bands of high-altitude, high-velocity winds.\n2. The subtropical westerly jet shifts north of the Himalayas with the withdrawal of the monsoon.\nWhich of the statements given above is/are correct?",
      options=opt("1 only", "2 only", "Both 1 and 2", "Neither 1 nor 2"),
      answer_key="C",
      explanation="Jet streams are narrow, meandering winds near the tropopause. With monsoon withdrawal, the subtropical westerly jet returns to the southern flank of the Himalayas — statement 2 is keyed with the standard NCERT linkage to monsoon onset/withdrawal.",
      source="NCERT Class XI — 'Indian Monsoon: Jet Streams'"),

    # --- Economy ---
    q(id="q-eco-001", year=2023, exam="UPSC Prelims 2023", subject="Economy", topic="Monetary Policy",
      question_text="Under the RBI's flexible inflation targeting framework, the inflation target is set at:",
      options=opt("4% with a tolerance band of +/- 2%", "3% with a tolerance band of +/- 1%", "5% with a tolerance band of +/- 2%", "2% with a tolerance band of +/- 2%"),
      answer_key="A",
      explanation="The Monetary Policy Committee targets CPI inflation of 4% with a ±2% band (2%–6%), under the RBI Act as amended in 2016.",
      source="Ramesh Singh, Indian Economy — 'Monetary Policy'; RBI Act 1934 (as amended)"),
    q(id="q-eco-002", year=2021, exam="UPSC Prelims 2021", subject="Economy", topic="Public Finance",
      question_text="Fiscal deficit is best defined as:",
      options=opt("total expenditure minus total receipts including borrowings", "total expenditure minus total receipts excluding borrowings", "revenue expenditure minus revenue receipts", "interest payments minus revenue receipts"),
      answer_key="B",
      explanation="Fiscal deficit = total expenditure − total receipts other than borrowings. It measures the government's total borrowing requirement; the revenue deficit covers only revenue accounts.",
      source="Ramesh Singh — 'Budget and Fiscal Deficits'"),
    q(id="q-eco-003", year=2022, exam="UPSC Prelims 2022", subject="Economy", topic="Digital Economy",
      question_text="Direct Benefit Transfer (DBT) in India primarily relies on which of the following for targeted delivery?\n1. Aadhaar-linked identity verification\n2. JAM trinity (Jan Dhan, Aadhaar, Mobile)\n3. Direct crediting of subsidy to bank accounts",
      options=opt("1 only", "1 and 2 only", "2 and 3 only", "1, 2 and 3"),
      answer_key="D",
      explanation="DBT uses Aadhaar authentication, the JAM infrastructure and direct account crediting to cut leakage in LPG, PM-KISAN and scholarship transfers.",
      source="Economic Survey — 'DBT and JAM'"),
    q(id="q-eco-004", year=2020, exam="UPSC Prelims 2020", subject="Economy", topic="FRBM",
      question_text="The FRBM Act, 2003 was enacted primarily to:",
      options=opt("regulate the stock market", "ensure fiscal discipline by setting deficit and debt targets", "fix the fiscal year", "regulate foreign direct investment"),
      answer_key="B",
      explanation="The Fiscal Responsibility and Budget Management Act mandated deficit reduction and debt targets to instil fiscal discipline, later amended (2018) to include a debt-to-GDP target and escape clauses.",
      source="Ramesh Singh — 'FRBM Act'"),
    q(id="q-eco-005", year=2019, exam="UPSC Prelims 2019", subject="Economy", topic="Industrial Policy",
      question_text="The Production Linked Incentive (PLI) scheme covers which of the following sectors?",
      options=opt("Only electronics manufacturing", "Only microprocessors and textiles", "Multiple sectors including electronics, pharmaceuticals, automobiles and textiles", "Only micro, small and medium enterprises"),
      answer_key="C",
      explanation="PLI spans 14 sectors — electronics/phones, pharma APIs, autos, textiles, drones, white goods, solar PV modules and more — incentivising incremental sales from domestic manufacture.",
      source="Economic Survey / PIB — 'PLI Schemes'"),
    q(id="q-eco-006", year=2018, exam="UPSC Prelims 2018", subject="Economy", topic="External Sector",
      question_text="Which of the following constitute the capital account of the balance of payments?\n1. Foreign direct investment\n2. Remittances from Indians working abroad\n3. External commercial borrowing",
      options=opt("1 and 2 only", "2 and 3 only", "1 and 3 only", "1, 2 and 3"),
      answer_key="C",
      explanation="FDI and ECBs are capital-account items. Worker remittances are recorded in the current account (invisibles/transfers).",
      source="Ramesh Singh — 'Balance of Payments'"),

    # --- Environment ---
    q(id="q-env-001", year=2022, exam="UPSC Prelims 2022", subject="Environment", topic="Wetlands",
      question_text="A Ramsar site is:",
      options=opt("a UNESCO World Heritage forest", "a wetland designated as of international importance under the Ramsar Convention", "a tiger reserve under Project Tiger", "a marine sanctuary under the Wildlife Act"),
      answer_key="B",
      explanation="Ramsar sites are wetlands of international importance under the 1971 Ramsar Convention; India has the largest network in Asia (85+ sites as of 2024).",
      source="Shankar IAS Environment — 'Wetlands'; PIB"),
    q(id="q-env-002", year=2021, exam="UPSC Prelims 2021", subject="Environment", topic="Ozone",
      question_text="The Montreal Protocol, often called the most successful environmental treaty, deals with:",
      options=opt("persistent organic pollutants", "substances that deplete the ozone layer", "transboundary hazardous waste", "mercury emissions"),
      answer_key="B",
      explanation="The Montreal Protocol (1987) phased out ozone-depleting substances (CFCs, HCFCs); its Kigali Amendment (2016) phases down HFCs. The Stockholm Convention covers POPs, Basel hazardous waste, Minamata mercury.",
      source="Shankar IAS Environment — 'Ozone Depletion'"),
    q(id="q-env-003", year=2020, exam="UPSC Prelims 2020", subject="Environment", topic="Coral Reefs",
      question_text="Coral bleaching occurs when:",
      options=opt("corals are eaten by crown-of-thorns starfish", "corals expel their symbiotic zooxanthellae under thermal stress", "corals absorb excess carbon dioxide directly", "corals are buried by river silt only"),
      answer_key="B",
      explanation="Under heat stress corals expel their symbiotic algae (zooxanthellae), losing both colour and their main energy source — the leading cause of mass bleaching on the Great Barrier Reef and in the Lakshadweep.",
      source="Shankar IAS Environment — 'Coral Reefs'"),
    q(id="q-env-004", year=2023, exam="UPSC Prelims 2023", subject="Environment", topic="Climate Policy",
      question_text="India's Carbon Credit Trading Scheme (CCTS) is designed to:",
      options=opt("subsidise renewable energy installations", "create a domestic compliance carbon market by trading carbon credit certificates", "tax carbon-intensive imports at the border", "auction forest carbon offsets to states only"),
      answer_key="B",
      explanation="The CCTS (under the Energy Conservation Act amendments, 2022) creates a compliance carbon market: entities get greenhouse-gas emission intensity targets and trade carbon credit certificates.",
      source="PIB — 'Carbon Credit Trading Scheme'; Economic Survey"),
    q(id="q-env-005", year=2019, exam="UPSC Prelims 2019", subject="Environment", topic="Species Conservation",
      question_text="In the IUCN Red List, a species whose population is at risk of becoming extinct in the wild in the near future is classified as:",
      options=opt("Extinct in the Wild", "Critically Endangered", "Endangered", "Vulnerable"),
      answer_key="C",
      explanation="IUCN categories in escalating risk: Least Concern → Near Threatened → Vulnerable → Endangered → Critically Endangered → Extinct in the Wild → Extinct.",
      source="Shankar IAS Environment — 'IUCN Red List'"),
    q(id="q-env-006", year=2018, exam="UPSC Prelims 2018", subject="Environment", topic="Mangroves",
      question_text="Consider the following statements about mangroves:\n1. They are found in the intertidal zones of tropical and subtropical coasts.\n2. The Sundarbans host India's largest mangrove cover.\nWhich of the statements given above is/are correct?",
      options=opt("1 only", "2 only", "Both 1 and 2", "Neither 1 nor 2"),
      answer_key="C",
      explanation="Mangroves are salt-tolerant intertidal forests of tropical/subtropical coasts; the Sundarbans (West Bengal) hold India's largest mangrove extent, per ISFR reports.",
      source="Shankar IAS Environment — 'Mangroves'; ISFR"),

    # --- Science & Technology ---
    q(id="q-sci-001", year=2023, exam="UPSC Prelims 2023", subject="Science & Technology", topic="Quantum Technology",
      question_text="In quantum computing, a 'qubit' differs from a classical bit in that it can:",
      options=opt("exist only in state 0", "exist in a superposition of states 0 and 1", "be copied without disturbing its state", "transmit information faster than light"),
      answer_key="B",
      explanation="A qubit can exist in superposition of |0⟩ and |1⟩, and entangle with other qubits — but it cannot be copied (no-cloning theorem) or signal faster than light.",
      source="PIB — 'National Quantum Mission'"),
    q(id="q-sci-002", year=2021, exam="UPSC Prelims 2021", subject="Science & Technology", topic="Vaccines",
      question_text="mRNA vaccines work by:",
      options=opt("injecting weakened live virus", "delivering messenger RNA instructing human cells to build a viral protein that triggers immunity", "injecting antibodies produced in horses", "modifying human DNA permanently"),
      answer_key="B",
      explanation="mRNA vaccines deliver mRNA encoding a viral antigen (e.g., spike protein); the recipient's own cells produce it, eliciting an immune response. The mRNA degrades and never edits DNA.",
      source="NCERT/Science Reporter — 'Vaccines'"),
    q(id="q-sci-003", year=2022, exam="UPSC Prelims 2022", subject="Science & Technology", topic="Gene Editing",
      question_text="CRISPR-Cas9, for which the Nobel Prize in Chemistry 2020 was awarded, is a tool for:",
      options=opt("protein folding prediction", "targeted genome editing", "mRNA stabilisation", "satellite navigation"),
      answer_key="B",
      explanation="CRISPR-Cas9 enables precise, targeted cutting/editing of DNA — discovered by Emmanuelle Charpentier and Jennifer Doudna (Nobel Chemistry 2020).",
      source="Nobel Prize materials; PIB — genome editing in India"),
    q(id="q-sci-004", year=2020, exam="UPSC Prelims 2020", subject="Science & Technology", topic="Space Technology",
      question_text="NavIC, India's regional satellite navigation system, provides coverage over:",
      options=opt("the entire globe", "India and up to 1,500 km beyond its borders", "only the Himalayan region", "the Indian Ocean beyond 5,000 km"),
      answer_key="B",
      explanation="NavIC (IRNSS) covers India and ~1,500 km beyond — a regional system of 7 satellites, unlike global constellations GPS/GLONASS/Galileo.",
      source="ISRO — 'NavIC'"),
    q(id="q-sci-005", year=2019, exam="UPSC Prelims 2019", subject="Science & Technology", topic="Materials",
      question_text="Graphene, a single layer of carbon atoms, is known for its:\n1. Exceptional electrical conductivity\n2. Very high tensile strength\nWhich of the statements given above is/are correct?",
      options=opt("1 only", "2 only", "Both 1 and 2", "Neither 1 nor 2"),
      answer_key="C",
      explanation="Graphene is an excellent conductor and ~200x stronger than steel by weight — the basis for the National Graphene Mission proposals.",
      source="PIB — graphene research"),
    q(id="q-sci-006", year=2018, exam="UPSC Prelims 2018", subject="Science & Technology", topic="Digital Tech",
      question_text="Blockchain technology is best described as:",
      options=opt("a centralised database managed by a single bank", "a distributed, append-only ledger secured by cryptography and consensus", "an encryption standard for emails", "a type of cloud storage provider"),
      answer_key="B",
      explanation="A blockchain is a distributed, append-only ledger: blocks cryptographically chained and validated by consensus across nodes — no central custodian required.",
      source="NITI Aayog — 'Blockchain: India Strategy'"),

    # --- Current-affairs linked MCQs ---
    q(id="q-ca-001", kind="ca", ca_id="ca-001", exam="Prelims Pointer", subject="Polity", topic="International Groupings",
      question_text="With reference to BRICS, consider the following statements:\n1. BRICS expansion in 2024 admitted new members including Egypt, Ethiopia and Iran.\n2. The New Development Bank is headquartered in Shanghai.\nWhich of the statements given above is/are correct?",
      options=opt("1 only", "2 only", "Both 1 and 2", "Neither 1 nor 2"),
      answer_key="C",
      explanation="BRICS expanded from January 2024 (Egypt, Ethiopia, Iran, Saudi Arabia, UAE among invitees), and the New Development Bank, established 2014, is headquartered in Shanghai.",
      source="PIB; MEA briefings",
      trap_note="Watch which invitees actually took up membership vs declined — UPSC loves the difference."),
    q(id="q-ca-002", kind="ca", ca_id="ca-002", exam="Prelims Pointer", subject="Science & Technology", topic="Space Missions",
      question_text="Gaganyaan, India's human spaceflight programme, is executed by ISRO with which of the following objectives?\n1. Demonstrate human spaceflight to low Earth orbit\n2. Establish a permanent lunar base\nWhich of the statements given above is/are correct?",
      options=opt("1 only", "2 only", "Both 1 and 2", "Neither 1 nor 2"),
      answer_key="A",
      explanation="Gaganyaan targets demonstration of crewed flight to LEO (~400 km, 3 crew). A permanent lunar base is not its objective.",
      source="ISRO; PIB",
      trap_note="Scope inflation trap: attaching lunar/Mars ambitions to LEO missions."),
    q(id="q-ca-003", kind="ca", ca_id="ca-003", exam="Prelims Pointer", subject="Polity", topic="Data Protection",
      question_text="The Digital Personal Data Protection Act, 2023 provides for:\n1. Consent-based processing of personal data\n2. A Data Protection Board of India\nWhich of the statements given above is/are correct?",
      options=opt("1 only", "2 only", "Both 1 and 2", "Neither 1 nor 2"),
      answer_key="C",
      explanation="The DPDP Act, 2023 rests on consent-based processing and establishes the Data Protection Board of India to adjudicate breaches.",
      source="PIB — 'DPDP Act 2023'",
      trap_note="Pair the Act with its authority: DPDP-Board, IT Act-Adjudicating Officers, RTIC-ICs."),
    q(id="q-ca-004", kind="ca", ca_id="ca-004", exam="Prelims Pointer", subject="Economy", topic="Semiconductors",
      question_text="The India Semiconductor Mission offers fiscal support for which of the following?\n1. Semiconductor fabrication plants\n2. Display fabrication units\n3. Design-linked incentives for chip design",
      options=opt("1 and 2 only", "2 and 3 only", "1 and 3 only", "1, 2 and 3"),
      answer_key="D",
      explanation="The India Semiconductor Mission (₹76,000 crore) covers fabs, display fabs, ATMP/OSAT units and design-linked incentives — the full value chain.",
      source="PIB — 'India Semiconductor Mission'"),
    q(id="q-ca-005", kind="ca", ca_id="ca-005", exam="Prelims Pointer", subject="Environment", topic="Green Energy",
      question_text="Under the National Green Hydrogen Mission, 'green hydrogen' is hydrogen produced using:",
      options=opt("coal gasification with carbon capture", "electrolysis powered by renewable electricity", "steam reforming of natural gas", "nuclear electrolysis only"),
      answer_key="B",
      explanation="Green hydrogen is made by electrolysis of water powered by renewables. Grey hydrogen uses unabated natural-gas reforming; blue adds carbon capture.",
      source="PIB — 'National Green Hydrogen Mission'",
      trap_note="Colour taxonomy of hydrogen (grey/blue/green) is a repeat prelims pointer."),
    q(id="q-ca-006", kind="ca", ca_id="ca-006", exam="Prelims Pointer", subject="Environment", topic="Wetlands",
      question_text="Consider the following statements about Ramsar designation in India:\n1. The State Wetland Authorities oversee conservation of notified wetlands.\n2. Ramsar designation permits no human use of the wetland whatsoever.\nWhich of the statements given above is/are correct?",
      options=opt("1 only", "2 only", "Both 1 and 2", "Neither 1 nor 2"),
      answer_key="A",
      explanation="State Wetland Authorities implement the Wetlands (Conservation and Management) Rules; Ramsar designation is 'wise use' — it does NOT prohibit sustainable human use (statement 2's 'no human use whatsoever' is the trap).",
      source="MoEFCC; Ramsar Convention text",
      trap_note="Absolute-word trap: 'no human use whatsoever' — Ramsar is wise-use, not exclusion."),
]

CA_ARTICLES = [
    dict(id="ca-001", date=d(0), priority="must_read", category="GS-2", gs_tags=["GS-2", "Prelims Pointer"], source="The Hindu / MEA",
         title="India hands over BRICS chairmanship to China after Jaipur Sherpas meet",
         summary="India formally handed over the BRICS chairmanship to China following the fourth meeting of BRICS Sherpas and Sous-Sherpas in Jaipur, closing a year of India-led agenda-setting on multilateral reform and digital public infrastructure.",
         body="India formally handed over the BRICS chairmanship to China following the conclusion of the fourth meeting of BRICS Sherpas and Sous-Sherpas in Jaipur. The Indian chairship year pushed three priorities: reform of the UN Security Council and multilateral institutions, sharing of Digital Public Infrastructure (DPI) models such as UPI and DigiLocker with the Global South, and climate finance.\n\nThe Jaipur Sherpa meet finalised the leaders' declaration inputs and reviewed the expansion pipeline after the 2024 admission of Egypt, Ethiopia, Iran and the UAE. India used the platform to press for the New Development Bank's local-currency lending and for a BRICS interoperable payments corridor.\n\nFor the exam: track which members actually took up membership versus merely being invited — UPSC has asked the difference twice now.",
         key_points=["Fourth BRICS Sherpas meeting held in Jaipur; chairship passes to China", "India's agenda: UNSC reform, DPI sharing, climate finance", "New Development Bank: Shanghai HQ, 2014, local-currency lending"]),
    dict(id="ca-002", date=d(1), priority="important", category="GS-3", gs_tags=["GS-3", "Prelims Pointer"], source="ISRO / PIB",
         title="ISRO completes key uncrewed Gaganyaan abort test",
         summary="ISRO demonstrated the Crew Escape System's reliability in a high-altitude abort test — the second-to-last milestone before the first crewed Gaganyaan flight window opens.",
         body="ISRO successfully conducted a high-altitude abort demonstration for Gaganyaan, validating the Crew Escape System that pulls the crew module away from the launch vehicle within milliseconds of an emergency.\n\nThe test follows the TV-D1 and integrated air-drop rehearsals, and clears the path for the first uncrewed orbital flight carrying Vyommitra, the humanoid test 'astronaut'. The mission architecture targets a low Earth orbit of about 400 km with a three-member crew.\n\nLink it to prelims: Gaganyaan is a LEO demonstration — it has no lunar-base objective; that distinction is a classic option trap.",
         key_points=["Crew Escape System validated in high-altitude abort test", "Vyommitra humanoid to fly on uncrewed mission", "Gaganyaan = LEO (~400 km), 3-crew demonstration"]),
    dict(id="ca-003", date=d(2), priority="must_read", category="GS-2", gs_tags=["GS-2", "GS-3"], source="PIB",
         title="DPDP Rules notified: Data Protection Board process operationalised",
         summary="With the draft DPDP Rules notified, the operational layer of the Digital Personal Data Protection Act, 2023 — consent managers, breach notice timelines and the Data Protection Board's procedures — moves into force.",
         body="The government notified the rules operationalising the Digital Personal Data Protection Act, 2023. The rules define how 'consent managers' register with the Board, the timeline for breach notification to affected users, and duties of data fiduciaries for children's data.\n\nThree mains-ready angles: (1) consent fatigue and the asymmetry between users and platforms; (2) the Board's design — an adjudicating body inside the executive raises separation-of-powers questions; (3) comparison with the EU's GDPR enforcement record.\n\nPrelims pointer: pair each Act with its authority — DPDP Act, 2023 ↔ Data Protection Board of India.",
         key_points=["DPDP Rules operationalise consent managers and breach timelines", "Board-in-executive design raises separation-of-powers debate", "Compare with GDPR's supervisory-authority model"]),
    dict(id="ca-004", date=d(3), priority="important", category="GS-3", gs_tags=["GS-3"], source="Economic Times / PIB",
         title="Semiconductor Mission clears firstMade-in-India chip milestone",
         summary="The first 'Made-in-India' commercial chip lot rolled out of a pilot ATMP line, as the India Semiconductor Mission's incentive round moved from MoUs to wafer starts.",
         body="The first commercial batch of chips assembled, tested, marked and packaged (ATMP) on Indian soil shipped to customers, a milestone under the India Semiconductor Mission's ₹76,000-crore incentive architecture.\n\nThe mission spans the full value chain: semiconductor fabs, display fabs, ATMP/OSAT units and design-linked incentives (DLI) for fabless startups. Colleges' B.Tech curricula are being upgraded under a chips-to-startup programme.\n\nMains angle: compare India's incentive-led entry with China's scale-led and Taiwan's foundry-led strategies; assess whether ATMP-first is a sensible beachhead.",
         key_points=["First ATMP-based commercial chip lot shipped", "ISM covers fabs, display fabs, ATMP/OSAT, DLI", "Chips-to-Startup programme upgrades college curricula"]),
    dict(id="ca-005", date=d(4), priority="useful", category="GS-3", gs_tags=["GS-3", "Prelims Pointer"], source="PIB / MNRE",
         title="Green Hydrogen Mission auctions first electrolyser manufacturing capacity",
         summary="The National Green Hydrogen Mission auctioned its first electrolyser manufacturing tranche, coupling ₹19,744 crore of incentives with a 5 MMT annual production target by 2030.",
         body="The Mission auctioned the first tranche of electrolyser manufacturing support, targeting domestic production of the equipment that splits water using renewable power — the cost centre of green hydrogen.\n\nThe Mission targets 5 million tonnes of annual green hydrogen capacity by 2030, 125 GW of added renewable capacity, and export-oriented 'hydrogen hubs' at major ports. SIGHT incentives cover both electrolyser makers and hydrogen producers.\n\nPrelims pointer: hydrogen colour taxonomy — grey (natural gas reforming, unabated), blue (with carbon capture), green (renewable electrolysis).",
         key_points=["First electrolyser manufacturing auction under SIGHT", "Target: 5 MMT green H2/year by 2030, 125 GW renewables", "Hydrogen hubs planned at major ports"]),
    dict(id="ca-006", date=d(5), priority="low", category="Prelims Pointer", gs_tags=["Prelims Pointer", "GS-1"], source="MoEFCC",
         title="Three more wetlands get Ramsar designation; India's count crosses 90",
         summary="MoEFCC announced Ramsar designation for three more wetlands, taking India past 90 sites — the largest Ramsar network in Asia — even as the 'wise use' versus 'no use' confusion keeps resurfacing in prelims.",
         body="Three wetlands — spanning two states — received Ramsar designation, extending India's network past 90 sites, the largest in Asia. The sites were chosen for waterbird populations, fish diversity and flood-buffering services.\n\nDesignation does not fence the wetland off: the Ramsar Convention's 'wise use' principle explicitly contemplates sustainable human use, administered in India through State Wetland Authorities under the Wetlands (Conservation and Management) Rules, 2017.\n\nTrap alert: any option saying Ramsar status 'prohibits all human use' is wrong — that language belongs to strict protected areas, not Ramsar sites.",
         key_points=["India crosses 90 Ramsar sites — largest network in Asia", "Ramsar = 'wise use', not absolute exclusion", "Administered via State Wetland Authorities, Rules 2017"]),
]

SECTION_OF = {"ca-001": "International", "ca-002": "Science & Tech", "ca-003": "Polity & Governance",
              "ca-004": "Economy", "ca-005": "Environment", "ca-006": "Environment"}

MORE_CA = [
    dict(id="ca-007", date=d(0), priority="must_read", section="Economy", category="GS-3", gs_tags=["GS-3", "Prelims Pointer"], source="RBI / PIB",
         title="RBI holds repo rate, shifts stance to 'neutral' as inflation cools",
         summary="The Monetary Policy Committee kept the repo rate unchanged and moved its stance to neutral, signalling room for easing as CPI inflation settles inside the 2–6% tolerance band.",
         body="The six-member Monetary Policy Committee voted to hold the policy repo rate and changed its stance from 'withdrawal of accommodation' to 'neutral'. Headline CPI inflation has stayed within the 4% ± 2% target band for several months, helped by softer food prices.\n\nThe RBI also retained its GDP growth projection and flagged global commodity volatility as the key upside risk to inflation.\n\nPrelims pointer: the MPC is a statutory body under the RBI Act, 1934 (amended 2016); the inflation target is set by the Government in consultation with the RBI every five years.",
         key_points=["Repo rate unchanged; stance moved to neutral", "Inflation target: 4% CPI with ±2% band", "MPC: statutory, 6 members, Governor has casting vote"], media=[]),
    dict(id="ca-008", date=d(0), priority="important", section="National", category="GS-2", gs_tags=["GS-2"], source="PIB",
         title="One Nation One Election: JPC begins clause-by-clause review of simultaneous polls Bills",
         summary="The Joint Parliamentary Committee on simultaneous elections began clause-by-clause scrutiny of the Constitution (129th Amendment) Bill and the Union Territories Laws (Amendment) Bill.",
         body="The JPC examining simultaneous elections to the Lok Sabha and State Assemblies began clause-by-clause scrutiny. The Bill proposes inserting Article 82A and amending Articles 83, 172 and 327.\n\nMains angles: federalism concerns, cost and governance-continuity arguments, the Kovind Committee's recommendations, and the question of mid-term dissolution.\n\nPrelims pointer: the proposal does not cover local bodies in the first phase.",
         key_points=["Proposed new Article 82A", "Amends Articles 83, 172, 327", "Based on Ram Nath Kovind Committee report"], media=[]),
    dict(id="ca-009", date=d(1), priority="important", section="International", category="GS-2", gs_tags=["GS-2"], source="MEA",
         title="India and EU conclude key chapter of Free Trade Agreement talks",
         summary="India and the European Union closed negotiations on several chapters of the long-pending FTA, including customs facilitation and SMEs, while market access for autos and wine remains open.",
         body="Negotiators from India and the EU concluded chapters on customs and trade facilitation, SMEs and dispute settlement. Talks on market access for automobiles, wines and spirits, and on the EU's Carbon Border Adjustment Mechanism (CBAM), continue.\n\nThe FTA is negotiated alongside an Investment Protection Agreement and a Geographical Indications agreement.\n\nMains: assess CBAM's impact on Indian steel and aluminium exporters.",
         key_points=["Chapters closed: customs, SMEs, dispute settlement", "Open: autos, wine, CBAM", "Parallel IPA and GI agreements"], media=[]),
    dict(id="ca-010", date=d(1), priority="useful", section="Sports & Awards", category="Prelims Pointer", gs_tags=["Prelims Pointer"], source="PIB",
         title="National Sports Awards announced; Khel Ratna for four athletes",
         summary="The Ministry of Youth Affairs and Sports announced the Major Dhyan Chand Khel Ratna and Arjuna Awards, with the Khel Ratna going to four athletes across chess, hockey, para-athletics and shooting.",
         body="The Major Dhyan Chand Khel Ratna Award, India's highest sporting honour, was conferred on four athletes. Arjuna Awards went to 32 sportspersons, and Dronacharya Awards to coaches.\n\nPrelims pointer: the Khel Ratna was renamed after Major Dhyan Chand in 2021; the Maulana Abul Kalam Azad Trophy goes to the best-performing university.",
         key_points=["Khel Ratna renamed after Dhyan Chand in 2021", "MAKA Trophy: best university in sports", "Dronacharya: coaches; Arjuna: consistent performance"], media=[]),
    dict(id="ca-011", date=d(2), priority="must_read", section="Editorial", category="GS-4", gs_tags=["GS-4", "GS-2"], source="The Indian Express (Editorial)",
         title="Editorial: Civil services need integrity systems, not just integrity pledges",
         summary="Lateral entry debates miss the larger point — India's civil services need institutional integrity architecture: asset disclosure that is verified, protected whistle-blowing, and performance-linked postings.",
         body="Integrity in public service is often framed as a personal virtue. The editorial argues it must also be a system property: verified asset declarations, functioning Lokpal benches, a strengthened Whistle Blowers Protection Act and transparent transfer policies.\n\nFor GS-4: link to the Nolan principles, the 2nd ARC's 4th report on ethics in governance, and the case for a code of ethics distinct from a code of conduct.\n\nUse in essays: 'Character is the highest ornament' — but institutions are its scaffolding.",
         key_points=["Integrity as system design, not only personal virtue", "2nd ARC 4th Report: Ethics in Governance", "Nolan's seven principles of public life"], media=[]),
    dict(id="ca-012", date=d(3), priority="useful", section="Science & Tech", category="GS-3", gs_tags=["GS-3"], source="DST / PIB",
         title="National Quantum Mission funds first quantum communication testbed",
         summary="Under the National Quantum Mission, DST funded a 500-km quantum key distribution testbed linking two research hubs — a step toward secure government communications.",
         body="The National Quantum Mission (2023–31, ₹6,003 crore) funded India's first long-distance QKD testbed. The mission has four thematic hubs: computing, communication, sensing & metrology, and materials & devices.\n\nPrelims pointer: QKD relies on the no-cloning theorem — any eavesdropping disturbs the quantum state and is detectable.",
         key_points=["NQM: 2023–31, ₹6,003 crore, 4 T-Hubs", "QKD security from the no-cloning theorem", "Target: 50–1000 physical-qubit computers"], media=[]),
    dict(id="ca-013", date=d(4), priority="important", section="Polity & Governance", category="GS-2", gs_tags=["GS-2", "Prelims Pointer"], source="Supreme Court / The Hindu",
         title="Supreme Court: Governor cannot sit indefinitely on Bills passed by the Assembly",
         summary="The Supreme Court held that a Governor must act on Bills within a reasonable time under Article 200 and cannot exercise a 'pocket veto', setting timelines for assent, return or reservation.",
         body="In a ruling on a State's petition, the Court held that under Article 200 the Governor has three options — assent, withhold and return, or reserve for the President — and must exercise them within a reasonable time. Withholding assent without returning the Bill is not permitted.\n\nMains angle: cooperative federalism, the Sarkaria and Punchhi Commission recommendations on the Governor's role.",
         key_points=["Article 200: assent / return / reserve", "No 'pocket veto' for Governors", "Sarkaria & Punchhi on Governor's role"], media=[]),
    dict(id="ca-014", date=d(6), priority="low", section="National", category="GS-1", gs_tags=["GS-1"], source="Ministry of Culture",
         title="Three Indian sites added to UNESCO's tentative World Heritage list",
         summary="India added three cultural sites to UNESCO's tentative list, a prerequisite for future nomination, taking its tentative entries past 60.",
         body="The Archaeological Survey of India submitted three sites for UNESCO's tentative list. A site must be on the tentative list for at least a year before a full nomination dossier is considered by the World Heritage Committee.\n\nPrelims pointer: India has 43 inscribed World Heritage Sites (35 cultural, 7 natural, 1 mixed — Khangchendzonga).",
         key_points=["Tentative list precedes nomination", "Khangchendzonga: India's only mixed site", "World Heritage Committee decides inscription"], media=[]),
]


MAINS_QUESTIONS = [
    dict(id="mq-001", date=d(0), paper="GS-2", subject="Polity", topic="Fiscal Federalism", directive="Examine", marks=15, word_limit=250,
         question_text="Examine the role of the Finance Commission in maintaining fiscal federalism in India. How do its recommendations balance the demands of equity and efficiency in tax devolution?"),
    dict(id="mq-002", date=d(1), paper="GS-1", subject="History", topic="Modern India", directive="Discuss", marks=10, word_limit=150,
         question_text="Discuss the nature of the Revolt of 1857. Was it merely a sepoy mutiny, or the first organized expression of Indian nationalism? Argue with evidence."),
    dict(id="mq-003", date=d(2), paper="GS-3", subject="Environment", topic="Energy Transition", directive="Analyse", marks=15, word_limit=250,
         question_text="Analyse the potential of green hydrogen in India's energy transition. What are the key challenges in scaling up its production and adoption?"),
]

CANNED_EVALUATION = dict(
    band=5.5, band_label="Interview Level",
    rubric=[
        dict(criterion="Hook & Intro", score=7, max=10, comment="Opens with the constitutional mandate — a concrete hook would lift it further."),
        dict(criterion="Core Thesis & Direct Answer", score=6, max=10, comment="Thesis present but devolution formula discussed late."),
        dict(criterion="Institutional & Constitutional Backing", score=7, max=10, comment="Articles 280 and 246 cited correctly."),
        dict(criterion="Current Affairs & Case Examples", score=4, max=10, comment="No post-2022 example: cite the 15th FC's 41% devolution and GST compensation disputes."),
        dict(criterion="Structural Flow & Headings", score=6, max=10, comment="Flow is logical but no sub-headings or diagram of the devolution mechanism."),
        dict(criterion="Language & Tone", score=7, max=10, comment="Clear, exam-appropriate language."),
        dict(criterion="Forward-looking Conclusion", score=5, max=10, comment="Conclusion repeats the intro; add a forward line on cooperative federalism."),
    ],
    key_findings=[
        "Institutional depth is your strength — Art 280 and the FC's quasi-judicial character are well used.",
        "No current-affairs example after 2022: 15th FC devolution (41%) and the GST compensation end-date dispute are high-value additions.",
        "A small diagram (Union taxes → FC formula → States) would lift Structure to 8/10.",
    ],
    upgrade_plan=[
        dict(impact="high", title="Add one post-2022 fiscal-federalism case", detail="Weave the 15th FC's 41% vertical devolution and the end of GST compensation into the body.", example="The 15th FC raised vertical devolution to 41% of the divisible pool, yet cesses outside the pool eroded it in practice."),
        dict(impact="high", title="Draw a devolution diagram", detail="A 5-line flow diagram of Union taxes → FC formula → States earns structure marks fast.", example=""),
        dict(impact="medium", title="Close with a forward-looking line", detail="End on institutional trust rather than a summary.", example="Fiscal federalism will be judged not by the size of the pie, but by the fairness of its slices."),
    ],
    summary="A solid institutional core with missing current-affairs anchoring. Two high-impact fixes could push this from 5.5 to 6.5-7 — squarely in the interview-call zone.",
)


STARTER_SOURCE = "Original exam-style practice; not an official past-paper question."
STARTER_GROUPS = [
    {
        "test": {
            "id": "t-starter-state-pcs", "title": "State PCS Foundations — Original Practice",
            "description": "Original state-services practice questions on constitutional institutions and local governance.",
            "subject": "Polity", "exam_category": "State PCS (RAS/UPPSC/BPSC/MPPSC)",
            "kind": "sectional", "difficulty": "medium", "duration_mins": 12,
            "marks_per_q": 2, "negative": 0.5,
            "question_ids": ["q-starter-state-001", "q-starter-state-002", "q-starter-state-003", "q-starter-state-004"],
        },
        "questions": [
            q(id="q-starter-state-001", kind="ai", exam="State PCS style practice", subject="Polity", topic="Panchayati Raj",
              question_text="Under the Constitution, which body is required to review the financial position of Panchayats in a State?",
              options=opt("State Finance Commission", "Election Commission of India", "Finance Commission of India alone", "State Public Service Commission"),
              answer_key="A", explanation="Article 243-I provides for a State Finance Commission to review the financial position of Panchayats and recommend principles for sharing state revenues and grants.",
              source=STARTER_SOURCE, trap_note="Do not confuse the State Finance Commission with the constitutional Finance Commission, which makes recommendations to the Union and States."),
            q(id="q-starter-state-002", kind="ai", exam="State PCS style practice", subject="Polity", topic="High Courts",
              question_text="A High Court may issue writs under Article 226 for which purpose?",
              options=opt("Only to enforce Fundamental Rights", "To enforce Fundamental Rights and for any other purpose", "Only on a reference from the Supreme Court", "Only against Union authorities"),
              answer_key="B", explanation="Article 226 gives High Courts writ jurisdiction to enforce Fundamental Rights and for other purposes. Its territorial and subject-matter limits still apply.",
              source=STARTER_SOURCE, trap_note="The word 'only' is the trap: Article 226 is wider in purpose than Article 32."),
            q(id="q-starter-state-003", kind="ai", exam="State PCS style practice", subject="Polity", topic="Governor",
              question_text="Who appoints the Governor of a State under the Constitution of India?",
              options=opt("Chief Minister of the State", "State Legislature", "President of India", "Chief Justice of the High Court"),
              answer_key="C", explanation="Article 155 provides that the Governor is appointed by the President by warrant under the President's hand and seal.",
              source=STARTER_SOURCE, trap_note="Distinguish appointment by the President from the Governor's constitutional role as the State's executive head."),
            q(id="q-starter-state-004", kind="ai", exam="State PCS style practice", subject="Polity", topic="Panchayati Raj",
              question_text="The Eleventh Schedule, associated with Panchayats, contains how many subjects?",
              options=opt("18", "22", "29", "30"),
              answer_key="C", explanation="The Eleventh Schedule contains 29 subjects that may be devolved to Panchayats by State legislatures under Article 243G.",
              source=STARTER_SOURCE, trap_note="A common mix-up is the Twelfth Schedule, which lists 18 matters for Municipalities."),
        ],
    },
    {
        "test": {
            "id": "t-starter-ssc", "title": "SSC CGL Quant Starter — Original Practice",
            "description": "Original quantitative aptitude practice with worked solutions and common calculation traps.",
            "subject": "Quantitative Aptitude", "exam_category": "SSC (CGL/CHSL/CPO)",
            "kind": "sectional", "difficulty": "easy", "duration_mins": 12,
            "marks_per_q": 2, "negative": 0.5,
            "question_ids": ["q-starter-ssc-001", "q-starter-ssc-002", "q-starter-ssc-003", "q-starter-ssc-004"],
        },
        "questions": [
            q(id="q-starter-ssc-001", kind="ai", exam="SSC-style practice", subject="Quantitative Aptitude", topic="Percentages",
              question_text="What is 25% of 480?",
              options=opt("96", "110", "120", "125"),
              answer_key="C", explanation="25% is one-fourth. Therefore, 480 ÷ 4 = 120.",
              source=STARTER_SOURCE, trap_note="Convert 25% to 1/4 before multiplying; do not subtract 25 from 480."),
            q(id="q-starter-ssc-002", kind="ai", exam="SSC-style practice", subject="Quantitative Aptitude", topic="Simple Interest",
              question_text="Find the simple interest on ₹5,000 at 8% per annum for 2 years.",
              options=opt("₹400", "₹800", "₹1,000", "₹1,600"),
              answer_key="B", explanation="Simple interest = P × R × T / 100 = 5,000 × 8 × 2 / 100 = ₹800.",
              source=STARTER_SOURCE, trap_note="The principal is not added to the simple interest; avoid using the compound-interest formula."),
            q(id="q-starter-ssc-003", kind="ai", exam="SSC-style practice", subject="Reasoning", topic="Number Series",
              question_text="Find the next number: 3, 8, 15, 24, 35, __.",
              options=opt("44", "46", "48", "50"),
              answer_key="C", explanation="The successive differences are 5, 7, 9 and 11. The next difference is 13, so 35 + 13 = 48.",
              source=STARTER_SOURCE, trap_note="Check the difference sequence before assuming a fixed multiplier."),
            q(id="q-starter-ssc-004", kind="ai", exam="SSC-style practice", subject="Quantitative Aptitude", topic="Ratio",
              question_text="The ratio of two quantities is 3:5 and their sum is 64. What is the larger quantity?",
              options=opt("24", "32", "40", "48"),
              answer_key="C", explanation="The ratio has 8 equal parts. Each part is 64 ÷ 8 = 8, so the larger quantity is 5 × 8 = 40.",
              source=STARTER_SOURCE, trap_note="Use the total number of ratio parts (3 + 5), not the difference between the terms."),
        ],
    },
    {
        "test": {
            "id": "t-starter-banking", "title": "Banking Awareness Starter — Original Practice",
            "description": "Original banking-awareness questions on RBI tools, payment systems and deposit protection.",
            "subject": "Economy", "exam_category": "Banking (IBPS/SBI/RBI)",
            "kind": "sectional", "difficulty": "medium", "duration_mins": 12,
            "marks_per_q": 2, "negative": 0.5,
            "question_ids": ["q-starter-bank-001", "q-starter-bank-002", "q-starter-bank-003", "q-starter-bank-004"],
        },
        "questions": [
            q(id="q-starter-bank-001", kind="ai", exam="Banking exam style practice", subject="Economy", topic="Monetary Policy",
              question_text="In a repo transaction, which institution typically borrows funds from the RBI against eligible securities?",
              options=opt("A commercial bank", "A household", "A State legislature", "A stock exchange"),
              answer_key="A", explanation="Under the repo arrangement, eligible banks borrow short-term funds from the RBI against securities, subject to the applicable framework.",
              source=STARTER_SOURCE, trap_note="Repo is a liquidity facility for banks; do not reverse the borrower and lender."),
            q(id="q-starter-bank-002", kind="ai", exam="Banking exam style practice", subject="Economy", topic="Cash Reserve Ratio",
              question_text="Cash Reserve Ratio (CRR) requires a bank to maintain a prescribed share of its net demand and time liabilities as cash balance with whom?",
              options=opt("RBI", "SEBI", "NABARD only", "The Ministry of Finance"),
              answer_key="A", explanation="Banks maintain the CRR cash balance with the Reserve Bank of India as prescribed under the applicable banking regulations.",
              source=STARTER_SOURCE, trap_note="CRR is maintained as cash with RBI; statutory liquidity requirements are a separate concept."),
            q(id="q-starter-bank-003", kind="ai", exam="Banking exam style practice", subject="Economy", topic="Deposit Insurance",
              question_text="What is the current maximum DICGC insurance cover for a depositor at one bank, including principal and interest?",
              options=opt("₹1 lakh", "₹2 lakh", "₹5 lakh", "₹10 lakh"),
              answer_key="C", explanation="DICGC deposit insurance is up to ₹5 lakh per depositor per bank in the same right and capacity, including principal and interest.",
              source=STARTER_SOURCE, trap_note="The limit is per depositor per bank, not per account."),
            q(id="q-starter-bank-004", kind="ai", exam="Banking exam style practice", subject="Economy", topic="Digital Payments",
              question_text="Which statement about NEFT is correct?",
              options=opt("It is available only on bank working days", "It operates 24x7 throughout the year", "It is limited to cash deposits", "It is operated by SEBI"),
              answer_key="B", explanation="NEFT is available round the clock throughout the year; transactions are processed in batches at regular intervals.",
              source=STARTER_SOURCE, trap_note="Do not confuse NEFT's 24x7 availability with older limited-hours banking schedules."),
        ],
    },
    {
        "test": {
            "id": "t-starter-cds", "title": "CDS General Studies Starter — Original Practice",
            "description": "Original defence-exam-style questions on the Constitution, services and national institutions.",
            "subject": "General", "exam_category": "Defence (CDS/NDA/AFCAT)",
            "kind": "sectional", "difficulty": "medium", "duration_mins": 12,
            "marks_per_q": 2, "negative": 0.5,
            "question_ids": ["q-starter-cds-001", "q-starter-cds-002", "q-starter-cds-003", "q-starter-cds-004"],
        },
        "questions": [
            q(id="q-starter-cds-001", kind="ai", exam="Defence exam style practice", subject="Polity", topic="Armed Forces",
              question_text="Who is the Supreme Commander of the Defence Forces of India under the Constitution?",
              options=opt("The Prime Minister", "The President of India", "The Chief of Defence Staff", "The Defence Minister"),
              answer_key="B", explanation="Article 53(2) vests the supreme command of the Defence Forces in the President, with its exercise regulated by law.",
              source=STARTER_SOURCE, trap_note="Supreme command is a constitutional office; distinguish it from operational military command."),
            q(id="q-starter-cds-002", kind="ai", exam="Defence exam style practice", subject="General", topic="Indian Air Force",
              question_text="On which date is Indian Air Force Day observed each year?",
              options=opt("15 January", "8 October", "4 December", "26 July"),
              answer_key="B", explanation="Indian Air Force Day is observed on 8 October, marking the establishment of the service in 1932.",
              source=STARTER_SOURCE, trap_note="Keep the service days distinct: Army Day, Air Force Day and Navy Day fall on different dates."),
            q(id="q-starter-cds-003", kind="ai", exam="Defence exam style practice", subject="General", topic="National Defence Academy",
              question_text="Where is the National Defence Academy located?",
              options=opt("Dehradun", "Khadakwasla near Pune", "Secunderabad", "Wellington"),
              answer_key="B", explanation="The National Defence Academy is located at Khadakwasla, near Pune in Maharashtra.",
              source=STARTER_SOURCE, trap_note="Do not confuse NDA with the Indian Military Academy at Dehradun or the Defence Services Staff College at Wellington."),
            q(id="q-starter-cds-004", kind="ai", exam="Defence exam style practice", subject="Polity", topic="Union Executive",
              question_text="Under which Article is the Union executive power vested in the President of India?",
              options=opt("Article 52", "Article 53", "Article 74", "Article 80"),
              answer_key="B", explanation="Article 53 vests the executive power of the Union in the President, exercised in accordance with the Constitution.",
              source=STARTER_SOURCE, trap_note="Article 52 establishes the office of President; Article 53 addresses the Union's executive power."),
        ],
    },
]


async def main() -> None:
    await ensure_indexes()

    if await db.questions.count_documents({}) == 0:
        await db.questions.insert_many(QUESTIONS)
        print(f"seed: inserted {len(QUESTIONS)} questions")
    else:
        print("seed: questions already present, skipping")

    for group in STARTER_GROUPS:
        for question in group["questions"]:
            if not await db.questions.find_one({"id": question["id"]}):
                await db.questions.insert_one(question)

    if await db.current_affairs.count_documents({}) == 0:
        await db.current_affairs.insert_many(CA_ARTICLES)
        print(f"seed: inserted {len(CA_ARTICLES)} current-affair articles")
    else:
        print("seed: current affairs already present, skipping")
    for cid, sec in SECTION_OF.items():
        await db.current_affairs.update_one({"id": cid, "section": {"$exists": False}}, {"$set": {"section": sec}})
    added = 0
    for art in MORE_CA:
        if not await db.current_affairs.find_one({"id": art["id"]}):
            await db.current_affairs.insert_one({**art, "created_at": datetime.now(timezone.utc)})
            added += 1
    print(f"seed: news sections backfilled, {added} more articles added")

    if await db.mains_questions.count_documents({}) == 0:
        await db.mains_questions.insert_many(MAINS_QUESTIONS)
        print(f"seed: inserted {len(MAINS_QUESTIONS)} mains questions")
    else:
        print("seed: mains questions already present, skipping")

    starter_tests = [
        dict(id="t-pol-001", title="Polity Foundation — Constitutional Bodies (Sectional 1)",
             description="Constitutional bodies, basic structure, anti-defection and the Tenth Schedule — the highest-yield polity slice.",
             subject="Polity", exam_category="UPSC CSE (IAS/IPS)", difficulty="medium",
             kind="sectional", duration_mins=12, marks_per_q=2.0, negative=0.66,
             question_ids=[f"q-pol-00{i}" for i in range(1, 10)] + ["q-pol-010"]),
        dict(id="t-env-001", title="Environment & Ecology — Sectional Mock",
             description="Wetlands, ozone, corals, carbon markets and species status — trap-dense environment questions.",
             subject="Environment", exam_category="UPSC CSE (IAS/IPS)", difficulty="hard",
             kind="sectional", duration_mins=8, marks_per_q=2.0, negative=0.66,
             question_ids=["q-env-001", "q-env-002", "q-env-003", "q-env-004", "q-env-005", "q-env-006"]),
        dict(id="t-gs-001", title="GS-1 Full Length Mock 01 — Mixed Subjects",
             description="20 questions across Polity, History, Geography, Economy, Environment and S&T with UPSC negative marking.",
             subject="Mixed", exam_category="UPSC CSE (IAS/IPS)", difficulty="medium",
             kind="full", duration_mins=25, marks_per_q=2.0, negative=0.66,
             question_ids=[
                 "q-pol-001", "q-pol-002", "q-pol-005", "q-pol-010",
                 "q-his-001", "q-his-003", "q-his-005",
                 "q-geo-001", "q-geo-002", "q-geo-004",
                 "q-eco-001", "q-eco-002", "q-eco-004",
                 "q-env-002", "q-env-005",
                 "q-sci-001", "q-sci-003", "q-sci-004",
                 "q-ca-003", "q-ca-005",
             ]),
        *(group["test"] for group in STARTER_GROUPS),
    ]
    added_tests = 0
    for test in starter_tests:
        if not await db.tests.find_one({"id": test["id"]}):
            await db.tests.insert_one({**test, "created_at": datetime.now(timezone.utc)})
            added_tests += 1
    print(f"seed: ensured {len(starter_tests)} test definitions; added {added_tests} missing")

    # --- Demo aspirant with history (idempotent by email) ---
    demo = await db.users.find_one({"email": DEMO_EMAIL})
    if demo is None:
        doc = {
            "id": str(uuid.uuid4()),
            "name": "Shivam Sharma",
            "email": DEMO_EMAIL,
            "password_hash": hash_password(DEMO_PASSWORD),
            "created_at": datetime.now(timezone.utc),
            "role": "student",
            "is_admin": False,
            "is_active": True,
            "is_verified": True,
            "email_verified": True,
            "streak_count": 6,
            "streak_last": d(1),  # yesterday: today's first activity advances it to 7
            "xp": 168,
        }
        await db.users.insert_one(doc)
        demo = doc
        print("seed: created demo student demo@kapaglobal.in")

        now = datetime.now(timezone.utc)
        attempts = []
        history_plan = {
            5: [("q-pol-001", "A", True), ("q-his-001", "A", False), ("q-eco-002", "B", True), ("q-geo-004", "A", True)],
            4: [("q-pol-002", "C", True), ("q-pol-003", "B", True), ("q-env-002", "B", True), ("q-sci-003", "B", True), ("q-his-004", "B", False), ("q-geo-001", "C", False)],
            3: [("q-eco-001", "A", True), ("q-env-005", "C", True), ("q-pol-009", "D", True)],
            2: [("q-his-003", "B", True), ("q-geo-002", "B", True), ("q-sci-004", "B", True), ("q-env-001", "B", True), ("q-eco-004", "B", True)],
            1: [("q-pol-004", "D", True), ("q-his-002", "B", True), ("q-env-004", "B", True), ("q-sci-001", "B", True), ("q-ca-001", "C", True), ("q-eco-005", "C", True), ("q-geo-006", "C", True)],
        }
        for days_ago, items in history_plan.items():
            for qid, selected, correct in items:
                attempts.append({
                    "id": str(uuid.uuid4()), "user_id": demo["id"], "question_id": qid,
                    "selected": selected, "is_correct": correct,
                    "created_at": now - timedelta(days=days_ago, hours=1),
                })
        await db.attempts.insert_many(attempts)

        await db.ca_reads.insert_one({
            "user_id": demo["id"], "ca_id": "ca-002",
            "read_at": now - timedelta(days=1, hours=2),
        })

        yesterday_mains = await db.mains_questions.find_one({"id": "mq-002"})
        await db.mains_answers.insert_one({
            "id": str(uuid.uuid4()), "user_id": demo["id"], "question_id": yesterday_mains["id"],
            "answer_text": ("The Revolt of 1857 began as a sepoy mutiny at Meerut but expanded into a civil rebellion across Awadh, "
                            "Kanpur and Jhansi. Its causes exceeded the greased cartridges: the Doctrine of Lapse had annexed Jhansi and "
                            "Nagpur, the ryotwari and permanent settlements had alienated peasants and zamindars alike, and religious "
                            "interference fears were widespread. Leaders like Nana Saheb and Rani Lakshmibai gave it a political program in "
                            "parts, yet it remained regionally limited, lacked modern arms and unified command, and the educated middle "
                            "class largely stayed out. Writing half a century later, V.D. Savarkar called it the First War of Independence; "
                            "history records it as a feudal-military rising that nationalist politics would later institutionalise."),
            "word_count": 128,
            "submitted_at": now - timedelta(days=1, hours=3),
            "evaluation": CANNED_EVALUATION,
        })
        print("seed: demo history (attempts, CA read, mains answer) created")
    else:
        print("seed: demo user already present")

    print("seed: done")


if __name__ == "__main__":
    asyncio.run(main())
