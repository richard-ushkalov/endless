// Тени от фар. Каждая своя лампа снимает карту глубины: что она видит первым, то и освещено, остальное в тени. Ламп две,
// стоят они порознь, поэтому за каждым стволом тянутся две тени, и на ходу они бегут по лесу. Чужая машина снимает одну
// карту на обе лампы: так встречный кладёт на дорогу тень того, кто едет перед тобой, а сосед сзади — твою. По этим же
// картам дымка знает, где лучи перекрыты.
import * as THREE from 'three';
import { Q } from './quality.js';

const W = 1024, // своя лампа
  H = 288,
  w = 512, // чужая машина
  h = 144,
  SIDE = 1.5, // тангенсы краёв: вбок, вниз и вверх
  LOW = -0.3,
  TOP = 0.54,
  NEAR = 0.25,
  FAR = 90,
  REACH = 62; // дальше тень от чужих фар уже не разглядеть
/** Сколько чужих машин снимает карту: они лежат рядом под картами своих ламп */
export const CELLS = (2 * W) / w;

/** Освещена ли точка: q — тангенсы вбок и вверх от горизонта лампы, f — метров вперёд */
export const SHADE = /* glsl */ `
uniform highp sampler2DShadow tShade;
float shadeIn(vec2 q,float f,vec4 box){
  vec2 u=vec2(q.x/${(2 * SIDE).toFixed(2)}+.5,(q.y-(${LOW.toFixed(2)}))/${(TOP - LOW).toFixed(2)});
  if(u.y<.007||u.y>.993||abs(u.x-.5)>.497||f>${(FAR - 1).toFixed(1)}||f<.3)return 1.;
  float z=${((FAR + NEAR) / (FAR - NEAR) / 2 + 0.5).toFixed(6)}-${((FAR * NEAR) / (FAR - NEAR)).toFixed(6)}/(f*.996-.05);
  return textureLod(tShade,vec3(box.xy+u*box.zw,z),0.);
}
// своя лампа i
float shadeAt(int i,vec2 q,float f){ return shadeIn(q,f,vec4(float(i)*.5,0.,.5,${(H / (H + h)).toFixed(6)})); }
// чужая машина с картой номер k
float shadeOf(float k,vec2 q,float f){ return shadeIn(q,f,vec4(k*${(1 / CELLS).toFixed(4)},${(H / (H + h)).toFixed(6)},${(1 / CELLS).toFixed(4)},${(h / (H + h)).toFixed(6)})); }
`;

const map = (a, b) => {
  const t = new THREE.WebGLRenderTarget(a, b, { format: THREE.RedFormat, depthBuffer: true, stencilBuffer: false }),
    d = new THREE.DepthTexture(a, b, THREE.UnsignedIntType);
  d.compareFunction = THREE.LessEqualCompare;
  d.minFilter = d.magFilter = THREE.LinearFilter;
  t.depthTexture = d;
  return t;
};

export class Shade {
  constructor(kit) {
    this.kit = kit;
    this.scene = kit.world.casters;
    this.map = map(W * 2, H + h);
    this.cam = new THREE.PerspectiveCamera();
    this.cam.projectionMatrix.makePerspective(
      -SIDE * NEAR,
      SIDE * NEAR,
      TOP * NEAR,
      LOW * NEAR,
      NEAR,
      FAR,
      kit.renderer.coordinateSystem,
    );
    this.cam.projectionMatrixInverse.copy(this.cam.projectionMatrix).invert();
    this.twins = [];
    this.beams = []; // чужие фары: их список собирает view/heads.js
    this.wood = false; // стоят ли у дороги деревья, которым есть что загородить
    kit.shared.tShade.value = this.map.depthTexture;
  }
  /** Машины отбрасывают тень своей же сеткой, стекло света не держит */
  cars() {
    const none = new THREE.MeshBasicMaterial({ visible: false });
    for (const v of this.kit.views) {
      if (this.twins.some(t => t.v === v)) continue;
      const m = new THREE.Mesh(v.mesh.geometry, [v.mats[0], none, none]);
      m.frustumCulled = m.matrixAutoUpdate = m.matrixWorldAutoUpdate = false;
      m.layers.set(1); // слой 0 — деревья и мелочь у дороги: чужим фарам они нужны только в лесу
      this.scene.add(m);
      this.twins.push({ v, m });
    }
  }
  /** Кому из чужих фар нужна карта: есть ли перед лампами машина. Раздаёт номера карт, −1 — не нужна */
  share() {
    let n = 0,
      trees = 0;
    for (const b of this.beams) {
      b.cell = -1;
      if (!Q.shade || n >= Math.min(CELLS, Q.shade)) continue;
      b.trees = this.wood && trees < 2 && b.away < 70;
      if (!b.trees && !this.twins.some(t => this.before(b, t.v))) continue;
      if (b.trees) trees++;
      b.cell = n++;
    }
  }
  /** Стоит ли машина v в свете ламп b */
  before(b, v) {
    if (v === b.v || !v.mesh.visible) return false;
    const M = v.mesh.matrix.elements,
      x = M[12] - b.rx,
      z = M[14] - b.rz,
      f = x * b.dx + z * b.dz,
      r = v.L / 2;
    return f > -r && f < REACH + r && Math.abs(z * b.dx - x * b.dz) < SIDE * Math.max(f, 0) + r + 1;
  }
  /** Снять все карты. own — своя машина: себе она свет не загораживает */
  draw(r, own) {
    if (this.twins.length < this.kit.views.length) this.cars();
    this.share();
    const sh = this.kit.shared,
      heads = sh.uHead.value,
      mine = Q.shade && heads[0].w + heads[1].w > 0.02,
      many = this.beams.some(b => b.cell >= 0);
    // четвертинка — в карте есть деревья: для дымки такая карта слишком рябая
    this.beams.forEach((b, i) => (sh.uBmK.value[i].w = b.cell + (b.cell >= 0 && b.trees ? 0.25 : 0)));
    if (!mine && !many) {
      if (this.on !== false) this.clear(r);
      this.on = false;
      return;
    }
    this.on = true;
    for (const [m, q] of this.kit.world.doubles) q.visible = m.visible;
    const cam = sh.uCam.value.clone(),
      mir = sh.uMirror.value,
      c = this.cam;
    sh.uMirror.value = 1;
    sh.uShade.value = 1;
    const was = sh.tShade.value;
    sh.tShade.value = null; // читать карту, в которую рисуем, нельзя
    this.clear(r);
    c.layers.enable(1);
    c.layers.enable(0);
    for (const { v, m } of this.twins) {
      const M = v.mesh.matrix.elements;
      this.pose(v, m, v.mesh.visible && v !== own && M[14] < 2 && M[14] > -FAR);
    }
    if (mine)
      for (let i = 0; i < 2; i++) if (heads[i].w >= 0.01) this.shot(r, heads[i], sh.uBeam.value.w, W * i, 0, W, H);
    for (const b of this.beams) {
      if (b.cell < 0) continue;
      for (const { v, m } of this.twins) this.pose(v, m, this.before(b, v), v === own);
      b.trees ? c.layers.enable(0) : c.layers.disable(0);
      this.shot(r, b, Math.atan2(b.fx, -b.fz), w * b.cell, H, w, h);
    }
    sh.uCam.value.copy(cam);
    sh.uMirror.value = mir;
    sh.uShade.value = 0;
    sh.tShade.value = was;
  }
  /** Двойник встаёт на место машины. whole — вся она: из салона у своей видны только капот и крылья */
  pose(v, m, on, whole) {
    m.visible = on;
    if (!on) return;
    m.geometry = whole ? this.kit.models[v.type].lod : v.mesh.geometry;
    m.matrix.copy(v.mesh.matrix);
    m.matrixWorld.copy(v.mesh.matrix);
  }
  /** Что видит лампа, которая стоит в p и смотрит курсом yaw */
  shot(r, p, yaw, x, y, a, b) {
    const c = this.cam;
    c.position.set(p.x, p.y, p.z);
    c.quaternion.setFromAxisAngle(UP, -yaw);
    c.updateMatrixWorld();
    this.kit.shared.uCam.value.copy(c.position);
    this.map.viewport.set(x, y, a, b);
    this.map.scissor.set(x, y, a, b);
    this.map.scissorTest = true;
    r.setRenderTarget(this.map);
    r.render(this.scene, c);
  }
  clear(r) {
    this.map.viewport.set(0, 0, W * 2, H + h);
    this.map.scissorTest = false;
    r.setRenderTarget(this.map);
    r.clear(true, true, false);
  }
}
const UP = new THREE.Vector3(0, 1, 0);
