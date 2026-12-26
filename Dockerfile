FROM node:22-bookworm-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=5000 \
    DB_DIALECT=postgres \
    PYTHON_BIN=/opt/venv/bin/python \
    PYTHON_IMPORT_GRACE_MS=10000

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-venv \
    python3-pip \
    ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Create isolated Python 3 virtual environment for DSA, Pandas, and FastAPI runners
COPY backend/requirements.txt ./backend/requirements.txt
RUN python3 -m venv /opt/venv \
  && /opt/venv/bin/pip install --upgrade pip \
  && /opt/venv/bin/pip install -r backend/requirements.txt

# Install production Node.js backend dependencies
COPY package.json ./package.json
COPY backend/package*.json ./backend/
RUN npm install --omit=dev --prefix backend

# Copy backend API, curriculum, runners, harness validators, and notebooks
COPY backend ./backend
COPY harness ./harness
COPY blind75_patterns ./blind75_patterns

EXPOSE 5000

CMD ["node", "backend/server.js"]
