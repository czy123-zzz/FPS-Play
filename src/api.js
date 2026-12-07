import { CONFIG } from './config.js';

/**
 * 后端交互层（FastAPI + SQLite）
 * 后端没启动时自动降级到 localStorage，保证作业演示时游戏一定能跑。
 */
const BASE = CONFIG.api.baseUrl;

async function request(path, options = {}, timeout = 3000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(BASE + path, {
      headers: { 'Content-Type': 'application/json' },
      signal: ctrl.signal,
      ...options,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/** 提交一局成绩 */
export async function submitScore({ name, score, wave, kills, accuracy }) {
  const payload = { name, score, wave, kills, accuracy };
  try {
    const data = await request('/api/scores', {
      method: 'POST',
      body: JSON.stringify(payload),
    }, 4000);
    return { ok: true, data, offline: false };
  } catch (err) {
    // 离线降级
    const list = JSON.parse(localStorage.getItem('fps_local_scores') || '[]');
    list.push({ ...payload, created_at: new Date().toISOString() });
    list.sort((a, b) => b.score - a.score);
    localStorage.setItem('fps_local_scores', JSON.stringify(list.slice(0, 50)));
    return { ok: true, data: payload, offline: true, error: err.message };
  }
}

/** 排行榜 */
export async function fetchLeaderboard(limit = 10) {
  try {
    const data = await request(`/api/scores?limit=${limit}`, {}, 3000);
    return { ok: true, list: data.scores || [], offline: false };
  } catch (err) {
    const list = JSON.parse(localStorage.getItem('fps_local_scores') || '[]');
    list.sort((a, b) => b.score - a.score);
    return { ok: true, list: list.slice(0, limit), offline: true, error: err.message };
  }
}

/** 健康检查：用来在 UI 上显示「在线记录 / 本地记录」 */
export async function pingBackend() {
  try {
    await request('/api/health', {}, 1500);
    return true;
  } catch {
    return false;
  }
}