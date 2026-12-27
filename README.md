---
title: Unified Arena API
emoji: 🚀
colorFrom: indigo
colorTo: emerald
sdk: docker
app_port: 5000
pinned: false
---

# Unified Arena

Full-stack Data Engineering & Software Engineering mastery platform uniting **7 interactive arenas** (`62` modules, `238` items, `124` verified embedded videos, video & post-exercise mini-quizzes, `matplotlib` progress analytics, 2027 Routine & Daily Session Tracker):

- **SQL Arena** (`12` modules / `36` problems on PostgreSQL 16 / Neon)
- **Pandas Arena** (`8` modules / `24` vectorized Pandas & PyArrow problems)
- **Backend / FastAPI Arena** (`8` modules / `24` REST client & FastAPI ASGI problems)
- **DSA Arena** (`12` modules / `44` Blind 75 problems + `12` Jupyter Notebooks)
- **System Design Arena** (`8` modules / `40` architecture & trade-off scenarios)
- **Data Eng Arena** (`6` modules / `30` dbt Core, PySpark & Apache Airflow scenarios)
- **GCP DE Arena** (`8` modules / `40` Google Cloud Professional Data Engineer scenarios)

## Quick Start

```powershell
npm run install:all
npm run build:frontend
npm start
```

## Verification

```powershell
node harness/cli.js validate-all --arena all
npm run test:policy
npm --prefix frontend run lint
npm run build:frontend
```
