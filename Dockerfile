FROM node:22-alpine AS frontend

WORKDIR /build
COPY web/package.json web/package-lock.json* ./
RUN npm install
COPY web/ .
RUN npm run build

FROM python:3.11-slim

WORKDIR /app

COPY api/requirements.txt .
RUN pip install --no-cache-dir numpy pandas && \
    pip install --no-cache-dir -r requirements.txt

COPY api/ ./api/
COPY research/dev_board/__init__.py research/dev_board/store.py ./research/dev_board/
COPY research/paper_league/league.py research/paper_league/run.py research/paper_league/score.py research/paper_league/strategies.py research/paper_league/study_signals.py ./research/paper_league/
COPY research/paper_league/challenge.py research/paper_league/commodity.py research/paper_league/earnings.py research/paper_league/supply.py ./research/paper_league/
COPY research/paper_league/interaction.py research/paper_league/interaction_live.py ./research/paper_league/
COPY research/relationships_next/moves.py research/relationships_next/links.py ./research/relationships_next/
COPY research/overnight/grouping.json ./research/overnight/
COPY .swarm/board.json ./.swarm/board.json
COPY alembic.ini ./
COPY start.sh ./
COPY --from=frontend /build/dist ./web/dist/

RUN chmod +x start.sh

EXPOSE 8000

CMD ["./start.sh"]
