"""
NEON PURGE —— 成绩后端服务
FastAPI + SQLite：提供成绩写入 / 排行榜查询 / 健康检查

启动：
    pip install -r requirements.txt
    uvicorn app:app --reload --port 8000
接口文档：
    http://127.0.0.1:8000/docs
"""
from __future__ import annotations

import os
import sqlite3
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

DB_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "scores.db")

app = FastAPI(
    title="NEON PURGE Score API",
    description="计算机图形学作业：第一人称射击游戏的成绩存储服务",
    version="1.0.0",
)

# 本地文件方式打开 index.html 时 Origin 为 null，所以放开全部来源
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ----------------------------- 数据模型 -----------------------------
class ScoreIn(BaseModel):
    name: str = Field(default="PLAYER", max_length=12)
    score: int = Field(default=0, ge=0)
    wave: int = Field(default=1, ge=1)
    kills: int = Field(default=0, ge=0)
    accuracy: float = Field(default=0.0, ge=0.0, le=100.0)


class ScoreOut(ScoreIn):
    id: int
    created_at: str


class Leaderboard(BaseModel):
    total: int
    scores: List[ScoreOut]


# ----------------------------- 数据库 -----------------------------
def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with get_conn() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS scores (
                id         INTEGER PRIMARY KEY AUTOINCREMENT,
                name       TEXT    NOT NULL,
                score      INTEGER NOT NULL,
                wave       INTEGER NOT NULL,
                kills      INTEGER NOT NULL,
                accuracy   REAL    NOT NULL,
                created_at TEXT    NOT NULL
            )
            """
        )
        conn.execute("CREATE INDEX IF NOT EXISTS idx_score ON scores(score DESC)")
        conn.commit()


def row_to_dict(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "name": row["name"],
        "score": row["score"],
        "wave": row["wave"],
        "kills": row["kills"],
        "accuracy": row["accuracy"],
        "created_at": row["created_at"],
    }


@app.on_event("startup")
def on_startup() -> None:
    init_db()


# ----------------------------- 接口 -----------------------------
@app.get("/api/health")
def health() -> dict:
    """前端启动时探测用"""
    return {"status": "ok", "service": "neon-purge-score-api"}


@app.post("/api/scores", response_model=ScoreOut, status_code=201)
def create_score(payload: ScoreIn) -> ScoreOut:
    name = (payload.name or "PLAYER").strip()[:12] or "PLAYER"
    created = datetime.now(timezone.utc).isoformat(timespec="seconds")

    with get_conn() as conn:
        cur = conn.execute(
            "INSERT INTO scores (name, score, wave, kills, accuracy, created_at)"
            " VALUES (?, ?, ?, ?, ?, ?)",
            (name, payload.score, payload.wave, payload.kills,
             round(payload.accuracy, 1), created),
        )
        conn.commit()
        new_id = cur.lastrowid

    return ScoreOut(
        id=new_id, name=name, score=payload.score, wave=payload.wave,
        kills=payload.kills, accuracy=round(payload.accuracy, 1), created_at=created,
    )


@app.get("/api/scores", response_model=Leaderboard)
def list_scores(
    limit: int = Query(default=10, ge=1, le=100),
    name: Optional[str] = Query(default=None, description="按玩家名筛选"),
) -> Leaderboard:
    sql = "SELECT * FROM scores"
    params: list = []
    if name:
        sql += " WHERE name = ?"
        params.append(name)
    sql += " ORDER BY score DESC, created_at ASC LIMIT ?"
    params.append(limit)

    with get_conn() as conn:
        rows = conn.execute(sql, params).fetchall()
        total = conn.execute("SELECT COUNT(*) AS c FROM scores").fetchone()["c"]

    return Leaderboard(total=total, scores=[ScoreOut(**row_to_dict(r)) for r in rows])


@app.get("/api/stats")
def stats() -> dict:
    """给答辩演示用的汇总数据"""
    with get_conn() as conn:
        row = conn.execute(
            "SELECT COUNT(*) AS games,"
            "       COALESCE(MAX(score), 0) AS best,"
            "       COALESCE(AVG(score), 0) AS avg,"
            "       COALESCE(MAX(wave), 0) AS best_wave"
            " FROM scores"
        ).fetchone()

    return {
        "total_games": row["games"],
        "best_score": row["best"],
        "avg_score": round(row["avg"], 1),
        "best_wave": row["best_wave"],
    }


@app.delete("/api/scores/{score_id}")
def delete_score(score_id: int) -> dict:
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM scores WHERE id = ?", (score_id,))
        conn.commit()
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="记录不存在")
    return {"deleted": score_id}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app:app", host="127.0.0.1", port=8000, reload=True)