// Город на горизонте: силуэты домов с окнами и красными огнями на крышах и их отражение в воде. Рисуется в небе.
export const SKYLINE = /* glsl */ `
// номер дома, его высота в радианах и ширина в долях клетки; a — азимут в клетках
vec3 tower(float i,float l){
  float h=hash2(vec2(i,3.1+l*7.)),d=texture(tNoise,vec2(i*.0047+l*.31,.27+l*.2)).g;
  return vec3(h,(.006+.085*h*h*smoothstep(.36,.72,d))*(1.-.3*l),.45+.5*hash2(vec2(i,11.7)));
}
const vec2 GRID=vec2(118.,71.); // домов на радиан: дальний ряд и ближний
vec4 skyline(float az,float e){
  vec4 o=vec4(0.);
  az=mod(az,6.2831853);
  for(int l=0;l<2;l++){
    float K=l==0?GRID.x:GRID.y,a=az*K,i=floor(a),f=fract(a),L=float(l);
    vec3 T=tower(i,L);
    float in_=step(abs(f-.5),T.z*.5)*step(e,T.y)*step(0.,e);
    if(in_>.5){
      vec2 q=vec2((f-.5)/T.z*5.,e*(l==0?560.:430.)),c=floor(q),g=abs(fract(q)-.5);
      float r=hash2(c+vec2(i*3.7,i+L*50.)),on=step(.60+.25*T.x,r)*step(g.x,.30)*step(g.y,.26);
      vec3 w=r>.93?vec3(.55,.78,1.):r>.8?vec3(1.,.88,.68):vec3(1.,.62,.28);
      o=vec4(vec3(.0042,.0040,.0046)*(1.+L*.4)+w*on*(.10+.26*fract(r*37.)),1.);
      if(T.x>.80&&T.y-e<.0028&&abs(f-.5)<.09)o.rgb=vec3(1.,.05,.03)*1.6*step(.45,fract(uTime*.45+T.x*9.));
    }
  }
  return o;
}
// светлые столбы на воде под домами
vec3 skygleam(float az){
  vec3 c=vec3(0.);
  az=mod(az,6.2831853);
  for(int l=0;l<2;l++){
    float K=(l==0?GRID.x:GRID.y),a=az*K,i=floor(a);
    vec3 T=tower(i,float(l));
    float k=step(abs(fract(a)-.5),T.z*.5)*T.y;
    c+=mix(vec3(1.,.62,.30),vec3(.62,.80,1.),step(.72,hash2(vec2(i,5.3))))*k;
    if(T.x>.80)c+=vec3(1.,.05,.03)*step(abs(fract(a)-.5),.12)*.06*step(.45,fract(uTime*.45+T.x*9.));
  }
  return c;
}
`;
