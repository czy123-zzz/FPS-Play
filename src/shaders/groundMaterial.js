import * as THREE from 'three';

/**
 * 地面材质（手写 GLSL）
 * - fwidth 做屏幕空间抗锯齿的双层网格（1m 细格 + 10m 粗格）
 * - 从中心向外扩散的脉冲能量环
 * - 距离淡出，和天空自然衔接
 */
const vertexShader = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uTime;
  uniform vec3  uColorNear;
  uniform vec3  uColorFar;
  uniform vec3  uLineColor;
  uniform vec3  uPulseColor;

  varying vec3 vWorldPos;

  float gridLine(vec2 p, float scale) {
    vec2 coord = p * scale;
    // 屏幕空间导数，避免远处摩尔纹
    vec2 d = fwidth(coord);
    vec2 g = abs(fract(coord - 0.5) - 0.5) / max(d, vec2(1e-5));
    return 1.0 - min(min(g.x, g.y), 1.0);
  }

  void main() {
    vec2 p = vWorldPos.xz;
    float dist = length(p);

    // 基础渐变
    vec3 col = mix(uColorNear, uColorFar, smoothstep(0.0, 34.0, dist));

    // 双层网格
    float fine  = gridLine(p, 1.0);
    float coarse = gridLine(p, 0.1);
    col += uLineColor * fine * 0.22;
    col += uLineColor * coarse * 0.65;

    // 从中心扩散的脉冲环
    float ringR = mod(uTime * 7.0, 48.0);
    float ring = smoothstep(0.5, 0.0, abs(dist - ringR));
    col += uPulseColor * ring * 0.55;

    // 中心光圈
    col += uPulseColor * smoothstep(3.0, 0.0, dist) * 0.25;

    // 边缘淡出
    col *= 1.0 - smoothstep(30.0, 52.0, dist);

    gl_FragColor = vec4(col, 1.0);
  }
`;

export function createGroundMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uTime:       { value: 0 },
      uColorNear:  { value: new THREE.Color(0x0b0f1e) },
      uColorFar:   { value: new THREE.Color(0x02030a) },
      uLineColor:  { value: new THREE.Color(0x1b4b8f) },
      uPulseColor: { value: new THREE.Color(0xff2e63) },
    },
  });
}