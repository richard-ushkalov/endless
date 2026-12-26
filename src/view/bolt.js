// Разряд молнии: ломаный ствол и ветви лентами на расстоянии в километр. Горы и дома закрывают его как настоящий.
// Первый удар зажигает всё дерево, следующий идёт по готовому каналу: ветвей в нём уже не видно.
import * as THREE from 'three';
import { VERT } from '../draw/glsl.js';
import { KEEP_ALPHA } from '../draw/car/index.js';

const MAX = 220, // отрезков
  FAR = 950, // м от камеры
  TOP = 460, // м до тучи
  R = Math.random;

const VS =
    VERT +
    /* glsl */ `
in vec4 iA,iB; // начало и конец отрезка; w — толщина и ветвь ли это
uniform vec2 uDir,uPx; // куда ударило; пикселей в радиане и высота кадра
uniform vec2 uHit; // яркость ствола и ветвей
out vec2 vK;
void main(){
  vec3 r=vec3(-uDir.y,0.,uDir.x),b=vec3(uCam.x,0.,uCam.z)+vec3(uDir.x,0.,uDir.y)*${FAR}.;
  vec3 p=mix(iA.xyz,iB.xyz,position.y+.5),d=iB.xyz-iA.xyz;
  vec2 n=normalize(vec2(-d.y,d.x)+vec2(1e-5));
  float px=${FAR}./uPx.x,w=max(iA.w,px*1.3); // тоньше пикселя рисовать нельзя: разряд рассыпался бы на точки
  p.xy+=n*position.x*w*2.+normalize(d.xy+vec2(1e-5))*position.y*w*.5;
  vK=vec2(position.x*2.,mix(uHit.x,uHit.y,iB.w)*min(1.,iA.w/w));
  vec3 q=b+r*p.x+vec3(0.,p.y*uMirror,0.);
  gl_Position=screen(q);
  gl_Position.y*=uMirror;
}`,
  FS = /* glsl */ `
precision highp float;
layout(location=0) out vec4 o;
in vec2 vK;
void main(){
  float k=1.-vK.x*vK.x;
  o=vec4(vec3(.70,.79,1.)*vK.y*k*k,1.);
}`;

export class Bolt {
  constructor(kit) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3),
    );
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
    this.b = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
    g.setAttribute('iA', this.a);
    g.setAttribute('iB', this.b);
    g.instanceCount = 0;
    this.u = {
      uDir: { value: new THREE.Vector2(0, -1) },
      uPx: { value: new THREE.Vector2(600, 0) },
      uHit: { value: new THREE.Vector2() },
    };
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: { ...kit.shared, ...this.u },
        vertexShader: VS,
        fragmentShader: FS,
        side: THREE.DoubleSide,
        ...KEEP_ALPHA,
      }),
    );
    this.mesh.frustumCulled = this.mesh.visible = false;
    this.mesh.renderOrder = 30;
    kit.scene.add(this.mesh);
  }
  /** Новый разряд: точки ломаной делим пополам и сдвигаем вбок, сдвиг с каждым разом меньше */
  strike() {
    this.n = 0;
    const jag = (p, q, k, deep) => {
      let pts = [p, q];
      for (let l = 0; l < deep; l++) {
        const out = [pts[0]];
        for (let i = 1; i < pts.length; i++) {
          const [x0, y0] = pts[i - 1],
            [x1, y1] = pts[i],
            len = Math.hypot(x1 - x0, y1 - y0),
            s = (R() + R() - 1) * len * k;
          out.push([(x0 + x1) / 2 + (s * (y1 - y0)) / len, (y0 + y1) / 2 - (s * (x1 - x0)) / len], pts[i]);
        }
        pts = out;
      }
      return pts;
    };
    const draw = (pts, w, side) =>
      pts.forEach((q, i) => {
        if (!i || this.n >= MAX) return;
        const p = pts[i - 1],
          k = 1 - (side ? 0.75 : 0.25) * (i / pts.length);
        this.a.array.set([p[0], p[1], 0, w * k], this.n * 4);
        this.b.array.set([q[0], q[1], 0, side], this.n * 4);
        this.n++;
      });
    const lean = (R() - 0.5) * 320,
      main = jag([lean, TOP], [0, -30], 0.36, 6);
    draw(main, 1.9, 0);
    const twig = (from, w, len, dir, depth) => {
      const a = dir * (0.35 + 0.6 * R()),
        to = [from[0] + Math.sin(a) * len, from[1] - Math.cos(a) * len],
        pts = jag(from, to, 0.4, 4);
      draw(pts, w, 1);
      if (depth && R() < 0.75) twig(pts[4 + ((R() * 8) | 0)], w * 0.6, len * 0.55, R() < 0.5 ? 1 : -1, depth - 1);
    };
    for (let i = 0, n = 3 + ((R() * 4) | 0); i < n; i++) {
      const at = main[(8 + R() * 40) | 0];
      twig(at, 0.9, Math.min(at[1] * 0.7, 70 + 130 * R()), i % 2 ? 1 : -1, 1);
    }
    this.mesh.geometry.instanceCount = this.n;
    this.a.needsUpdate = this.b.needsUpdate = true;
  }
  /** a — азимут в пространстве кадра, trunk и arms — яркость ствола и ветвей, focal — пикселей в радиане */
  draw(a, trunk, arms, focal) {
    this.mesh.visible = trunk > 0.02;
    if (!this.mesh.visible) return;
    this.u.uDir.value.set(Math.sin(a), -Math.cos(a));
    this.u.uHit.value.set(trunk, arms);
    this.u.uPx.value.x = focal;
  }
}
