// Тени от своих фар. Каждая лампа снимает карту глубины: что она видит первым, то и освещено, остальное в тени. Ламп две,
// стоят они порознь, поэтому за каждым стволом тянутся две тени, и на ходу они бегут по лесу. По этой же карте дымка
// знает, где лучи перекрыты.
import * as THREE from 'three';
import { Q } from './quality.js';

const W = 1024,
  H = 288,
  SIDE = 1.5, // тангенсы краёв: вбок, вниз и вверх
  LOW = -0.3,
  TOP = 0.54,
  NEAR = 0.25,
  FAR = 90;

/** Освещена ли точка лампой i: q — тангенсы вбок и вверх от горизонта лампы, f — метров вперёд */
export const SHADE = /* glsl */ `
uniform highp sampler2DShadow tShade;
float shadeAt(int i,vec2 q,float f){
  vec2 u=vec2(q.x/${(2 * SIDE).toFixed(2)}+.5,(q.y-(${LOW.toFixed(2)}))/${(TOP - LOW).toFixed(2)});
  if(u.y<.004||u.y>.996||abs(u.x-.5)>.498||f>${(FAR - 1).toFixed(1)})return 1.;
  float z=${((FAR + NEAR) / (FAR - NEAR) / 2 + 0.5).toFixed(6)}-${((FAR * NEAR) / (FAR - NEAR)).toFixed(6)}/(f*.996-.05);
  return textureLod(tShade,vec3((u.x+float(i))*.5,u.y,z),0.);
}
`;

const map = (w, h) => {
  const t = new THREE.WebGLRenderTarget(w, h, { format: THREE.RedFormat, depthBuffer: true, stencilBuffer: false }),
    d = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
  d.compareFunction = THREE.LessEqualCompare;
  d.minFilter = d.magFilter = THREE.LinearFilter;
  t.depthTexture = d;
  return t;
};

export class Shade {
  constructor(kit) {
    this.kit = kit;
    this.scene = kit.world.casters;
    this.map = map(W * 2, H);
    this.cam = [0, 1].map(() => {
      const c = new THREE.PerspectiveCamera();
      c.projectionMatrix.makePerspective(
        -SIDE * NEAR,
        SIDE * NEAR,
        TOP * NEAR,
        LOW * NEAR,
        NEAR,
        FAR,
        kit.renderer.coordinateSystem,
      );
      c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
      return c;
    });
    this.twins = [];
    kit.shared.tShade.value = this.map.depthTexture;
  }
  /** Машины отбрасывают тень своей же сеткой, стекло света не держит */
  cars() {
    const none = new THREE.MeshBasicMaterial({ visible: false });
    for (const v of this.kit.views) {
      if (this.twins.some(t => t.v === v)) continue;
      const m = new THREE.Mesh(v.mesh.geometry, [v.mats[0], none, none]);
      m.frustumCulled = m.matrixAutoUpdate = m.matrixWorldAutoUpdate = false;
      this.scene.add(m);
      this.twins.push({ v, m });
    }
  }
  /** Снять обе карты. own — своя машина: она сама себе свет не загораживает */
  draw(r, own) {
    const sh = this.kit.shared,
      heads = sh.uHead.value,
      on = Q.shade && heads[0].w + heads[1].w > 0.02;
    if (!on) {
      if (this.on !== false) this.clear(r);
      this.on = false;
      return;
    }
    this.on = true;
    if (this.twins.length < this.kit.views.length) this.cars();
    for (const { v, m } of this.twins) {
      const M = v.mesh.matrix.elements;
      m.visible = v.mesh.visible && v !== own && M[14] < 2 && M[14] > -FAR;
      m.geometry = v.mesh.geometry;
      m.matrix.copy(v.mesh.matrix);
      m.matrixWorld.copy(v.mesh.matrix);
    }
    for (const [m, q] of this.kit.world.doubles) q.visible = m.visible;
    const cam = sh.uCam.value.clone(),
      mir = sh.uMirror.value;
    sh.uMirror.value = 1;
    sh.uShade.value = 1;
    const was = sh.tShade.value;
    sh.tShade.value = null; // читать карту, в которую рисуем, нельзя
    r.setRenderTarget(this.map);
    this.map.viewport.set(0, 0, W * 2, H);
    this.map.scissorTest = false;
    r.setRenderTarget(this.map);
    r.clear(true, true, false);
    for (let i = 0; i < 2; i++) {
      if (heads[i].w < 0.01) continue;
      const c = this.cam[i];
      c.position.copy(heads[i]);
      c.quaternion.setFromAxisAngle(UP, -sh.uBeam.value.w);
      c.updateMatrixWorld();
      sh.uCam.value.copy(c.position);
      this.map.viewport.set(W * i, 0, W, H);
      this.map.scissor.set(W * i, 0, W, H);
      this.map.scissorTest = true;
      r.setRenderTarget(this.map);
      r.render(this.scene, c);
    }
    sh.uCam.value.copy(cam);
    sh.uMirror.value = mir;
    sh.uShade.value = 0;
    sh.tShade.value = was;
  }
  clear(r) {
    this.map.viewport.set(0, 0, W * 2, H);
    this.map.scissorTest = false;
    r.setRenderTarget(this.map);
    r.clear(true, true, false);
  }
}
const UP = new THREE.Vector3(0, 1, 0);
