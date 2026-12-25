// Шейдер домов: окна, подъезды и балконы рисуются формулами на гранях коробок.
import { VERT, STAND, FRAG } from '../../draw/glsl.js';

export const bldVS =
  VERT +
  STAND +
  /* glsl */ `
in vec4 iA,iB;
uniform float uBase;
out vec3 vP,vN,vL,vSz;
out vec4 vA,vB;
flat out float vR;
void main(){
  vec3 p=position*iB.xyz+vec3(iA.x,iA.y,-(iA.z-uBase));
  vL=(position+vec3(.5,0.,.5))*iB.xyz;
  vSz=iB.xyz;
  vP=p;
  vN=normal;
  vR=iB.w;
  vA=rd(-p.z,3);
  vA.w=0.;
  vB=rd(-p.z,4);
  gl_Position=stand(p);
}`;
export const bldFS =
  FRAG +
  /* glsl */ `
in vec3 vP,vN,vL,vSz;
in vec4 vA,vB;
flat in float vR;
void main(){
  vec3 n=normalize(vN),v=vV;
  float dist=length(v);
  v/=dist;
  vec3 wall=mix(vec3(.10,.095,.085),vec3(.16,.15,.14),hash1(vR*91.));
  vec3 E=ambient(n,vA,vB)*.8+lampCol(vB.x)*vA.z*.22*exp(-vP.y*.07)*(.5+.5*abs(n.x));
  vec3 c=wall*E/PI;
  if(n.y<.5){
    float u=abs(n.x)>.5?vL.z:vL.x;
    vec2 g=vec2(u/2.9,vP.y/2.85),id=floor(g),f=fract(g);
    float aa=max(fwidth(g.x),fwidth(g.y));
    vec2 w=smoothstep(vec2(.18,.26)-aa*.5,vec2(.18,.26)+aa*.5,f)*smoothstep(vec2(.82,.86)+aa*.5,vec2(.82,.86)-aa*.5,
      f);
    float in_=w.x*w.y;
    vec2 hid=id+floor(vR*977.)+(abs(n.x)>.5?113.:0.);
    float h=hash2(hid),t=hash2(hid+7.);
    float stair=step(.93,hash1(id.x+floor(vR*313.)+(abs(n.x)>.5?71.:0.)));
    float lit=max(step(h,.17+.10*sin(vR*60.)),stair*step(h,.93));
    vec3 wc=t<.62?vec3(1.,.70,.36):t<.90?vec3(1.,.90,.74):t<.955?vec3(.82,.30,1.)*1.2:vec3(.45,.65,1.);
    float cur=.45+.55*smoothstep(.1,.9,fract(f.x*1.5+t*3.));
    float br=hash2(hid+3.);
    br=.05+.95*br*br*br;
    float bl=step(.55,hash2(hid+9.));
    float shade=mix(1.,smoothstep(.15+.6*hash2(hid+11.),.25+.6*hash2(hid+11.),f.y)*.35+.65,bl);
    vec3 room=wc*br*cur*shade*(.62+.38*smoothstep(1.,.2,f.y));
    room=mix(room,vec3(1.,.93,.78)*.34,stair);
    float fr=smoothstep(.02,.0,abs(f.x-.5)-.004)+smoothstep(.02,.0,abs(f.y-.62)-.004)*step(f.x,.5);
    room*=1.-.7*sat(fr)*step(aa,.25);
    vec3 win=mix(vec3(.0016),room*.50,lit);
    float far=sat(aa*1.3-.35);
    win=mix(win,vec3(.30,.21,.12)*.15,far);
    in_=mix(in_,.42,far);
    c=mix(c,win*1.15,in_*step(1.,vP.y));
    float near=smoothstep(.30,.08,aa);
    float seam=(smoothstep(.030,.0,min(f.x,1.-f.x))+smoothstep(.030,.0,min(f.y,1.-f.y)))*near;
    c*=1.-.45*seam*(1.-in_);
    float bal=step(.72,hash1(id.x*1.7+floor(vR*517.)+(abs(n.x)>.5?31.:0.)))*step(2.85,vP.y);
    float pr=bal*smoothstep(.02,.05,f.y)*smoothstep(.40,.37,f.y)*step(.06,f.x)*step(f.x,.94);
    c=mix(c,wall*(.75+.5*hash2(hid+5.))*E/PI*(.8+.2*cos(u*50.)*near),pr*(1.-far));
    c*=1.-.55*bal*(1.-far)*smoothstep(.10,.0,abs(f.y-.0))*(1.-in_);
    // подъезд: козырёк, тёмная дверь и фонарь над ней
    float eu=(fract(u/23.+vR)-.5)*23.,ey=vP.y;
    if(ey<6.){
      float dl=length(vec2(eu,(ey-2.75)*1.15));
      c+=wall*vec3(1.,.74,.42)*(.85*exp(-dl*1.05)*step(ey,2.86)+.10*exp(-dl*1.6));
      float ax=max(fwidth(eu),fwidth(ey));
      float door=smoothstep(.78+ax,.78-ax,abs(eu))*smoothstep(2.15+ax,2.15-ax,ey);
      c=mix(c,vec3(.010,.008,.006)+vec3(.05,.036,.02)*step(abs(abs(eu)-.36),.24)*step(1.1,ey)*step(ey,1.9),door);
      float cano=smoothstep(1.35+ax,1.35-ax,abs(eu))*smoothstep(.10+ax,.10-ax,abs(ey-2.98));
      c=mix(c,wall*.35*E/PI,cano);
      c+=vec3(1.,.78,.46)*2.2*smoothstep(.17+ax,.17-ax,abs(eu))*smoothstep(.055+ax,.055-ax,abs(ey-2.78))*min(1.,
        .06/ax);
    }
  }
  outC=vec4(safe(fog(c,vP,dist,vA,vB)),.5);
}`;
