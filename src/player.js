import * as THREE from 'three';
import { CONFIG } from './config.js';

/**
 * 第一人称控制器
 * - 鼠标（PointerLock）控制 yaw / pitch，pitch 限制在 ±89°
 * - WASD 相对朝向移动，带加速度与摩擦，手感更"重"
 * - 与立柱做圆柱碰撞、与场地边界做圆形约束
 */
export class Player {
  constructor(camera) {
    this.camera = camera;
    this.position = new THREE.Vector3(0, CONFIG.player.eyeHeight, 0);
    this.velocity = new THREE.Vector3();

    this.yaw = 0;
    this.pitch = 0;
    this.recoilPitch = 0;   // 后坐力造成的临时抬枪，会自动回落

    this.hp = CONFIG.player.maxHp;
    this.alive = true;

    this.keys = new Set();
    this.bobTime = 0;
    this.bobOffset = 0;

    // 受击方向的屏幕抖动
    this.shake = 0;
    this.shakeVec = new THREE.Vector3();

    this._forward = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._wish = new THREE.Vector3();
    this._tmp = new THREE.Vector3();
  }

  onMouseMove(dx, dy) {
    if (!this.alive) return;
    const s = CONFIG.player.mouseSensitivity;
    this.yaw -= dx * s;
    this.pitch -= dy * s;
    const limit = Math.PI / 2 - 0.01;
    this.pitch = Math.max(-limit, Math.min(limit, this.pitch));
  }

  /** 开火后坐：只叠加到 recoilPitch，不回写 pitch，保证能自动回正 */
  addRecoil(amount) {
    this.recoilPitch = Math.min(0.16, this.recoilPitch + amount);
  }

  onKeyDown(code) { this.keys.add(code); }
  onKeyUp(code) { this.keys.delete(code); }

  reset() {
    this.position.set(0, CONFIG.player.eyeHeight, 0);
    this.velocity.set(0, 0, 0);
    this.yaw = 0;
    this.pitch = 0;
    this.recoilPitch = 0;   // 后坐力造成的临时抬枪，会自动回落
    this.hp = CONFIG.player.maxHp;
    this.alive = true;
    this.shake = 0;
    this.keys.clear();
  }

  takeDamage(amount, fromPos) {
    if (!this.alive) return;
    this.hp = Math.max(0, this.hp - amount);
    this.shake = Math.min(1.2, this.shake + 0.5);

    // 受击方向（用于屏幕震动偏向）
    this._tmp.copy(fromPos).sub(this.position).setY(0).normalize();
    this.shakeVec.copy(this._tmp);

    if (this.hp <= 0) {
      this.hp = 0;
      this.alive = false;
    }
  }

  /** 返回当前视线方向 */
  getLookDirection(out = new THREE.Vector3()) {
    return out.set(
      -Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      -Math.cos(this.yaw) * Math.cos(this.pitch),
    ).normalize();
  }

  update(dt, colliders) {
    if (!this.alive) {
      // 死亡时镜头自然下坠
      this.position.y += (0.6 - this.position.y) * Math.min(1, dt * 4);
      this._applyCamera();
      return;
    }

    const sprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const maxSpeed = CONFIG.player.speed * (sprint ? CONFIG.player.sprintMultiplier : 1);

    // 朝向基向量（只取水平面）
    this._forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this._right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    this._wish.set(0, 0, 0);
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) this._wish.add(this._forward);
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) this._wish.sub(this._forward);
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) this._wish.add(this._right);
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) this._wish.sub(this._right);
    const moving = this._wish.lengthSq() > 0;
    if (moving) this._wish.normalize();

    // 加速度 + 摩擦
    const accel = CONFIG.player.accel;
    const friction = CONFIG.player.friction;
    this.velocity.x += this._wish.x * accel * maxSpeed * dt;
    this.velocity.z += this._wish.z * accel * maxSpeed * dt;

    if (!moving) {
      const damp = Math.max(0, 1 - friction * dt);
      this.velocity.x *= damp;
      this.velocity.z *= damp;
    }

    // 限速
    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (horizSpeed > maxSpeed) {
      const k = maxSpeed / horizSpeed;
      this.velocity.x *= k;
      this.velocity.z *= k;
    }

    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;

    this._resolveCollisions(colliders);

    // 走路镜头起伏
    const speedNow = Math.hypot(this.velocity.x, this.velocity.z);
    this.bobTime += dt * speedNow * 1.5;
    const targetBob = Math.sin(this.bobTime * 2.0) * 0.045 * Math.min(1, speedNow / CONFIG.player.speed);
    this.bobOffset += (targetBob - this.bobOffset) * Math.min(1, dt * 10);

    // 屏幕震动衰减
    this.shake = Math.max(0, this.shake - dt * 2.2);

    // 后坐力回正
    this.recoilPitch += (0 - this.recoilPitch) * Math.min(1, dt * 7.5);

    this._applyCamera();
  }

  _resolveCollisions(colliders) {
    // 立柱（圆柱）碰撞
    for (const c of colliders) {
      const dx = this.position.x - c.x;
      const dz = this.position.z - c.z;
      const dist = Math.hypot(dx, dz);
      const minDist = c.radius + CONFIG.player.radius;
      if (dist < minDist && dist > 1e-4) {
        const push = (minDist - dist);
        this.position.x += (dx / dist) * push;
        this.position.z += (dz / dist) * push;
        // 撞墙消掉法向速度，避免贴墙抖动
        const nx = dx / dist, nz = dz / dist;
        const vn = this.velocity.x * nx + this.velocity.z * nz;
        if (vn < 0) {
          this.velocity.x -= vn * nx;
          this.velocity.z -= vn * nz;
        }
      }
    }

    // 场地圆形边界
    const r = Math.hypot(this.position.x, this.position.z);
    const limit = CONFIG.arena.radius - CONFIG.player.radius;
    if (r > limit) {
      const k = limit / r;
      this.position.x *= k;
      this.position.z *= k;
      this.velocity.multiplyScalar(0.4);
    }
  }

  _applyCamera() {
    this.camera.position.set(this.position.x, this.position.y + this.bobOffset, this.position.z);

    // 震动
    let sx = 0, sy = 0;
    if (this.shake > 0.001) {
      const s = this.shake * this.shake * 0.12;
      sx = (Math.random() - 0.5) * 2 * s;
      sy = (Math.random() - 0.5) * 2 * s;
      this.camera.position.x += sx;
      this.camera.position.y += sy;
    }

    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch + this.recoilPitch;
    // roll 轻微倾斜，命中反馈更明显
    this.camera.rotation.z = this.shake * this.shakeVec.x * 0.12;
  }
}