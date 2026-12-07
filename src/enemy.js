import * as THREE from 'three';
import { CONFIG } from './config.js';
import { createEnemyMaterial } from './shaders/enemyMaterial.js';

const ENEMY_STATE = { SPAWNING: 'spawning', ALIVE: 'alive', DYING: 'dying', DEAD: 'dead' };

let _geoCache = null;

/**
 * 敌人：一个自发光核心 + 一层线框外壳，会朝玩家移动并在贴身时攻击。
 * 死亡时走"溶解"流程（uDissolve 从 0 推到 1，配合 vertex 阶段的噪声沸腾）。
 */
export class Enemy {
  constructor(scene, position, tier = 0) {
    this.scene = scene;
    this.state = ENEMY_STATE.SPAWNING;
    this.spawnTimer = 0;
    this.life = 0;

    // 波次越高越强
    this.tier = tier;
    this.maxHp = CONFIG.enemy.maxHp * (1 + tier * 0.35);
    this.hp = this.maxHp;
    this.speed = THREE.MathUtils.lerp(CONFIG.enemy.speedMin, CONFIG.enemy.speedMax, Math.random())
                 * (1 + tier * 0.08);
    this.attackTimer = 0;

    if (!_geoCache) _geoCache = new THREE.IcosahedronGeometry(0.85, 1);

    this.material = createEnemyMaterial();
    this.mesh = new THREE.Mesh(_geoCache, this.material);
    this.mesh.position.copy(position);
    this.mesh.position.y = 1.15;
    this.mesh.castShadow = false;
    this.mesh.userData.enemy = this;   // 供射线检测反查

    // 线框外壳
    const wireGeo = new THREE.WireframeGeometry(_geoCache);
    this.wireMat = new THREE.LineBasicMaterial({
      color: 0xff5b7f,
      transparent: true,
      opacity: 0.35,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.wire = new THREE.LineSegments(wireGeo, this.wireMat);
    this.mesh.add(this.wire);
    this.wire.scale.setScalar(1.18);

    scene.add(this.mesh);

    // 出生：从地面下方升起 + 缩放
    this.mesh.scale.setScalar(0.01);
    this.mesh.position.y = -1;

    this._dir = new THREE.Vector3();
    this._avoid = new THREE.Vector3();
    this.spawnScale = 0;
  }

  get position() { return this.mesh.position; }

  /** 被子弹命中 */
  takeDamage(dmg) {
    if (this.state !== ENEMY_STATE.ALIVE) return false;
    this.hp -= dmg;
    this.material.uniforms.uHitFlash.value = 1.0;
    if (this.hp <= 0) {
      this.startDying();
      return true;   // 击杀
    }
    return false;
  }

  startDying() {
    this.state = ENEMY_STATE.DYING;
    this.dissolve = 0;
    this.deathTime = 0;
  }

  /**
   * @param {number} dt
   * @param {THREE.Vector3} playerPos
   * @param {Enemy[]} others  用于互相排斥，避免全部重叠成一坨
   * @param {object[]} colliders 立柱，简单绕行
   * @returns {number} 本帧对玩家造成的伤害
   */
  update(dt, playerPos, others, colliders, elapsed) {
    const u = this.material.uniforms;
    u.uTime.value = elapsed;
    this.life += dt;

    // 受击闪白快速回落
    u.uHitFlash.value = Math.max(0, u.uHitFlash.value - dt * 5.0);

    if (this.state === ENEMY_STATE.SPAWNING) {
      this.spawnTimer += dt;
      const k = Math.min(1, this.spawnTimer / 0.55);
      const ease = 1 - Math.pow(1 - k, 3);
      this.mesh.scale.setScalar(ease);
      this.mesh.position.y = -1 + ease * 2.15;
      if (k >= 1) {
        this.state = ENEMY_STATE.ALIVE;
        this.mesh.position.y = 1.15;
      }
      return 0;
    }

    if (this.state === ENEMY_STATE.DYING) {
      this.deathTime += dt;
      const k = Math.min(1, this.deathTime / 0.6);
      u.uDissolve.value = k * 1.15;
      this.mesh.scale.setScalar(1 + k * 0.5);
      this.wireMat.opacity = 0.35 * (1 - k);
      if (k >= 1) {
        this.state = ENEMY_STATE.DEAD;
        this.dispose();
      }
      return 0;
    }

    if (this.state !== ENEMY_STATE.ALIVE) return 0;

    // ---- 移动：朝玩家 ----
    this._dir.copy(playerPos).sub(this.mesh.position);
    this._dir.y = 0;
    const distToPlayer = this._dir.length();
    if (distToPlayer > 1e-4) this._dir.divideScalar(distToPlayer);

    // 与同伴分离
    this._avoid.set(0, 0, 0);
    for (const o of others) {
      if (o === this || o.state === ENEMY_STATE.DEAD) continue;
      const dx = this.mesh.position.x - o.mesh.position.x;
      const dz = this.mesh.position.z - o.mesh.position.z;
      const d2 = dx * dx + dz * dz;
      const minD = 1.6;
      if (d2 < minD * minD && d2 > 1e-6) {
        const d = Math.sqrt(d2);
        this._avoid.x += (dx / d) * (1 - d / minD);
        this._avoid.z += (dz / d) * (1 - d / minD);
      }
    }

    // 立柱绕行
    for (const c of colliders) {
      const dx = this.mesh.position.x - c.x;
      const dz = this.mesh.position.z - c.z;
      const d = Math.hypot(dx, dz);
      const minD = c.radius + 1.2;
      if (d < minD && d > 1e-4) {
        this._avoid.x += (dx / d) * (1 - d / minD) * 1.6;
        this._avoid.z += (dz / d) * (1 - d / minD) * 1.6;
      }
    }

    const moveDist = this.speed * dt;
    // 贴到玩家身边 1.15m 就停下，避免直接穿过玩家
    if (distToPlayer > 1.15) {
      this.mesh.position.x += (this._dir.x + this._avoid.x * 1.4) * moveDist;
      this.mesh.position.z += (this._dir.z + this._avoid.z * 1.4) * moveDist;
    }

    // 悬浮起伏 + 自转，看起来"活"着
    this.mesh.position.y = 1.15 + Math.sin(elapsed * 2.4 + this.life * 1.7) * 0.22;
    this.mesh.rotation.y += dt * 0.9;
    this.mesh.rotation.x += dt * 0.35;
    this.wire.rotation.y -= dt * 1.8;

    // ---- 攻击 ----
    this.attackTimer -= dt;
    let dmg = 0;
    if (distToPlayer < CONFIG.enemy.attackRange && this.attackTimer <= 0) {
      this.attackTimer = CONFIG.enemy.attackCooldown;
      dmg = CONFIG.enemy.attackDamage * (1 + this.tier * 0.15);
      // 攻击时脉冲一下
      u.uHitFlash.value = 0.7;
      this.mesh.scale.setScalar(1.25);
    }
    // 缩放回弹
    const s = this.mesh.scale.x;
    if (s > 1.0) this.mesh.scale.setScalar(THREE.MathUtils.lerp(s, 1.0, Math.min(1, dt * 8)));

    return dmg;
  }

  dispose() {
    this.scene.remove(this.mesh);
    this.material.dispose();
    this.wireMat.dispose();
    this.wire.geometry.dispose();
  }

  /** 彻底移除（重置关卡时用） */
  forceRemove() {
    if (this.state === ENEMY_STATE.DEAD) return;
    this.state = ENEMY_STATE.DEAD;
    this.dispose();
  }
}

export { ENEMY_STATE };