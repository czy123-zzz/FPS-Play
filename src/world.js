import * as THREE from 'three';
import { CONFIG } from './config.js';
import { createGroundMaterial } from './shaders/groundMaterial.js';
import { createSkyMaterial } from './shaders/skyMaterial.js';

/**
 * 场景搭建：天空穹顶 + 程序化网格地面 + 立柱掩体 + 能量边界
 * 全部材质均为手写 GLSL，不使用贴图。
 */

const pillarVert = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying float vLocalY;
  void main() {
    vLocalY = position.y;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const pillarFrag = /* glsl */ `
  uniform float uTime;
  uniform vec3  uBase;
  uniform vec3  uGlow;
  varying vec3 vWorldPos;
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying float vLocalY;

  void main() {
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(vViewDir);
    float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.0);

    // 每 1.2m 一条发光横带
    float band = smoothstep(0.48, 0.5, fract(vLocalY * 0.85))
               - smoothstep(0.5, 0.52, fract(vLocalY * 0.85));
    band = clamp(band, 0.0, 1.0);

    // 自下而上的扫描光
    float scan = smoothstep(0.06, 0.0, abs(fract(vLocalY * 0.18 - uTime * 0.12) - 0.5));

    vec3 col = uBase;
    col += uGlow * fres * 1.2;
    col += uGlow * band * 0.55;
    col += uGlow * scan * 0.45;

    gl_FragColor = vec4(col, 1.0);
  }
`;

const ringVert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const ringFrag = /* glsl */ `
  uniform float uTime;
  uniform vec3  uColor;
  varying vec2 vUv;
  void main() {
    float flow = 0.55 + 0.45 * sin(vUv.x * 120.0 - uTime * 4.0);
    float a = flow;
    gl_FragColor = vec4(uColor * (0.6 + a), a);
  }
`;

export function buildWorld(scene, camera) {
  const updatables = [];
  const colliders = [];

  // ---------- 天空 ----------
  const skyMat = createSkyMaterial();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 48, 32), skyMat);
  sky.frustumCulled = false;
  scene.add(sky);
  // 天穹跟着相机走，避免玩家移动后看到球体接缝
  updatables.push((t) => {
    skyMat.uniforms.uTime.value = t;
    if (camera) sky.position.copy(camera.position);
  });

  // ---------- 地面 ----------
  const groundMat = createGroundMaterial();
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(CONFIG.arena.groundSize, CONFIG.arena.groundSize, 1, 1),
    groundMat,
  );
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);
  updatables.push((t) => { groundMat.uniforms.uTime.value = t; });

  // ---------- 立柱掩体 ----------
  const pillarGeo = new THREE.BoxGeometry(2.2, 6.5, 2.2, 1, 12, 1);
  const pillarMats = [
    new THREE.ShaderMaterial({
      vertexShader: pillarVert, fragmentShader: pillarFrag,
      uniforms: {
        uTime: { value: 0 },
        uBase: { value: new THREE.Color(0x0a1224) },
        uGlow: { value: new THREE.Color(0x27b7ff) },
      },
    }),
    new THREE.ShaderMaterial({
      vertexShader: pillarVert, fragmentShader: pillarFrag,
      uniforms: {
        uTime: { value: 0 },
        uBase: { value: new THREE.Color(0x140a1e) },
        uGlow: { value: new THREE.Color(0xc23bff) },
      },
    }),
  ];
  const pillarUniforms = pillarMats.map((m) => m.uniforms);

  const count = CONFIG.arena.pillars;
  for (let i = 0; i < count; i++) {
    const ang = (i / count) * Math.PI * 2 + 0.35;
    const rad = 12 + (i % 3) * 8;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;

    const p = new THREE.Mesh(pillarGeo, pillarMats[i % 2]);
    p.position.set(x, 3.25, z);
    p.rotation.y = ang * 1.7;
    scene.add(p);

    colliders.push({ x, z, radius: 1.75 });
  }
  updatables.push((t) => { pillarUniforms.forEach((u) => { u.uTime.value = t; }); });

  // ---------- 能量边界环 ----------
  const ringMat = new THREE.ShaderMaterial({
    vertexShader: ringVert,
    fragmentShader: ringFrag,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(0x1e7dff) },
    },
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(CONFIG.arena.radius - 0.35, CONFIG.arena.radius, 128),
    ringMat,
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  scene.add(ring);
  updatables.push((t) => { ringMat.uniforms.uTime.value = t; });

  return {
    colliders,
    update(elapsed) {
      for (const fn of updatables) fn(elapsed);
    },
  };
}