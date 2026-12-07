// 全局可调参数：想调难度 / 手感，改这里就够了
export const CONFIG = {
  arena: {
    radius: 42,          // 竞技场半径（玩家不能超过）
    groundSize: 120,
    pillars: 10,         // 场景立柱数量（掩体）
  },
  player: {
    eyeHeight: 1.7,
    radius: 0.45,
    speed: 7.2,          // m/s
    sprintMultiplier: 1.7,
    accel: 14,           // 加速度（越大越跟手）
    friction: 10,
    maxHp: 100,
    mouseSensitivity: 0.0022,
    fov: 78,
  },
  weapon: {
    fireRate: 0.14,      // 秒 / 发
    damage: 34,
    range: 120,
    magSize: 30,
    reloadTime: 1.5,
    spread: 0.012,       // 散布（弧度）
    recoil: 0.9,
  },
  enemy: {
    maxHp: 100,
    speedMin: 1.6,
    speedMax: 3.2,
    spawnRadius: 34,
    attackRange: 2.0,
    attackDamage: 9,
    attackCooldown: 0.85,
    scorePerKill: 100,
  },
  waves: {
    baseCount: 4,
    growth: 2,           // 每波 +2 只
    maxAlive: 14,
    interval: 3.0,
  },
  // 后端地址：本机起 FastAPI 后默认就是它
  api: {
    baseUrl: 'http://127.0.0.1:8000',
    enabled: true,
  },
};