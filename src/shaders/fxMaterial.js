import * as THREE from 'three';

/**
 * 弹道拖尾材质（手写 GLSL，加色混合）
 * 圆柱体沿自身 Y 轴拉长，uProgress 控制"飞行"进度：
 * 头部亮、尾部随时间衰减 → 激光/曳光弹效果。
 */
const vertexShader = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vViewDir;
  varying vec3 vNormalW;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uProgress;   // 0 → 1
  uniform vec3  uColor;
  varying vec2 vUv;
  varying vec3 vViewDir;
  varying vec3 vNormalW;

  void main() {
    // vUv.y：0 尾 → 1 头
    float t = vUv.y;
    // 头部收束
    float head = smoothstep(uProgress - 0.05, uProgress, t);
    // 尾部淡出
    float tail = smoothstep(0.0, 0.75, t);
    float a = head * tail;

    // 边缘加亮，让拖尾有体积感
    float rim = pow(1.0 - abs(dot(normalize(vNormalW), normalize(vViewDir))), 1.6);
    vec3 col = uColor * (0.8 + rim * 1.8);

    // 整条随时间整体衰减
    a *= 1.0 - smoothstep(0.55, 1.0, uProgress);
    gl_FragColor = vec4(col * a, a);
  }
`;

export function createTracerMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uProgress: { value: 0 },
      uColor:    { value: new THREE.Color(0x9fe8ff) },
    },
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
}

/**
 * 命中爆点 / 枪口火焰：程序化的径向光斑（无贴图依赖）
 */
const burstVert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const burstFrag = /* glsl */ `
  uniform float uLife;      // 1 → 0
  uniform vec3  uColor;
  varying vec2 vUv;

  void main() {
    vec2 p = vUv - 0.5;
    float r = length(p) * 2.0;
    // 中心亮核 + 外环
    float core = smoothstep(1.0, 0.0, r);
    float ring = smoothstep(0.55, 0.35, r) * smoothstep(0.15, 0.4, r);
    float a = (core * core * 0.9 + ring * 0.6) * uLife;
    // 扩张
    a *= smoothstep(1.0, 0.6, r);
    gl_FragColor = vec4(uColor * a * 2.0, a);
  }
`;

export function createBurstMaterial(color = 0xffcc66) {
  return new THREE.ShaderMaterial({
    vertexShader: burstVert,
    fragmentShader: burstFrag,
    uniforms: {
      uLife:  { value: 1 },
      uColor: { value: new THREE.Color(color) },
    },
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}