import * as THREE from 'three';
import { CONFIG } from './config.js';
import { Player } from './player.js';
import { Weapon } from './weapon.js';
import { FxManager } from './fx.js';
import { buildWorld } from './world.js';
import { Enemy } from './enemy.js';
import { HUD } from './hud.js';
import * as API from './api.js';

/* =======================================================================
 * 主程序：渲染器 / 游戏状态机 / 波次系统 / 射击判定 / 成绩提交
 * ===================================================================== */

const canvas = document.getElementById('game');

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.setClearColor(0x04060d, 1);
renderer.toneMapping = THREE.NoToneMapping;

// 用 canvas 实际尺寸驱动，避免 100vh 与 innerHeight 不一致导致的黑边
function resizeToCanvas() {
  const w = canvas.clientWidth || window.innerWidth;
  const h = canvas.clientHeight || window.innerHeight;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(
  CONFIG.player.fov,
  window.innerWidth / window.innerHeight,
  0.05,
  500,
);
scene.add(camera);
resizeToCanvas();

const world = buildWorld(scene, camera);
const player = new Player(camera);
const fx = new FxManager(scene, camera);
const weapon = new Weapon(camera, scene, fx);
const hud = new HUD();

/* ------------------------- 游戏状态 ------------------------- */
const STATE = { MENU: 'menu', PLAYING: 'playing', PAUSED: 'paused', OVER: 'over' };

const game = {
  state: STATE.MENU,
  elapsed: 0,
  score: 0,
  kills: 0,
  wave: 1,
  combo: 0,
  maxCombo: 0,
  comboTimer: 0,
  shotsFired: 0,
  shotsHit: 0,
  startTime: 0,
  playTime: 0,
  spawnQueue: 0,
  spawnTimer: 0,
  waveClearTimer: 0,
  waveClearing: false,
  playerName: 'PLAYER',
};

const enemies = [];

const input = {
  firing: false,
};

/* ------------------------- 工具 ------------------------- */
/** Chrome 新版 requestPointerLock 返回 Promise，失败会抛 NotAllowedError，这里统一吞掉 */
function lockPointer() {
  try {
    const r = canvas.requestPointerLock?.();
    if (r && typeof r.catch === 'function') r.catch(() => {});
  } catch { /* 忽略 */ }
}

/* ------------------------- UI 引用 ------------------------- */
const screens = {
  start: document.getElementById('screen-start'),
  pause: document.getElementById('screen-pause'),
  over: document.getElementById('screen-over'),
  leader: document.getElementById('screen-leader'),
};
const nameInput = document.getElementById('player-name');
const backendStatus = document.getElementById('backend-status');

function showScreen(key) {
  Object.entries(screens).forEach(([k, el]) => {
    el.classList.toggle('hidden', k !== key);
  });
  if (!key) Object.values(screens).forEach((el) => el.classList.add('hidden'));
}

/* ------------------------- 波次 ------------------------- */
function startWave(n) {
  game.wave = n;
  game.spawnQueue = CONFIG.waves.baseCount + (n - 1) * CONFIG.waves.growth;
  game.spawnTimer = 0;
  game.waveClearTimer = 0;
  game.waveClearing = false;
  hud.setWave(n);
  hud.showWaveBanner(`WAVE ${n}`, 1800);
}

function spawnEnemy() {
  const ang = Math.random() * Math.PI * 2;
  const rad = CONFIG.enemy.spawnRadius * (0.85 + Math.random() * 0.2);
  const pos = new THREE.Vector3(Math.cos(ang) * rad, 0, Math.sin(ang) * rad);

  // 别刷在玩家脸上
  if (pos.distanceTo(player.position) < 10) {
    pos.multiplyScalar(-1);
  }

  // 别刷在立柱里
  for (const c of world.colliders) {
    const d = Math.hypot(pos.x - c.x, pos.z - c.z);
    if (d < c.radius + 1.5) {
      pos.x += (pos.x - c.x) * 1.6;
      pos.z += (pos.z - c.z) * 1.6;
    }
  }

  const tier = Math.floor((game.wave - 1) / 2);
  const e = new Enemy(scene, pos, tier);
  enemies.push(e);

  // 出生光效
  fx.spawnBurst(new THREE.Vector3(pos.x, 1.1, pos.z), 0xff2e7b, 2.2, 0.45);
}

/* ------------------------- 射击 ------------------------- */
function shoot() {
  if (!player.alive) return;
  if (!weapon.canFire()) return;      // 冷却 / 空仓 / 换弹中都直接返回

  const res = weapon.fire(enemies);
  game.shotsFired++;

  // 后坐力：临时抬枪，随后自动回正（不会永久抬高视角）
  player.addRecoil(CONFIG.weapon.recoil * 0.012);
  player.shake = Math.min(1, player.shake + 0.12);

  if (res.hit && res.enemy) {
    game.shotsHit++;
    const killed = res.enemy.takeDamage(CONFIG.weapon.damage);

    fx.spawnBurst(res.point, 0xff77aa, 1.0, 0.24);
    hud.showHitmarker(killed);

    if (killed) onKill(res.enemy, res.point);
  } else {
    fx.spawnBurst(res.point, 0x6fb2ff, 0.55, 0.2);
  }
}

function onKill(enemy, point) {
  game.kills++;
  game.combo++;
  game.comboTimer = 3.0;
  game.maxCombo = Math.max(game.maxCombo, game.combo);

  const multiplier = 1 + Math.min(1.5, (game.combo - 1) * 0.25);
  const gained = Math.round(CONFIG.enemy.scorePerKill * multiplier);
  game.score += gained;

  hud.setKills(game.kills);
  hud.setScore(game.score);
  hud.setCombo(game.combo);
  hud.addKillFeed(`+${gained}  PURGE // ×${game.combo}`);

  // 击杀爆炸
  const p = point.clone();
  fx.spawnBurst(p, 0xffb347, 3.2, 0.5);
  fx.spawnBurst(p, 0xff2e7b, 4.4, 0.42);
}

/* ------------------------- 游戏流程 ------------------------- */
function startGame() {
  // 清理上一局
  enemies.forEach((e) => e.forceRemove());
  enemies.length = 0;
  fx.clear();

  game.score = 0;
  game.kills = 0;
  game.combo = 0;
  game.maxCombo = 0;
  game.comboTimer = 0;
  game.shotsFired = 0;
  game.shotsHit = 0;
  game.playTime = 0;
  game.elapsed = 0;
  game.waveClearing = false;
  game.waveClearTimer = 0;

  player.reset();
  weapon.ammo = weapon.magSize;
  weapon.reloading = false;
  weapon.reloadTimer = 0;

  hud.setScore(0);
  hud.setKills(0);
  hud.setCombo(1);
  hud.setHp(player.hp, CONFIG.player.maxHp);
  hud.setAmmo(weapon.ammo, weapon.magSize);
  hud.setCrosshairSpread(0);

  const raw = nameInput.value.trim();
  game.playerName = (raw || 'PLAYER').slice(0, 12);

  startWave(1);

  game.state = STATE.PLAYING;
  showScreen(null);
  hud.show();
  lockPointer();
}

function pauseGame() {
  if (game.state !== STATE.PLAYING) return;
  game.state = STATE.PAUSED;
  input.firing = false;
  hud.hide();
  showScreen('pause');
  if (document.pointerLockElement) document.exitPointerLock();
}

function resumeGame() {
  if (game.state !== STATE.PAUSED) return;
  game.state = STATE.PLAYING;
  showScreen(null);
  hud.show();
  lockPointer();
}

async function gameOver() {
  game.state = STATE.OVER;
  input.firing = false;
  hud.hide();
  if (document.pointerLockElement) document.exitPointerLock();

  const accuracy = game.shotsFired > 0
    ? Math.round((game.shotsHit / game.shotsFired) * 1000) / 10
    : 0;

  document.getElementById('res-score').textContent = game.score;
  document.getElementById('res-wave').textContent = game.wave;
  document.getElementById('res-kills').textContent = game.kills;
  document.getElementById('res-acc').textContent = accuracy + '%';
  document.getElementById('res-combo').textContent = game.maxCombo;
  document.getElementById('res-time').textContent = Math.floor(game.playTime) + 's';

  const statusEl = document.getElementById('submit-status');
  statusEl.className = 'submit-status';
  statusEl.textContent = '正在提交成绩…';

  showScreen('over');

  const res = await API.submitScore({
    name: game.playerName,
    score: game.score,
    wave: game.wave,
    kills: game.kills,
    accuracy,
  });

  if (res.ok) {
    statusEl.className = 'submit-status ' + (res.offline ? 'warn' : 'ok');
    statusEl.textContent = res.offline
      ? '后端未连接，成绩已保存在本地'
      : '成绩已写入数据库 ✓';
  } else {
    statusEl.className = 'submit-status warn';
    statusEl.textContent = '提交失败：' + (res.error || '未知错误');
  }
}

/* ------------------------- 排行榜 ------------------------- */
async function openLeaderboard() {
  showScreen('leader');
  const tbody = document.getElementById('leader-body');
  const statusEl = document.getElementById('leader-status');
  tbody.innerHTML = '';
  statusEl.className = 'submit-status';
  statusEl.textContent = '加载中…';

  const res = await API.fetchLeaderboard(10);
  if (!res.ok) {
    statusEl.className = 'submit-status warn';
    statusEl.textContent = '加载失败';
    return;
  }
  statusEl.className = 'submit-status ' + (res.offline ? 'warn' : 'ok');
  statusEl.textContent = res.offline ? '（后端未连接，显示本地记录）' : '（来自 SQLite 数据库）';

  if (!res.list.length) {
    tbody.innerHTML = '<tr><td colspan="5" style="color:#4e6683">还没有记录，快去打一局</td></tr>';
    return;
  }

  res.list.forEach((row, i) => {
    const tr = document.createElement('tr');
    if (row.name === game.playerName) tr.className = 'me';
    tr.innerHTML = `
      <td>${i + 1}</td>
      <td>${(row.name || 'PLAYER').replace(/[<>&]/g, '')}</td>
      <td>${row.score}</td>
      <td>${row.wave ?? '-'}</td>
      <td>${row.accuracy ?? '-'}%</td>
    `;
    tbody.appendChild(tr);
  });
}

/* ------------------------- 输入 ------------------------- */
document.getElementById('btn-start').addEventListener('click', startGame);
document.getElementById('btn-resume').addEventListener('click', resumeGame);
document.getElementById('btn-quit').addEventListener('click', () => {
  game.state = STATE.MENU;
  showScreen('start');
});
document.getElementById('btn-restart').addEventListener('click', startGame);
document.getElementById('btn-leaderboard').addEventListener('click', openLeaderboard);
document.getElementById('btn-leader-back').addEventListener('click', () => {
  showScreen(game.state === STATE.OVER ? 'over' : 'start');
});

canvas.addEventListener('click', () => {
  if (game.state === STATE.PAUSED) return;
  if (game.state === STATE.PLAYING && !document.pointerLockElement) {
    lockPointer();
  }
});

document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  if (!locked && game.state === STATE.PLAYING) {
    pauseGame();
  }
});

document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas) return;
  if (game.state !== STATE.PLAYING) return;
  player.onMouseMove(e.movementX || 0, e.movementY || 0);
  weapon.addSway(e.movementX || 0, e.movementY || 0);
});

document.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  if (game.state !== STATE.PLAYING) return;
  if (document.pointerLockElement !== canvas) return;
  input.firing = true;
});

document.addEventListener('mouseup', (e) => {
  if (e.button === 0) input.firing = false;
});

window.addEventListener('keydown', (e) => {
  if (game.state === STATE.PLAYING) {
    player.onKeyDown(e.code);
    if (e.code === 'KeyR') {
      weapon.startReload();
    }
    if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
      e.preventDefault();
    }
    if (e.code === 'Escape') {
      pauseGame();
    }
  }
});

window.addEventListener('keyup', (e) => {
  player.onKeyUp(e.code);
});

window.addEventListener('blur', () => {
  input.firing = false;
});

window.addEventListener('resize', resizeToCanvas);
if (window.ResizeObserver) {
  new ResizeObserver(resizeToCanvas).observe(canvas);
}

/* ------------------------- 主循环 ------------------------- */
let lastTime = performance.now();

function tick(now) {
  requestAnimationFrame(tick);

  const dtRaw = (now - lastTime) / 1000;
  lastTime = now;
  const dt = Math.min(0.05, dtRaw);   // 防止切后台后一帧巨大

  const active = game.state === STATE.PLAYING;

  if (active) {
    game.elapsed += dt;
    game.playTime += dt;
    world.update(game.elapsed);

    // 连杀计时
    if (game.comboTimer > 0) {
      game.comboTimer -= dt;
      if (game.comboTimer <= 0 && game.combo > 0) {
        game.combo = 0;
        hud.setCombo(1);
      }
    }

    // 玩家
    player.update(dt, world.colliders);

    // 射击（按住连发）
    if (input.firing && weapon.canFire()) {
      shoot();
    }

    // 武器表现
    const moveSpeed = Math.hypot(player.velocity.x, player.velocity.z);
    weapon.update(dt, game.elapsed, moveSpeed);

    // 敌人
    let totalDamage = 0;
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      const dmg = e.update(dt, player.position, enemies, world.colliders, game.elapsed);
      totalDamage += dmg;
      if (e.state === 'dead') {
        enemies.splice(i, 1);
      }
    }

    if (totalDamage > 0 && player.alive) {
      player.takeDamage(totalDamage, enemies[0] ? enemies[0].position : player.position);
      hud.flashDamage(0.65);
    }

    // 波次刷怪
    if (game.spawnQueue > 0 && enemies.length < CONFIG.waves.maxAlive) {
      game.spawnTimer -= dt;
      if (game.spawnTimer <= 0) {
        spawnEnemy();
        game.spawnQueue--;
        game.spawnTimer = 0.55;
      }
    }

    // 本波清空 → 下一波
    if (game.spawnQueue === 0 && enemies.length === 0) {
      if (!game.waveClearing) {
        game.waveClearing = true;
        game.waveClearTimer = 2.2;
        hud.showWaveBanner(`WAVE ${game.wave} CLEAR`, 1800);
        game.score += 200;
        hud.setScore(game.score);
      } else {
        game.waveClearTimer -= dt;
        if (game.waveClearTimer <= 0) {
          startWave(game.wave + 1);
        }
      }
    }

    // HUD 刷新
    hud.setHp(player.hp, CONFIG.player.maxHp);
    hud.setAmmo(weapon.ammo, weapon.magSize);

    // 打空自动换弹（也可以随时按 R 手动换）
    if (weapon.ammo === 0 && !weapon.reloading) weapon.startReload();

    const needReload = weapon.ammo === 0 && !weapon.reloading;
    hud.setReloadHint(needReload, weapon.reloading);

    const spread = Math.min(16, Math.hypot(player.velocity.x, player.velocity.z) * 1.2
                              + weapon.recoil * 7);
    hud.setCrosshairSpread(spread);

    hud.lowHpWarning(player.hp < 30);

    // 死亡判定
    if (!player.alive && game.state === STATE.PLAYING) {
      gameOver();
    }
  } else {
    // 菜单 / 暂停时也推进一点时间，让天空和地面继续动（不推进游戏逻辑）
    game.elapsed += dt * 0.35;
    world.update(game.elapsed);
    if (game.state === STATE.OVER || game.state === STATE.MENU) {
      player._applyCamera();
    }
    weapon.update(dt, game.elapsed, 0);
  }

  fx.update(dt);
  hud.update(dt);

  renderer.render(scene, camera);
}

requestAnimationFrame(tick);

/* ------------------------- 启动时检查后端 ------------------------- */
(async () => {
  const ok = await API.pingBackend();
  backendStatus.className = 'backend-status ' + (ok ? 'online' : 'offline');
  backendStatus.textContent = ok
    ? '● 后端已连接（成绩会写入 SQLite）'
    : '○ 后端未连接（成绩先存本地，启动后端后自动入库）';
})();

// 方便调试：控制台可以访问
window.__game = { game, player, weapon, enemies, scene, camera, renderer, shoot, startWave };

/* ------------------------- 调试用自动开局 -------------------------
 * 访问 index.html?autostart=1 可跳过开始界面直接进入游戏，
 * 便于录屏 / 自动化截图测试（正常游玩不用管它）。
 */
if (new URLSearchParams(location.search).has('autostart')) {
  nameInput.value = 'DEBUG';
  setTimeout(() => {
    startGame();
    // 附加 ?testenemy=1 会在正前方摆三只敌人，方便截图 / 检查着色器
    if (new URLSearchParams(location.search).has('testenemy')) {
      for (let i = -1; i <= 1; i++) {
        const e = new Enemy(scene, new THREE.Vector3(i * 3.2, 0, -9), 1);
        enemies.push(e);
      }
    }
    if (new URLSearchParams(location.search).has('autofire')) {
      setInterval(() => { if (game.state === STATE.PLAYING) shoot(); }, 260);
    }
  }, 300);
}