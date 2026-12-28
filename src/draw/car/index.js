// Материал машины: собирает шейдер из кусков и заводит uniforms одной машины.
import * as THREE from 'three';
import { FRAG, CRACK } from '../glsl.js';
import { crushUniforms } from '../crushtex.js';
import { VS } from './vertex.js';
import { COMMON } from './common.js';
import { LAMP } from './lamp.js';
import { PAINT } from './paint.js';
import { UNDER } from './under.js';
import { BUS } from './bus.js';
import { GLASS } from './glass.js';
import { SOLID } from './solid.js';

const MAIN = pass => /* glsl */ `
void main(){
  if(uShade>.5){
    outC=vec4(1.);
    return;
  }
  vec3 n=normalize(vN),v=vV;
  float dist=length(v);
  v/=dist;
  if(!gl_FrontFacing)n=-n;
  ${pass}(n,v,dist,!gl_FrontFacing);
}`;
const FS_SOLID = FRAG + COMMON + LAMP + PAINT + UNDER + BUS + SOLID + MAIN('solidPass'),
  FS_GLASS = FRAG + COMMON + CRACK + GLASS + MAIN('glassPass');

/** Смешивание стёкол: альфа кадра (скорость пикселя) остаётся прежней */
export const KEEP_ALPHA = {
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.SrcAlphaFactor,
  blendEquationAlpha: THREE.AddEquation,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
};

const V2 = (x = 0, y = 0) => new THREE.Vector2(x, y),
  V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z),
  V4 = (x = 0, y = 0, z = 0, w = 0) => new THREE.Vector4(x, y, z, w),
  four = f => Array.from({ length: 4 }, () => f());

/** Всё, чем одна машина отличается от другой */
const own = (tDecal, mir) => ({
  // устройство
  uWheelR: 0.33,
  uTrack: 0.77,
  uAx: V4(-1.4, 1.4, 1e3, 1e3),
  uAx5: 1e3,
  uHalfL: 2.3,
  uBig: 0,
  uGlassH: 0.8,
  uPlateY: 0.8,
  uTailX: 0.7,
  uTailY: 0.85,
  uFuel: V3(),
  uEmb: V2(-9, -9),
  uBadge: 0,
  uWipeP: [V3(), V3()],
  // состояние
  uHide: 0,
  uOpen: 0,
  uPan: Array.from({ length: 8 }, () => new THREE.Matrix4()),
  uBuckle: 0,
  uFr: new THREE.Matrix4(),
  uWh: four(V4),
  uWo: four(V2),
  uWipe: V4(0, 0, 1, 0),
  uBroken: V4(),
  uCrk: [V4(), V4(), V4()],
  uPane: 0,
  uSpeed: 0,
  uSpinV: 0,
  uFwdX: 0,
  uFwdZ: -1,
  uHot: 0,
  // свет: габариты, стоп, поворотники; ближний, дальний, противотуманки, кольца
  uLights: V4(1, 0, 0, 0),
  uBeams: V4(1, 0, 0, 1),
  uTone: V3(1, 0.9, 0.75),
  uRev: 0,
  uNearB: new THREE.Vector3(-1, -1, -1),
  uNearP: [V4(), V4()],
  uNearD: [V4(), V4()],
  uNearN: 0,
  // краска
  uColor: new THREE.Color(0.3, 0.3, 0.3),
  uColor2: new THREE.Color(0.3, 0.3, 0.3),
  uDirt: 0.5,
  uSeed: 0.5,
  uPlate: 0,
  uLivery: 0,
  uLiv: 0,
  uHero: 0,
  tDecal,
  tMirL: mir?.l ?? null,
  tMirR: mir?.r ?? null,
  // улица «снизу» для своего капота, см. behold() в common.js
  ...(mir && { tBack: null, tBackD: null, uBackP: new THREE.Matrix4(), uBackN: V3() }),
});

export function makeCarMaterials(shared, tDecal, mir) {
  const u = crushUniforms();
  for (const [k, value] of Object.entries(own(tDecal, mir))) u[k] = { value };
  const base = { glslVersion: THREE.GLSL3, uniforms: { ...shared, ...u }, vertexShader: VS },
    two = { side: THREE.DoubleSide };
  return {
    solid: new THREE.ShaderMaterial({ ...base, ...two, fragmentShader: FS_SOLID, defines: mir ? { BACK: 1 } : {} }),
    glass: new THREE.ShaderMaterial({ ...base, ...KEEP_ALPHA, side: THREE.FrontSide, fragmentShader: FS_GLASS }),
    // моторный отсек, проёмы и изнанка дверей: рисуем, когда их видно
    inside: new THREE.ShaderMaterial({ ...base, ...two, fragmentShader: FS_SOLID, visible: false }),
    u,
  };
}
