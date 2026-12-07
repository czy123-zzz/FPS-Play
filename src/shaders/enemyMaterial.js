import * as THREE from 'three';
import { NOISE_GLSL } from './noise.js';

/**
 * 敌人核心材质（手写 GLSL）
 * 顶点阶段：simplex 噪声沿法线扰动表面 → 呼吸 / 蠕动感
 * 片元阶段：菲涅尔边缘光 + 脉冲配色 + 受击白闪 + 溶解消失（discard + 发光边缘）
 */
const vertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uHitFlash;
  uniform float uDissolve;

  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;
  varying vec3 vWorldPos;

  ${NOISE_GLSL}

  void main() {
    vLocalPos = position;

    // 噪声扰动：越接近溶解，表面越"沸腾"
    float amp = 0.10 + uDissolve * 0.35;
    float n = snoise(position * 1.8 + vec3(0.0, uTime * 0.9, uTime * 0.35));
    vec3 displaced = position + normal * n * amp;

    vec4 worldPos = modelMatrix * vec4(displaced, 1.0);
    vWorldPos = worldPos.xyz;

    // 用原始法线（扰动幅度小，足够）
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - worldPos.xyz);

    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uTime;
  uniform float uHitFlash;
  uniform float uDissolve;
  uniform vec3  uColorA;
  uniform vec3  uColorB;
  uniform vec3  uEdgeColor;

  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;
  varying vec3 vWorldPos;

  ${NOISE_GLSL}

  void main() {
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(vViewDir);

    // 菲涅尔：视线越掠射，边缘越亮
    float fresnel = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.2);

    // 竖直方向的能量脉冲
    float pulse = 0.5 + 0.5 * sin(uTime * 3.2 + vLocalPos.y * 5.0);

    // 简易方向光，让低面数模型出现明显棱面，不至于糊成一个球
    vec3 L = normalize(vec3(0.35, 0.85, 0.4));
    float ndl = max(dot(N, L), 0.0);

    vec3 base = mix(uColorA, uColorB, clamp(pulse * 0.55 + fresnel * 0.55, 0.0, 1.0));
    vec3 col = base * (0.22 + 0.95 * ndl) + uEdgeColor * fresnel * 1.75;

    // 内部呼吸光
    col += uEdgeColor * pulse * 0.18;

    // 受击白闪
    col = mix(col, vec3(1.0, 0.95, 0.9), clamp(uHitFlash, 0.0, 1.0));

    // 溶解：噪声阈值 discard + 灼烧边缘
    if (uDissolve > 0.001) {
      float d = snoise(vLocalPos * 5.0 + vec3(0.0, uTime * 1.6, 0.0)) * 0.5 + 0.5;
      if (d < uDissolve) discard;
      float edge = smoothstep(uDissolve, uDissolve + 0.09, d);
      col += vec3(3.0, 1.6, 0.35) * (1.0 - edge) * 2.4;
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

export function createEnemyMaterial(colorA = 0x2a0d2e, colorB = 0x8e1146,
                                   edgeColor = [1.0, 0.25, 0.42]) {
  return new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uTime:     { value: 0 },
      uHitFlash: { value: 0 },
      uDissolve: { value: 0 },
      uColorA:   { value: new THREE.Color(colorA) },
      uColorB:   { value: new THREE.Color(colorB) },
      uEdgeColor:{ value: new THREE.Vector3(...edgeColor) },
    },
    side: THREE.FrontSide,
  });
}