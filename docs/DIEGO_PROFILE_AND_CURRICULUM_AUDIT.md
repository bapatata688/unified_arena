# Diego Escobar — Comprehensive Profile Reconciliation, Technical Gap Diagnostic & 62-Module Curriculum Calibration Audit (R1 + R2)

**Audit Date:** 2026-12-26  
**Candidate:** Diego Alejandro Escobar Barahona (19, Soyapango, El Salvador)  
**Repositories & Workspaces Audited:** `c:\Users\Usuario\Projects\unified-arena` & `c:\Users\Usuario\Projects\coe`  
**External Sources Cross-Referenced (Read-Only):** Google Drive (`01_CVs_Produccion_Data_Engineering`, `02_CVs_Publicaciones_AI_Investigacion`, `03_CVs_Produccion_SWE_FullStack`, `03_Investigacion_OntoTab`), Google Docs (`Master Profile Doc`, `bitacora sql arena`), Google Sheets (`Career Ops`, `Control Financiero Personal`, `Plan Maestro UoPeople`, `Fitness Tracker & Recomp (175 lb a 164 lb)`, `sql_arena_tracker`), GitHub Pages (`bapatata688.github.io/resume/`), and local telemetry (`unified-arena/logs/sql_submissions.jsonl`, `sql_progress.txt`, `coe/sql_progress.txt`).

---

## Part 1 — R1 Profile & Cross-Source Reconciliation

### 1.1 Verified Credential & Experience Baseline (Google Drive `01`–`03` + `OntoTab`)

| Source / Folder | Artifacts & Timestamps (UTC) | Verified Positioning & Facts |
| :--- | :--- | :--- |
| **`01_CVs_Produccion_Data_Engineering`** (`1U-tp52ZC5HY8T4ObJiw8bjXWcRMezfmo`) | `Diego_Alejandro_Escobar_Barahona_CV_EN.pdf` (`2026-12-17`), `CV_ES.pdf` (`2026-12-17`) | Leads with **FERROSTATS** (BigQuery + Dataform SQLX Medallion: 7 Bronze, 3 Silver views w/ assertions, 3 Gold marts, Cloud Run <$1/mo, Looker Studio 3-page dashboard) then **ADIA v2.5.6** (FastAPI RAG on Neon PG16 + pgvector HNSW, ONNX MiniLM guard `0.9553` F1 / `0.9909` ROC-AUC, **114 automated CI checks**). **GBM** (Jul 15 – Oct 14, 2026): GCP near-real-time ELT *proposal*, 15 IBM InfoSphere DataStage jobs, IBM DB2 LUW on RHEL, FinOps/IAM, Azure DevOps, OntoTab (`0.5596` numeric vs `0.5069` text AP). |
| **`02_CVs_Publicaciones_AI_Investigacion`** (`1PXAO-zoZ2EQoaqQfMevb9Roxhen6HXuM`) | `CV_EN_Publications.pdf` (`2026-12-17`), `CV_ES_Publicaciones.pdf` (`2026-12-17`) | Adds `SCIENTIFIC RESEARCH & PUBLICATIONS` (*OntoTab*, 2nd of 7 authors), GBM JEPA vs CNN/RNN PoC proposal, and internal Python Markdown-to-PDF compiler; leads projects with **ADIA v2.5.6** then **FERROSTATS**. |
| **`03_CVs_Produccion_SWE_FullStack`** (`1Ugm6OhSc45ffnga-YMiQnuPZbO5sni9J`) | `CV_SWE_EN.pdf` (`2026-12-17`), `CV_SWE_ES.pdf` (`2026-12-17`) | SWE/Full-Stack framing: **ADIA v2.5.6** (React 18 on Vercel, Node.js 20/Express on Render, private FastAPI on Cloud Run w/ Google OIDC, **114 CI checks** across Jest/Supertest/pytest/24-case eval) + **FERROSTATS** (FastAPI + SQLite WAL `BEGIN IMMEDIATE` <50 ms commits + BigQuery Streaming API). |
| **`03_Investigacion_OntoTab`** (`1c4Hj2DVQRtvPA03_-y0Oavu8BBz-jbs0`) | `OntoTab-finaledit.pdf` (16 pages, `2026-11-10`) | Preprint authorized for external sharing on `2026-11-09` by Joaquín Solórzano. Diego led `E01` baselines on 30,000 UCI Taiwan Credit Default rows (6,636 defaults = 22.12%; LogReg, XGBoost, MLP under 5×3 nested CV + 2,000-sample bootstrap). |

**Cross-CV Verified Education & Certifications:**
- **Google Cloud Certified — Associate Data Practitioner:** `ID: 23e3584a246f4c149f26fea03cebcbbb` (Oct 23, 2026 – Oct 23, 2029).
- **Level Up × GBM — Data Analytics Academy:** `212 h` (Dec 2026).
- **Google Cloud Skill Badges:** *Derive Insights from Data* & *Prepare Data for Looker Dashboards and Reports* (Aug 2026).
- **Stanford University (Online):** *Code in Place* (Python) & *Probability for AI* (CS109, verified ID `zyrxol` on `2026-12-16`).
- **EF SET English Certificate:** **`66/100` (C1 Advanced)** — Listening `75/100` (C2), Speaking `69/100` (C1), Reading `67/100` (C1), **Writing `51/100` (B2)**.
- **Education:** INSAL Technical Baccalaureate in Software Development (`GPA: 9.5/10.0`, graduated `2026-12-10`); **UoPeople B.S. in Computer Science** (`Admitted | Start: Jan 28, 2027`, WSCUC-accredited, 100% online; `UNIV 1001` + `CS 1101`, zero transfer credits on `MATH 1280` or CS Core to protect `CGPA 4.00` for Georgia Tech OMSCS).

### 1.2 Master Reconciliation Table of Audited Discrepancies

| # | Domain / Item | Stale / Conflicting Source(s) | Authoritative Source & Reconciled Truth | Operational Impact & Action |
| :-: | :--- | :--- | :--- | :--- |
| **1** | **Cash On Hand (Dec 2026)** | `Master Profile Doc` (Dec 25) & `RUTINA_2027` (Dec 25) cite **`$181.00`** (`$60` Term 3 + `$121` free, with `"pending Internet $28.00 TX-015"`). `coe/.agents/AGENTS.md` cites **`$210.00`**. | **`Control Financiero Personal`** (`TX-017`..`TX-028`, Dec 22): real cash is **`$175.00 USD`** (`$60.00` Term 3 blindado + **`$115.00` free**). Dec inflows (`+$150`) minus Dec outflows (`-$158`, including **Dec Internet `$25.00` `TX-025` ALREADY PAID**). | Update `RUTINA_2027`, `AGENTS.md`, and `Master Profile Doc` so Q1 cash buffer reflects `$115.00` free + `$60.00` UoPeople Term 3 (paid April 15, 2027). |
| **2** | **Tigo Monthly Savings (Jan–Jun 2027)** | `Master Profile Doc` & `RUTINA_2027` project **`$69.00/mo`** free savings (`$414` + `$150` UoPeople = `$564` in 6 mos). | **`Control Financiero Personal` (`PROYECCIÓN MENSUAL ENERO–JUNIO 2027`)**: `$270.00/mo` net income (`$135` biweekly) minus **`$243.00/mo`** expenses (adds `$25` abuela + `$20` Mom's gym) = **`$27.00/mo` free savings** (`$162` in 6 mos) + `$25.00/mo` UoPeople fund (`$150` in 6 mos) = **`$52.00/mo` (`$312` total in 6 mos)**. | Recalibrate FinOps targets in `RUTINA_2027`, `AGENTS.md`, and `roadmap.json` `gapAnalysis`; avoids overestimating emergency fund accumulation by `$252`. |
| **3** | **Tigo Hybrid Remote Day (`TRN-013`)** | `Career Ops` (`Trainee & Internships`, `TRN-013`) lists **`Hybrid (Wed remote)`**. | `RUTINA_2027_Y_ANALISIS_BRECHAS.md` & `routine_2027.json` schedule **Thursday** as remote (`8:00 AM – 5:00 PM`) and **Wednesday** as on-site (`5:00 PM – 7:00 PM` transit clash with Wednesday church at `7:00 PM`). | **Week-1 Confirmation Item (Jan 4, 2027):** Verify official hybrid day with Tigo manager. If Wednesday is remote, the `5:00 PM -> 7:00 PM` church transit risk disappears completely. |
| **4** | **ADIA v2.5.6 CI Check Count** | `Master Profile Doc` (§3D) & `bapatata688.github.io/resume/` still state **`89` tests**. | Drive CVs `01`, `02`, `03` (`2026-12-17`) verify **`114` automated CI checks** (Jest/Supertest/pytest/24-case eval). | Standardize `114` CI checks across `RUTINA_2027`, `AGENTS.md`, and schedule `bapatata688.github.io/resume/` refresh alongside Stanford `zyrxol`, `TRN-013`, and live `unified-arena`. |
| **5** | **SQL Arena Progress (`11/36` vs `10/36` & QA Rows)** | `sql_arena_tracker` Sheet & `bitacora sql arena` Doc frozen at **`10/36`** (Nov 15, missing `dates-1`). `AGENTS.md` frozen at `3/34`. | `logs/sql_submissions.jsonl` (52 total rows): **`11/36`** unique real accepted (`nulls-1..3`, `exists-1..2`, `rounding-1..2`, `joins-1..3`, and **`dates-1`** solved `2026-12-12 20:04:33`), 1 real `WRONG_ANSWER` (`nulls-1` on `2026-11-05`), 15 repeat accepted runs, and **`25` QA `test-harness` rows excluded**. | Keep `test-harness` excluded everywhere in `unified-arena`, sync `11/36` baseline across `coe`, and note Diego is **1 problem away** from `hr-sql-basic` (`@12`). |
| **6** | **Career Ops KPI Tab & MCW Global** | `Career Ops` `Metrics & Pipeline KPI` tab shows stale `11` submitted / `2` interviews / `0` offers (pre-Dec 16). `Master Profile Doc` §6 still mentions MCW Global. | `Pipeline Tracker` (69 rows): `9` Applied, `43` Vetted/Ready, `1` Paused (`APP-003` BairesDev), `1` Interview Passed/Deferred (`APP-008` Ravn), `15` Dropped/Closed/Rejected. `TRN-013` Tigo signed `2026-12-16` (`2027-01-04` start). `TRN-011` MCW Global is `Skipped / Deferred (2026-12-01)`. | Reflect active Q1 job-search pause (except **TELUS GCP ~$1,750/mo** internal referral) with Month-4 (April 2027) automated reactivation. |
| **7** | **Public Portfolio (`bapatata688.github.io/resume/`)** | Shows `89` ADIA checks, omits Stanford PAI (`zyrxol`), Tigo (`TRN-013`), and live `unified-arena`. | Drive CVs `01`–`03` + Stanford cert (`2026-12-16`) + `TRN-013` (`2026-12-16`). | Tracked in `gap-portfolio-sync` for Q1 portfolio synchronization. |
| **8** | **`roadmap.json` Summary & Weekly Plan Drift** | `roadmap.json` `summary` claims `"totalArenas": 6, "totalQuizQuestions": 80`; `weeklyPlan` lists `"gymDaysPerWeek": 7`, `13.5 h` UoPeople / `13.5 h` Arena. | `loader.js` + `roadmap.json` `phases` actually hold **7 arenas**, **62 modules**, **128 coding problems**, **110 quiz questions** = **238 total items**. `routine_2027.json` & `RUTINA_2027` enforce **4×/wk Track B gym** (`325 min` = `5.42 h/wk`), **`12.42 h/wk`** UoPeople (`745 min`), and **`15.67 h/wk`** Unified Arena (`940 min`). | Calibrated directly in `roadmap.json` `summary` and `weeklyPlan` (including 12h AM/PM `"11:30 AM"` caffeine cutoff). |
| **9** | **Fitness & Sleep Drift Risk** | Target weight `175 lb -> 164 lb` assumed in Nov drafts. | **`Fitness Tracker`** (67 rows, 12 sessions through `2026-12-21`): current weight **`180 lb`** -> target **`164 lb`** (`-16 lb`); Bench PR **`100 kg × 10` + 1 assisted** (`~133.3 kg` est. 1RM); `2,145 kcal`, `175 g` protein, `3.5 L` water, `11:30 AM` caffeine cutoff; severe sleep drift on `2026-12-11` (`2:00 AM`) and `2026-12-18` (`6–11 AM`). | Enforce **4×/wk Track B** (`Mon 6:45 PM`, `Thu 5:15 PM`, `Fri 4:35 PM`, `Sat 11:00 AM`), **Tue/Wed/Sun CNS recovery**, and `>= 7.0 h` sleep before the `4:00 AM` wake-up starting `2027-01-04`. |

### 1.3 Non-Negotiable Anti-Inflation Guardrails
Diego's verified production stack covers **FERROSTATS** (BigQuery, Dataform SQLX, Cloud Run, Streaming API, Looker Studio), **ADIA v2.5.6** (FastAPI, Neon PG16 + pgvector HNSW, ONNX MiniLM, Node/Express, React 18, 114 CI checks), and **GBM** (DataStage, DB2 LUW, GCP ELT *proposal*, OntoTab). He must **NOT** claim production experience in **`dbt Core`, `PySpark`, `Apache Airflow`, `Databricks`, `Snowflake`, `Dataflow`, `TypeScript`, or `Rust`** until completing Unified Arena Phases 6–7 (`data-eng`, `gcp-de`) and shipping **`PulseLake`** as a standalone verifiable repository.

---

## Part 2 — R1 Technical Skill & Bottleneck Diagnostic

| Arena / Skill Domain | Current Verified State | Exact Technical Bottlenecks | Impact on 2027–2028 Goals |
| :--- | :--- | :--- | :--- |
| **1. SQL (`sql`)** | **`11/36` solved** (`nulls-1..3`, `exists-1..2`, `rounding-1..2`, `joins-1..3`, `dates-1`). Solid 3VL & `NOT EXISTS` intuition. | **`25/36` untouched:** **`0/8` Window Functions** (`LEAD/LAG`, `DENSE_RANK`, `ROWS BETWEEN`, running totals, Top-3/dept, Gaps & Islands), **`0/4` Deduplication**, **`0/2` Recursive CTEs**, **`0/2` Pivots**, **`0/2` Chained CTEs**, **`0/3` `dates-2..4`**, `0/2` `strings`, `0/2` `subqueries`. | **Gate #1:** Directly blocks **`APP-003` BairesDev** (HackerEarth SQL/Python gate) and HackerRank SQL Basic (`11/12` — 1 away!), Intermediate, and Advanced. |
| **2. Vectorized Pandas (`pandas`)** | **`0/24` solved** (prior NumPy/Pandas research use in OntoTab & Stanford `zyrxol`). | Needs timed zero-loop fluency in PyArrow dtypes, `.loc[]`/`.query()`/`np.select`, `groupby().transform()`, `indicator=True` anti-joins, `merge_asof()`, `resample()`/`rolling()`, and memory downcasting. | **Gate #2A:** Needed for HackerEarth Python data tests (`APP-003`), Tigo commercial analytics workflows, and HackerRank Python Basic. |
| **3. Backend / REST / FastAPI (`backend`)** | **`0/24` solved** (production FastAPI experience in ADIA/FERROSTATS, untested under HackerRank timed patterns). | Timed REST client patterns: page/offset & opaque-cursor loops, `429 Retry-After` + `503` backoff, multi-endpoint joins without `N+1`, and FastAPI `Depends()` + `422`/`409` contracts. | **Gate #2B:** Required for HackerRank REST API Intermediate (`@16`) and SWE/DE take-homes. |
| **4. DSA & Problem Solving (`dsa`)** | **`0/44` solved** (`0/75` Blind 75 checklist). | Missing timed pattern fluency across Golden 4 (`Arrays`, `Two Pointers`, `Stack`, `Sliding Window`) and Tier 2–6 (`Binary Search`, `Linked Lists`, `Trees`, `Tries`, `Heaps`, `Graphs/TopoSort`, `Intervals`, `DP`). | **Gate #2C:** Required for live-coding screens (`Ravn`, `BairesDev`, `GSoC`, `Outreachy`) and HackerRank Problem Solving / SWE. |
| **5. System Design (`system-design`)** | **`0/40` quizzes** (practical Cloud Run/SQLite WAL/pgvector exposure, informal capacity math). | Formal back-of-the-envelope QPS/bandwidth math, Little's Law, B+ Tree vs LSM-Tree, Transactional Outbox + CDC, Iceberg/Delta MoR vs CoW, Spark shuffle/skew, SLO burn rates. | **Gate #3A:** Mid/Senior remote interviews ($2,000–$3,500+ USD/mo) & ADR writing. |
| **6. Modern Data Eng (`data-eng`)** | **`0/30` quizzes** (Dataform SQLX + DataStage background, zero verifiable `dbt Core` / `PySpark` / `Airflow` repos). | `dbt Core` (SCD2 snapshots, Slim CI, Data Contracts), `PySpark` (Catalyst/Tungsten, Broadcast vs Sort-Merge, Salting), `Apache Airflow` (`{{ ds }}` idempotency, Deferrable Sensors, Dynamic Task Mapping). | **Gate #3B:** Unlocks **`PulseLake`** standalone portfolio project without CV inflation. |
| **7. GCP Data Eng (`gcp-de`)** | **`0/40` quizzes** (GCP Associate Data Practitioner certified `23e3584a...`). | PDE-depth mechanics: Dataflow/Beam watermarks & triggers, Dataproc Serverless & EFM on Spot VMs, Bigtable/Spanner key design, VPC-SC/CMEK/DLP, BigQuery slot skew & physical billing. | **Gate #3C:** Required to pass **GCP Professional Data Engineer (PDE)** in H2 2027. |
| **8. English Technical Writing** | **EF SET `66/100` (C1)** — Listening `75` (C2), Speaking `69` (C1), Reading `67` (C1), **Writing `51` (B2)**. | **24-point lag** behind Listening; `bitacora sql arena` and study notes were written exclusively in Spanish. | **Gate #4:** Direct risk for **TOEFL iBT / IELTS** (Georgia Tech OMSCS) and async US remote engineering clarity. |

---

## Part 3 — R2 62-Module Audit & Parallel vs. Sequential Sequencing Argument

### 3.1 Module Reordering, DAG & Milestone Calibration Summary (7 Arenas, 62 Modules, 238 Items)

1. **`phase-1-sql` (`sql`, 12 modules, 36 problems)**:
   - **Module Order Calibration (`1..12`):**
     1. `[T0]` `nulls` (`nulls-1..3`, cum `3`)
     2. `[T1]` `rounding` (`rounding-1..2` <- `["nulls"]`, cum `5`)
     3. `[T1]` `strings` (`strings-1..2`, moved from `#6 -> #3` <- `["nulls"]`, cum `7` — both are `Easy` quick wins building momentum right before `hr-sql-basic`)
     4. `[T1]` `joins` (`joins-1..3` <- `["nulls"]`, cum `10`)
     5. `[T2]` `exists_predicates` (`exists-1..2`, moved from `#12 -> #5` <- `["joins"]`, cum `12` — aligns with `nulls-3` `NOT EXISTS` and Diego's real solve history; triggers **`hr-sql-basic` @12**)
     6. `[T2]` `dates` (`dates-1..4` <- `["rounding", "joins"]`, cum `16`)
     7. `[T2]` `subqueries` (`subqueries-1..2` <- `["joins", "exists_predicates"]`, cum `18`)
     8. `[T3]` `ctes` (`ctes-1..2` <- `["subqueries", "joins"]`, cum `20`)
     9. `[T4]` `window_functions` (`window-7` [Easy moved from #8 -> #1 conceptual anchor!], `window-2`, `window-5`, `window-1`, `window-4`, `window-3`, `window-6`, `gaps-1` <- `["ctes"]`, cum `28` — triggers **`hr-sql-intermediate` @24**)
     10. `[T5]` `deduplication` (`dedup-1..4`, moved from `#5 [T2] -> #10 [T5]` <- `["ctes", "window_functions"]`, cum `32` — eliminates the pedagogical paradox where `dedup-1`, `dedup-3`, `dedup-4` required `WITH` + `ROW_NUMBER()`/`RANK()` before CTEs and Window Functions were taught!)
     11. `[T5]` `pivots` (`pivot-1..2` <- `["window_functions"]`, cum `34`)
     12. `[T5]` `recursive_ctes` (`recursive-1..2` <- `["ctes", "dates"]`, cum `36` — triggers **`hr-sql-advanced` + `capstone-1-sql` @36**)
2. **`phase-2-pandas` (`pandas`, 8 modules, 24 problems)**:
   - Reorder Tier 2 `pandas-joins-antijoins` (`#4`, cum `12`, triggers **`hr-python-basic` @12**) BEFORE Tier 3 `pandas-window-transform` (`#5`). Both depend only on `pandas-vectorized-filtering` / `pandas-groupby-agg`, allowing learners to master relational merges & fan-out safety before advanced window `.transform()`/`cumsum()`.
3. **`phase-3-backend` (`backend`, 8 modules, 24 problems)**:
   - Preserves clean dual-track DAG: Track A REST ETL (`#1 rest-http-query-params` -> `#4 rest-resilient-etl`), Track B FastAPI (`#5 fastapi-routing-params` -> `#8 fastapi-deps-testing`). Replaces broken HTTP 404 YouTube URL `t5p8FvhiAqs` with live verified Corey Schafer Python Requests tutorial (`tb8gHvYlCFs`). Milestones: `hr-rest-api` after `#5`/`@16`, `capstone-3-backend` after `#8`/`@24`.
4. **`phase-4-dsa` (`dsa`, 12 modules, 44 problems)**:
   - Reorder Tier 1 `stack-and-monotonic` (`#3 [T1]`, prerequisite `arrays-and-hashing`) BEFORE Tier 2 `sliding-window` (`#4 [T2]`, prerequisite `two-pointers`). Resolves the tier inversion where a Tier 2 module sat ahead of a Tier 1 module. Milestones: `hr-ps-basic` (`@15`), `hr-ps-intermediate` (`@30`), `hr-swe` + `capstone-4-dsa` (`@44`).
5. **`phase-5-sd` (`system-design`, 8 modules, 40 quizzes)**:
   - Reorder Tier 2 `sd-reliability-observability` (`#5 [T2]`) BEFORE Tier 3 `sd-data-lakehouse` (`#6 [T3]`) and Tier 4 `sd-distributed-compute` (`#7 [T4]`), finishing with `#8 sd-case-studies` and `capstone-5-sd` (`@40`, incl. mandatory **1-page English ADR**).
6. **`phase-6-data-eng` (`data-eng`, 6 modules, 30 quizzes)**:
   - Interleave **`cert-dbt-core`** directly after `de-dbt-testing-ci-governance` with **`threshold: 10`** (matching the exact `10` cumulative dbt Core questions across Modules 1 & 3 instead of deferring to `30`).
   - **Relocate `cert-databricks-tf`** from `phase-7-gcp-pde` into `phase-6-data-eng` (`afterModuleId: "de-pyspark-joins-skew-lakehouse"`, `threshold: 30`), since Lakehouse/Spark/Delta aligns with `data-eng`, not `gcp-de`.
   - `capstone-6-pulselake` (`@30`) adds mandatory **1-page English ADR**.
7. **`phase-7-gcp-pde` (`gcp-de`, 8 modules, 40 quizzes)**:
   - Reorder Tier 2 `gcp-pde-storage-databases` (`#5 [T2]`) BEFORE Tier 3 `gcp-pde-orchestration-dataform-composer` (`#6 [T3]`), so `gcp-pde-governance-security` (`#7 [T4]`) cleanly follows both. Focused strictly on **`cert-gcp-pde`** + **`capstone-7-gcp-pde`** (`@40`, incl. **1-page English ADR**).

### 3.2 Rigorous Parallel vs. Sequential Track Sequencing Strategy (Q1–Q2 2027)

Running 7 arenas strictly sequentially (finishing all `36` SQL + all `24` Pandas + all `24` Backend = `84` problems before writing a single line of DSA) creates a critical strategic flaw: **`APP-003` (BairesDev)** and Q1/Q2 fellowship coding screens test **SQL + Python/Pandas + core DSA** simultaneously. Conversely, running 4+ arenas in parallel with 15.67 h/week creates context-switching thrash. The optimal execution model is **Staged Bounded Parallelism (max 2 active arenas at once)**:

1. **Stage 1 — SQL Gate Sprint (Weeks 1–3, Sequential Priority #1):**
   - Finish `11 -> 36` SQL first (`1` away from `hr-sql-basic @12`, then `window_functions` + `deduplication` + `pivots` + `recursive_ctes`).
   - *Why sequential here:* SQL is Diego's highest-leverage gate (`APP-003` BairesDev + Tigo Prepaid Commercial Analytics daily work + HackerRank SQL Basic/Int/Adv).
2. **Stage 2 — Complementary Pairing `SQL (Modules 6–12)` + `Pandas (Modules 1–5)` (`SQL >= 24`, `Pandas >= 12`):**
   - *Why parallel:* Relational algebra in SQL maps 1:1 to vectorized Pandas (`WHERE -> .loc[]/.query()`, `GROUP BY -> groupby().agg()`, `OVER() -> transform()/shift()/rank()`, `LEFT JOIN IS NULL -> indicator=True`). Studying them side-by-side cuts total cognitive load by reinforcing the same invariants across two runtimes.
3. **Stage 3 — `Pandas (Modules 6–8)` + `DSA Golden 4 (Modules 1–4)` (`16` problems: `arrays-and-hashing`, `two-pointers`, `stack-and-monotonic`, `sliding-window`):**
   - *Why before Backend FastAPI Modules 5–8 and DSA Trees/Graphs/DP:* Clearing `SQL >= 24` + `Pandas >= 12` + `DSA >= 8` (`arrays-and-hashing` + `two-pointers`) hits the new **`q1-bairesdev-gate`** cross-arena readiness milestone by end of Q1, unpausing `APP-003` BairesDev and qualifying for HackerRank Python Basic & Problem Solving Basic without waiting for 24 Backend FastAPI exercises.
4. **Stage 4 — `Backend (REST + FastAPI)` + `System Design` (Early Q2):**
   - *Why parallel:* HTTP pagination/retries (`429`, backoff, `Depends()`, `409/422`) and `System Design` (`Rate Limiting`, `Caching`, `Capacity Math`, `CDC/Outbox`) are two sides of the same distributed systems coin; practice code in the morning/lunch, architecture scenarios in commute/weekend blocks.
5. **Stage 5 — `DSA Tier 2–6 (Binary Search -> DP)` + `Data Eng + GCP DE` (Q2–Q3):**
   - Pair `Data Eng` (`dbt`, `PySpark`, `Airflow`) and `GCP DE` (`BigQuery`, `Dataflow`, `Dataproc`) right as `PulseLake` is built in Q2, leveraging shared Spark/Lakehouse/Orchestration concepts.
6. **Anti-Stagnation Switching Rule (`35-Minute Cap`) & English Writing Reps:**
   - Maximum **`35 minutes`** on any single blocked problem (`25 min` solo attempt + `10 min` Socratic Tutor Tiers 1–2). If still blocked, write a **2–3 sentence English Engineering Insight** (hypothesis + failing invariant + complexity) in `bitacora` / notes and switch to the paired track or the next module's **Theory + Video** step.
   - **Capstones 5, 6, and 7** mandate a **1-page English ADR** (Context -> Options -> Decision -> Capacity/FinOps Math -> Failure Modes), converting routine technical prep into direct remediation for the **EF SET Writing `51/100 B2`** bottleneck ahead of TOEFL/IELTS and OMSCS.
