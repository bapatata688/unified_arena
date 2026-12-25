# Unified Arena

Single-server Data Engineering & Software Engineering practice platform (`http://127.0.0.1:5000`) uniting four interactive technical arenas:

- **SQL Arena** (12 modules / 36 problems on MySQL 8 `sql_arena_sandbox`)
- **DSA Arena** (12 modules / 44 problems + 12 Blind 75 Jupyter Notebooks)
- **Pandas Arena** (8 modules / 24 vectorized Pandas & PyArrow problems)
- **Backend / FastAPI Arena** (8 modules / 24 offline REST client & FastAPI server problems)

## Quick Start

```powershell
# 1. Install dependencies & build frontend
npm run install:all
npm run build:frontend

# 2. Start unified single server on http://127.0.0.1:5000
npm start
```

Or run the one-click Windows launcher:

```powershell
.\scripts\start.ps1
```

## Verification

```powershell
node harness/cli.js validate-all --arena all
npm run test:all
```
