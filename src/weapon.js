import * as THREE from 'three';
import { CONFIG } from './config.js';

/**
 * 枪支：第一人称手部模型（枪身/枪管/准星）+ 后坐力 + 换弹 + 命中射线
 * 枪身材质同样是自写 GLSL（菲涅尔 + 金属冷光），不依赖光源。
 */

const gunVert = /* glsl */ `
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;
  void main() {
    vLocalPos = position;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const gunFrag = /* glsl */ `
  uniform vec3  uColor;
  uniform vec3  uEdge;
  uniform float uGlow;
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;
  void main() {
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(vViewDir);
    float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.5);
    vec3 col = uColor * (0.65 + 0.35 * N.y);
    col += uEdge * fres * uGlow;
    gl_FragColor = vec4(col, 1.0);
  }
`;

function makeGunMaterial(color, edge, glow = 1.0) {
  return new THREE.ShaderMaterial({
    vertexShader: gunVert,
    fragmentShader: gunFrag,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uEdge:  { value: new THREE.Color(edge) },
      uGlow:  { value: glow },
    },
  });
}

export class Weapon {
  constructor(camera, scene, fx) {
    this.camera = camera;
    this.scene = scene;
    this.fx = fx;

    this.magSize = CONFIG.weapon.magSize;
    this.ammo = this.magSize;
    this.reloading = false;
    this.reloadTimer = 0;
    this.cooldown = 0;

    // 后坐 / 摆动状态
    this.recoil = 0;
    this.recoilTarget = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.swayTargetX = 0;
    this.swayTargetY = 0;

    this.buildViewmodel();

    this._ray = new THREE.Raycaster();
    this._dir = new THREE.Vector3();
    this._origin = new THREE.Vector3();
    this._muzzleWorld = new THREE.Vector3();
    this._muzzleLocal = new THREE.Vector3(0.05, 0.06, -0.92);
  }

  buildViewmodel() {
    this.group = new THREE.Group();

    const bodyMat = makeGunMaterial(0x141a24, 0x2b7d99, 0.55);
    const accentMat = makeGunMaterial(0x1d0d16, 0xff2e7a, 0.9);

    // 主体
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.17, 0.62), bodyMat);
    body.position.set(0, 0, -0.1);
    this.group.add(body);

    // 枪管
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 0.5, 10), bodyMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.02, -0.55);
    this.group.add(barrel);

    // 上部导轨（发光条）
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.03, 0.5), accentMat);
    rail.position.set(0, 0.105, -0.15);
    this.group.add(rail);

    // 弹匣
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.22, 0.16), bodyMat);
    mag.position.set(0, -0.17, 0.02);
    mag.rotation.x = -0.12;
    this.group.add(mag);

    // 枪口
    const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.045, 0.1, 10), accentMat);
    muzzle.rotation.x = Math.PI / 2;
    muzzle.position.set(0, 0.02, -0.82);
    this.group.add(muzzle);
    this.muzzleMesh = muzzle;

    // 枪口火焰（加色平面，发射瞬间显形）
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xffd08a, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    this.flash = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 0.45), flashMat);
    this.flash.position.set(0, 0.02, -0.92);
    this.group.add(this.flash);
    this.flashTimer = 0;

    // 手部（简化为两段方块）
    const handMat = makeGunMaterial(0x2b2f38, 0x8899aa, 0.35);
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.26, 0.16), handMat);
    hand.position.set(0.02, -0.24, 0.14);
    hand.rotation.x = 0.35;
    this.group.add(hand);

    // 视口比例：贴着右下角，枪身大部分在屏幕边缘外，只露出后半截
    this.group.scale.setScalar(0.42);
    this.group.position.set(0.4, -0.26, -0.62);
    this.group.rotation.set(0.06, 0.12, -0.04);

    this.camera.add(this.group);
    this.basePos = this.group.position.clone();
    this.baseRot = this.group.rotation.clone();
  }

  /** 鼠标移动 → 枪身轻微滞后摆动 */
  addSway(dx, dy) {
    this.swayTargetX = THREE.MathUtils.clamp(dx * 0.0006, -0.05, 0.05);
    this.swayTargetY = THREE.MathUtils.clamp(dy * 0.0006, -0.05, 0.05);
  }

  canFire() {
    return !this.reloading && this.cooldown <= 0 && this.ammo > 0;
  }

  startReload() {
    if (this.reloading || this.ammo === this.magSize) return;
    this.reloading = true;
    this.reloadTimer = CONFIG.weapon.reloadTime;
  }

  /**
   * 开火：做一次射线检测，返回命中信息
   * @returns {{dir:THREE.Vector3, hit:boolean, point:THREE.Vector3|null, enemy:object|null}}
   */
  fire(enemies) {
    this.cooldown = CONFIG.weapon.fireRate;
    this.ammo--;

    // 后坐
    this.recoilTarget = 1;
    this.recoil = 1;

    // 枪口闪光
    this.flashTimer = 0.06;
    this.flash.material.opacity = 1;
    this.flash.rotation.z = Math.random() * Math.PI;
    this.flash.scale.setScalar(0.9 + Math.random() * 0.5);

    // 射线方向（加散布）
    const dir = this._dir;
    this.camera.getWorldDirection(dir);
    const s = CONFIG.weapon.spread;
    dir.x += (Math.random() - 0.5) * s;
    dir.y += (Math.random() - 0.5) * s;
    dir.z += (Math.random() - 0.5) * s;
    dir.normalize();

    const origin = this._origin.copy(this.camera.position);

    this._ray.set(origin, dir);
    this._ray.far = CONFIG.weapon.range;

    const targets = enemies.filter((e) => e.state === 'alive').map((e) => e.mesh);
    const hits = this._ray.intersectObjects(targets, false);

    let point = null;
    let enemy = null;
    if (hits.length > 0) {
      point = hits[0].point.clone();
      enemy = hits[0].object.userData.enemy || null;
    } else {
      // 没打中敌人 → 打到地面或射程尽头
      point = origin.clone().addScaledVector(dir, CONFIG.weapon.range * 0.35);
    }

    // 曳光起点：枪口世界坐标
    this.group.updateMatrixWorld(true);
    this._muzzleWorld.copy(this._muzzleLocal).applyMatrix4(this.group.matrixWorld);

    this.fx.spawnTracer(this._muzzleWorld, point, 0xbff3ff, 0.08);

    return { dir, hit: !!enemy, point, enemy };
  }

  update(dt, elapsed, moveSpeed) {
    this.cooldown = Math.max(0, this.cooldown - dt);

    // 换弹进度
    if (this.reloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.reloading = false;
        this.ammo = this.magSize;
      }
    }

    // 后坐回收
    this.recoilTarget = Math.max(0, this.recoilTarget - dt * 7);
    this.recoil += (this.recoilTarget - this.recoil) * Math.min(1, dt * 18);

    // 摆动回中
    this.swayX += (this.swayTargetX - this.swayX) * Math.min(1, dt * 6);
    this.swayY += (this.swayTargetY - this.swayY) * Math.min(1, dt * 6);
    this.swayTargetX *= Math.max(0, 1 - dt * 6);
    this.swayTargetY *= Math.max(0, 1 - dt * 6);

    // 走路晃动
    const bob = Math.sin(elapsed * 9) * 0.012 * Math.min(1, moveSpeed / CONFIG.player.speed);
    const bob2 = Math.cos(elapsed * 4.5) * 0.01 * Math.min(1, moveSpeed / CONFIG.player.speed);

    // 换弹时枪身下压旋转
    const reloadK = this.reloading
      ? Math.sin(Math.min(1, (CONFIG.weapon.reloadTime - this.reloadTimer) / CONFIG.weapon.reloadTime) * Math.PI)
      : 0;

    this.group.position.set(
      this.basePos.x + this.swayX + bob,
      this.basePos.y + this.swayY + bob2 - reloadK * 0.18,
      this.basePos.z + this.recoil * 0.09,
    );
    this.group.rotation.set(
      this.baseRot.x + this.recoil * 0.12 - reloadK * 0.7,
      this.baseRot.y + this.swayX * 2.2,
      this.baseRot.z + this.swayY * 2.2 + reloadK * 0.35,
    );

    // 枪口火焰衰减
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      this.flash.material.opacity = Math.max(0, this.flashTimer / 0.06);
      if (this.flashTimer <= 0) this.flash.material.opacity = 0;
    }
  }
}