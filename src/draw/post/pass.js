// Кирпичи кадра: цель рендера, полноэкранный проход и общие куски GLSL для всех проходов после улицы.
import * as THREE from 'three';

export const QUAD =
  'precision highp float; out vec2 vQ; void main(){vQ=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}';
export const HEAD =
  'precision highp float; precision highp int; precision highp sampler2D; layout(location=0) out vec4 o; in vec2 vQ;\n';

/** Цель рендера в HDR. o.mips — нужны уменьшенные копии */
export const rt = (w, h, o = {}) => {
  const t = new THREE.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    ...o,
  });
  t.texture.generateMipmaps = !!o.mips;
  if (o.mips) t.texture.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
};

/** Проход на весь кадр: свой шейдер и его числа в u */
export class Pass {
  constructor(fs, uniforms = {}) {
    this.u = {};
    for (const k in uniforms) this.u[k] = { value: uniforms[k] };
    this.m = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: this.u,
      vertexShader: QUAD,
      fragmentShader: HEAD + fs,
      depthTest: false,
      depthWrite: false,
    });
  }
}

export const LUMA = 'float luma(vec3 c){ return dot(c,vec3(.2126,.7152,.0722)); }\n';
export const HASH = /* glsl */ `
float hash(vec2 p){
  vec3 q=fract(vec3(p.xyx)*.1031);
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
`;
