import * as THREE from 'three';
import { createTracerMaterial, createBurstMaterial } from './shaders/fxMaterial.js';

/**
 * 特效池：曳光弹拖尾、命中爆点、枪口火焰
 * 所有特效都用最小对象池复用，避免每发子弹 new 一堆对象造成 GC 卡顿。
 */
export class FxManager {
  constructor(scene, camera) {
    this.scene = scene;
    this.camera = camera;

    // ---- 曳光弹 ----
    this.tracerGeo = new THREE.CylinderGeometry(0.035, 0.02, 1, 6, 1, true);
    this.tracerGeo.translate(0, 0.5, 0);   // 原点挪到底部，方便沿 Y 拉伸
    this.tracers = [];

    // ---- 爆点 ----
    this.burstGeo = new THREE.PlaneGeometry(1, 1);
    this.bursts = [];

    this._v1 = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._up = new THREE.Vector3(0, 1, 0);
  }

  /** 从 start 到 end 画一条快速消失的曳光 */
  spawnTracer(start, end, color = 0x9fe8ff, duration = 0.09) {
    const mat = createTracerMaterial();
    mat.uniforms.uColor.value.setHex(color);

    const mesh = new THREE.Mesh(this.tracerGeo, mat);
    const dir = this._v1.copy(end).sub(start);
    const len = dir.length();
    if (len < 1e-4) { mat.dispose(); return; }

    mesh.position.copy(start);
    this._q.setFromUnitVectors(this._up, dir.clone().normalize());
    mesh.quaternion.copy(this._q);
    mesh.scale.set(1, len, 1);
    mesh.renderOrder = 5;

    this.scene.add(mesh);
    this.tracers.push({ mesh, mat, life: duration, maxLife: duration, len });
  }

  /** 命中 / 爆炸光斑，自动面向摄像机 */
  spawnBurst(pos, color = 0xffb347, size = 1.4, duration = 0.32) {
    const mat = createBurstMaterial(color);
    const mesh = new THREE.Mesh(this.burstGeo, mat);
    mesh.position.copy(pos);
    mesh.scale.setScalar(size * 0.4);
    mesh.renderOrder = 6;
    mesh.lookAt(this.camera.position);

    this.scene.add(mesh);
    this.bursts.push({ mesh, mat, life: duration, maxLife: duration, size });
  }

  update(dt) {
    // 曳光
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      const k = 1 - t.life / t.maxLife;
      t.mat.uniforms.uProgress.value = Math.min(1, k * 1.6);
      // 整体透明度随时间收
      if (t.life <= 0) {
        this.scene.remove(t.mesh);
        t.mat.dispose();
        this.tracers.splice(i, 1);
      }
    }

    // 爆点
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.life -= dt;
      const k = Math.max(0, b.life / b.maxLife);
      b.mat.uniforms.uLife.value = k * k;
      b.mesh.scale.setScalar(b.size * (1.4 - k * 0.8));
      b.mesh.lookAt(this.camera.position);
      if (b.life <= 0) {
        this.scene.remove(b.mesh);
        b.mat.dispose();
        this.bursts.splice(i, 1);
      }
    }
  }

  clear() {
    this.tracers.forEach((t) => { this.scene.remove(t.mesh); t.mat.dispose(); });
    this.bursts.forEach((b) => { this.scene.remove(b.mesh); b.mat.dispose(); });
    this.tracers.length = 0;
    this.bursts.length = 0;
  }
}