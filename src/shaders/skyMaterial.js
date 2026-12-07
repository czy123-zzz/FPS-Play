import * as THREE from 'three';
import { NOISE_GLSL } from './noise.js';

/**
 * 天空穹顶（手写 GLSL）
 * - 垂直渐变（地平线暖色 → 天顶冷色）
 * - 噪声星云 + 闪烁星点
 * 使用 BackSide 的大球体，避免额外渲染管线的复杂度。
 */
const vertexShader = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uTime;
  uniform vec3  uTop;
  uniform vec3  uBottom;
  uniform vec3  uHorizon;

  varying vec3 vDir;

  ${NOISE_GLSL}

  // 伪随机
  float hash(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  void main() {
    vec3 dir = normalize(vDir);
    float h = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);

    vec3 col = mix(uBottom, uTop, pow(h, 1.35));
    // 地平线附近加一条暖光带
    col += uHorizon * pow(1.0 - abs(dir.y), 12.0) * 0.65;

    // 星云
    float n = snoise(dir * 3.2 + vec3(0.0, uTime * 0.02, 0.0));
    n = smoothstep(0.25, 0.95, n);
    col += vec3(0.15, 0.05, 0.35) * n * 0.55 * smoothstep(0.05, 0.5, dir.y);

    // 星点：把方向量化到网格，命中概率处点亮
    vec3 cell = floor(dir * 260.0);
    float star = step(0.9975, hash(cell));
    float twinkle = 0.6 + 0.4 * sin(uTime * 2.2 + hash(cell + 7.0) * 30.0);
    col += vec3(0.85, 0.92, 1.0) * star * twinkle * smoothstep(0.0, 0.25, dir.y);

    gl_FragColor = vec4(col, 1.0);
  }
`;

export function createSkyMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uTime:    { value: 0 },
      uTop:     { value: new THREE.Color(0x03040f) },
      uBottom:  { value: new THREE.Color(0x0a0f24) },
      uHorizon: { value: new THREE.Color(0x6d1030) },
    },
    side: THREE.BackSide,
    depthWrite: false,
  });
}