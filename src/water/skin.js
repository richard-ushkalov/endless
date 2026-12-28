// Капли на кузове глазами камеры. Каждая — выпуклая линза на настоящем месте. Свет у капли один на всю: три самые заметные
// лампы вокруг выбирает вершинный шейдер, а точка капли решает только, отразится лампа в ней или нет.
import * as THREE from 'three';
import { LIGHT, VERT } from '../draw/glsl.js';
import { KEEP_ALPHA } from '../draw/car/index.js';
import { FIELDS } from './beads.js';

const VS =
  VERT +
  LIGHT +
  /* glsl */ `
in vec4 iP; // место на кузове и радиус
in vec4 iN; // нормаль и вытянутость
in vec3 iD; // куда ползёт: угол в осях своей карты; номер карты, +8 — капля на стекле; длина следа, м
uniform mat4 uBody,uFr;
uniform float uSeat; // 1 — смотрим из салона: капли на стёклах рисует само стекло
uniform vec3 uNearB;
uniform vec4 uNearP[2],uNearD[2];
uniform int uNearN;
out vec3 vQ; // место в капле; сколько следа за спиной, 0…1
out float vFade;
flat out vec3 vEye,vUp,vRim,vC0,vC1,vC2; // взгляд в осях капли; что над ней и вокруг неё; цвет ламп
flat out vec4 vL0,vL1,vL2; // откуда светит лампа, в осях капли, и насколько резок её блик
void offer(vec3 d,vec3 E){
  float w=max(E.r,max(E.g,E.b));
  if(w>vL0.w){
    vL2=vL1;
    vC2=vC1;
    vL1=vL0;
    vC1=vC0;
    vL0=vec4(d,w);
    vC0=E;
  } else if(w>vL1.w){
    vL2=vL1;
    vC2=vC1;
    vL1=vec4(d,w);
    vC1=E;
  } else if(w>vL2.w){
    vL2=vec4(d,w);
    vC2=E;
  }
}
void main(){
  vQ=vec3(position.xy,0.);
  vEye=vUp=vRim=vC0=vC1=vC2=vec3(0.);
  vL0=vL1=vL2=vec4(0.);
  gl_Position=vec4(2.,2.,2.,0.);
  vFade=0.;
  int c=int(iD.y+.5);
  if(iP.w<=0.||(uSeat>.5&&c>=8))return;
  c&=7;
  vec4 w0=uBody*vec4(iP.xyz,1.);
  vec3 at=uFr[3].xyz+uFr[0].xyz*w0.x+uFr[1].xyz*w0.y+uFr[2].xyz*w0.z,eye=uCam-at;
  float far=length(eye),px=iP.w*uRes.y*projectionMatrix[1][1]*.5/far,big=max(1.,.75/px);
  vFade=min(1.,px/.75);
  vFade*=vFade; // капля мельче точки экрана рисуется точкой, но бледнее
  vec3 n=normalize(iN.xyz);
  if(far>14.||vFade<.03||dot(mat3(uFr)*(mat3(uBody)*n),eye)<-.2*far)return; // далеко или на другой стороне кузова
  vec3 a=vec3(cos(iD.x),sin(iD.x),0.),
    t=c==0?vec3(a.x,0.,a.y):c<3?vec3(0.,a.y,a.x):a;
  t=normalize(t-n*dot(n,t)+vec3(1e-4));
  vec3 b=cross(n,t);
  vec4 e=screen(at);
  if(any(greaterThan(abs(e.xy),vec2(e.w*1.02+iP.w*big*4.)))||e.w<.05)return; // за краем кадра
  // след тянется назад от середины капли: дальний край прямоугольника уезжает на его длину
  float back=position.x<0.?iD.z:0.;
  vQ.x-=back/(iP.w*big*iN.w);
  vQ.z=back>0.?1.:0.;
  vec4 q=uBody*vec4(iP.xyz+n*iP.w*.2+(t*vQ.x*iN.w+b*position.y/sqrt(iN.w))*iP.w*big,1.);
  gl_Position=screen(uFr[3].xyz+uFr[0].xyz*q.x+uFr[1].xyz*q.y+uFr[2].xyz*q.z);
  // свет нужен только вершине, которая отвечает за весь треугольник: где бы видеокарта её ни искала, в начале тройки
  // или в конце, это нулевая и вторая
  if((gl_VertexID&1)==1)return;
  // оси капли — в осях дороги
  mat3 m=mat3(uBody),L=mat3(m*t,m*b,m*n);
  vec3 p=w0.xyz,v=normalize(eye*mat3(uFr));
  vEye=v*L;
  vec4 A=rd(-p.z,3),B=rd(-p.z,4);
  vUp=env(p,normalize(L[2]+v*.2),.5,A,B);
  vRim=env(p,normalize(L[2]*.25-v+2.*L[2]*max(dot(v,L[2]),0.)),.5,A,B);
  float s=uS-p.z;
  if(A.z>.01)for(int f=0;f<2;f++){
    float off=f==0?0.:.5,k=floor(s/LP-off+.5);
    for(int j=-1;j<=1;j++){
      float lz=uS-(k+float(j)+off)*LP;
      vec2 x=lampX(f,lz);
      vec3 l=vec3(x.x,10.4,lz)-p;
      float r2=dot(l,l),dn;
      l*=inversesqrt(r2);
      dn=max(l.y,0.);
      offer(l*L,lampCol(B.x)*(A.z*330.*lampOn((k+float(j))*2.+float(f))*x.y*cutoff(x.x-p.x)*dn*(.45+1.1*(1.-dn))/r2*brg(p,lz)));
    }
  }
  if(A.w>.01){ // в туннеле — две нити ламп на потолке
    const float mid=.8,h=4.4;
    for(int j=-1;j<=1;j+=2){
      vec3 l=vec3(mid+float(j)*h,5.7,p.z)-p;
      float r2=dot(l,l);
      offer(l*inversesqrt(r2)*L,vec3(1.,.72,.40)*(A.w*9./r2));
    }
  }
  for(int j=0;j<3;j++){
    int i=int(uNearB[j]);
    if(i<0)break;
    vec3 d;
    float I=beamI(i,at,.14,d);
    if(I>1e-5)offer(normalize(-d*mat3(uFr))*L,uBmC[i]*(I*LAMP));
  }
  for(int i=0;i<2;i++){
    if(i>=uNearN)break;
    vec3 l=uNearP[i].xyz-p;
    float r2=dot(l,l);
    l*=inversesqrt(r2);
    offer(l*L,vec3(1.,.03,.012)*(uNearP[i].w*smoothstep(-.1,.6,-dot(l.xz,uNearD[i].xy))/(r2+3.)));
  }
  for(int i=0;i<uSpotN;i++){
    vec3 l=(uSpot[i].xyz-at)*mat3(uFr);
    float r2=dot(l,l);
    l*=inversesqrt(r2);
    offer(l*L,uSpotC[i].rgb/(r2+uSpot[i].w)*(uSpotC[i].w>1.5?smoothstep(.950,.985,l.y):mix(1.,smoothstep(0.,.8,l.y),uSpotC[i].w)));
  }
  if(uShot.w>.001)offer(normalize(uShot.xyz-p)*L,shotA(p));
  // чем крупнее капля на экране, тем мельче в ней отражение лампы
  float K=clamp(px*px*1.3,1.5,260.);
  vL0.w=vL1.w=vL2.w=K;
}`;
const FS = /* glsl */ `precision highp float;
layout(location=0) out vec4 outC;
uniform vec3 uColor;
in vec3 vQ;
in float vFade;
flat in vec3 vEye,vUp,vRim,vC0,vC1,vC2;
flat in vec4 vL0,vL1,vL2;
/* Лампа в капле видна дважды: точкой в её зеркальной поверхности и пятном на другой стороне — туда капля, как линза,
   собрала свет и зажгла лак под собой */
vec3 lamp(vec4 L,vec3 C,vec3 r,vec3 in_,float F){
  float s=exp(-max(1.-dot(r,L.xyz),0.)*L.w)*L.w*.16;
  return C*(s*F*2.2+(uColor*.6+.045)*pow(max(dot(in_,L.xyz),0.),5.));
}
void main(){
  vec2 q=vQ.xy;
  float k=dot(q,q),thin=1.;
  if(k>1.){
    // за каплей — лента воды: к концу она худеет, рвётся на бусины и сохнет
    if(q.x>0.)discard;
    float y=q.y/mix(.62,.30,vQ.z),bead=.5+.5*sin(q.x*2.3);
    thin=(1.-vQ.z)*mix(1.,smoothstep(.15,.7,bead),smoothstep(.15,.6,vQ.z));
    q=vec2(0.,y);
    k=y*y;
    if(k>1.||thin<.02)discard;
  }
  // край капли стоит к лаку под шестьдесят градусов, верх плоский
  vec3 n=normalize(vec3(q*(.35+.55*k),1.08-.72*k)),r=reflect(-vEye,n),in_=normalize(vec3(q*-1.1,.75));
  float F=.02+.98*pow(1.-clamp(dot(n,vEye),0.,1.),5.);
  vec3 c=mix(vRim,vUp,clamp(r.z,0.,1.))*F;
  c+=lamp(vL0,vC0,r,in_,F)+lamp(vL1,vC1,r,in_,F)+lamp(vL2,vC2,r,in_,F);
  float a=smoothstep(1.,.72,k)*vFade*thin;
  outC=vec4(clamp(c*a,0.,80.),1.-a*.62);
}`;

export class Skin {
  constructor(scene, shared, beads) {
    this.beads = beads;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 2, 3, 0]);
    this.buf = new THREE.InstancedInterleavedBuffer(beads.buf, FIELDS).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iP', new THREE.InterleavedBufferAttribute(this.buf, 4, 0));
    g.setAttribute('iN', new THREE.InterleavedBufferAttribute(this.buf, 4, 4));
    g.setAttribute('iD', new THREE.InterleavedBufferAttribute(this.buf, 3, 8));
    Object.assign(this, { g, scene, shared });
    this.u = { uBody: { value: new THREE.Matrix4() }, uSeat: { value: 0 } };
  }
  /** Материал ждёт свою машину: чужие фары рядом и цвет лака берутся у неё */
  wear(hero) {
    const { uNearB, uNearP, uNearD, uNearN, uFr, uColor } = hero.u;
    this.hero = hero;
    this.mesh = new THREE.Mesh(
      this.g,
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: { ...this.shared, ...this.u, uNearB, uNearP, uNearD, uNearN, uFr, uColor },
        vertexShader: VS,
        fragmentShader: FS,
        ...KEEP_ALPHA,
        side: THREE.DoubleSide,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 60;
    this.mesh.layers.set(1);
    this.scene.add(this.mesh);
  }
  /** inside — камера в салоне */
  draw(on, inside) {
    this.mesh.visible = on;
    if (!on) return;
    this.u.uBody.value.copy(this.hero.mesh.matrix);
    this.u.uSeat.value = inside ? 1 : 0;
    const n = this.beads.end;
    this.buf.clearUpdateRanges();
    this.buf.addUpdateRange(0, n * FIELDS);
    this.buf.needsUpdate = true;
    this.g.instanceCount = n;
  }
}
