// Шейдер неба: облака над городом и дымка у горизонта.
import { FRAG } from '../../draw/glsl.js';
import { SKYLINE } from '../../draw/skyline.js';

export const skyFS =
  FRAG +
  /* glsl */ `
in vec2 vQ;
uniform mat4 uInvP,uCamW;
uniform vec4 uBolt; // молния: азимут, рисунок, яркость
` +
  SKYLINE +
  /* glsl */ `
void main(){
  vec4 h=uInvP*vec4(vQ.x,vQ.y*uMirror,1.,1.);
  vec3 d=normalize(mat3(uCamW)*(h.xyz/h.w));
  d.y*=uMirror;
  vec4 B=rd(-d.z*300.,4);
  vec3 c=sky(d,B.z),f=rd(-d.z*420.,5).rgb;
  c=mix(c,f,exp(-max(d.y,0.)*mix(9.,2.2,sat(B.y*90.)))*.85);
  vec4 land=rd(0.,9);
  float az0=atan(d.x,-d.z)+uRd.w;
  if(land.z>.01){
    vec4 k=skyline(az0,d.y);
    c=mix(c,mix(k.rgb,c,.30),k.a*land.z);
  }
  if(uBolt.z>.001){
    // молния: ломаный ствол, пара ветвей и зарево в туче
    float dx=mod(atan(d.x,-d.z)-uBolt.x+PI,2.*PI)-PI,y=d.y,sd=uBolt.y;
    float p0=(texture(tNoise,vec2(y*.55+sd,.51)).r-.5)*.26+(texture(tNoise,vec2(y*1.3+sd,.23)).g-.5)*.07+(texture(tNoise,vec2(y*5.+sd,.37)).a-.5)*.012,w=abs(dx-p0);
    float p1=p0+(.34-y)*.55*(texture(tNoise,vec2(sd,.7)).g-.1),w1=abs(dx-p1-(texture(tNoise,vec2(y*1.7+sd*2.,.9)).g-.5)*.06);
    float cloud=smoothstep(.62,.30,y),lo=smoothstep(-.02,.0,y);
    float st=(exp(-w*620.)+.10*exp(-w*46.))+step(y,.34)*(exp(-w1*760.)*.55+.04*exp(-w1*60.));
    c+=vec3(.72,.80,1.)*uBolt.z*(st*cloud*lo*7.+.10*exp(-w*2.6-abs(y-.4)*2.));
  }
  float hills=land.w,e=-d.y;
  if(hills>.01&&e>.004&&e<.33){
    // с перевала виден город внизу: огни плотнее у горизонта, сбиты в кварталы, между ними темнота
    float az=atan(d.x,-d.z)+uRd.w,far=260./e;
    vec2 p=vec2(sin(az),cos(az))*far;
    float town=smoothstep(.42,.70,texture(tNoise,p/9000.+.37).g*.7+texture(tNoise,p/2300.).r*.35);
    vec2 a=vec2(az*230.,e*300.),i=floor(a),f=fract(a)-.5;
    float h1=hash2(i+17.),h2=hash2(i*1.7+3.1),h3=hash2(i*.63+71.);
    vec2 o=vec2(h2,h3)*.6-.3;
    float street=smoothstep(.62,.9,texture(tNoise,vec2(p.x*.6+p.y*.8,p.x*.8-p.y*.6)/vec2(3000.,260.)).b);
    float on=step(1.-(.10+.62*town+.2*street*town),h1),k=exp(-dot(f-o,f-o)*22.);
    vec3 lc=h2<.55?vec3(1.,.55,.22):h2<.86?vec3(1.,.86,.66):h2<.95?vec3(.55,.78,1.):h3<.5?vec3(1.,.10,.05):vec3(.15,1.,.45);
    float w=hills*smoothstep(.004,.02,e)*smoothstep(.33,.16,e)*exp(-far/9000.);
    c+=lc*(k*on*(.5+1.5*h3)*(.85+.15*sin(uTime*(3.+4.*h1)+h2*40.)))*.17*w;
    c+=vec3(1.,.60,.30)*(.0075*town+.0022)*w;
  }
  c+=vec3(1.,.62,.36)*.0052*hills*exp(-abs(d.y-.012)*17.); // зарево города за хребтом
  outC=vec4(safe(c+uFlash*vec3(.5,.6,.8)*.4),.5);
}`;
