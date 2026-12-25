// Освещённый салон автобуса за окнами: параллакс по плоской стенке, без единого лишнего треугольника.
export const BUS = /* glsl */ `
vec3 busInside(vec3 p,vec3 d){ // параллакс салона: пересекаем луч с коробкой и рядами кресел
  vec3 lo=vec3(-1.20,.55,-5.75),hi=vec3(1.20,2.78,5.75),t=max((lo-p)/d,(hi-p)/d);
  float m=min(t.x,min(t.y,t.z));
  vec3 h=p+d*m;
  vec3 c;
  vec3 warm=mix(vec3(1.,.86,.62),vec3(.80,.93,1.),step(.5,uSeed));
  if(m==t.y&&d.y>0.)c=warm*(.30
    +3.0*(smoothstep(.10,.05,abs(abs(h.x)-.62))*smoothstep(.02,.06,abs(fract(h.z*.55)-.5))));
  else if(m==t.y)c=warm*.05;
  else if(m==t.x){
    float w=fract((h.z+uSeed)/1.5);
    c=warm*mix(.36,.030,smoothstep(1.32,1.40,h.y)*smoothstep(2.62,2.55,h.y)*smoothstep(.03,.06,w)*smoothstep(.97,.94,
      w));
  } else c=warm*.22;
  for(int k=0;k<2;k++){
    float sx=k==0?-sign(d.x)*.55*-1.:sign(d.x)*.05;
    float tt=((k==0?(-p.x*0.+sign(d.x)*-.55):sign(d.x)*.60)-p.x)/d.x;
    if(tt>0.&&tt<m){
      vec3 q=p+d*tt;
      float row=floor(q.z/.82),z=(fract(q.z/.82)-.5)*.82;
      float r=hash1(row+uSeed*31.+float(k)*7.);
      float seat=step(q.y,1.62-.5*sq(z/.3)*step(.18,abs(z)))*step(abs(z),.24);
      float hy=q.y-1.84+.05*(r-.7),hz=z+.05*sin(r*77.);
      float hr=length(vec2(hz,hy*.80)),head=smoothstep(.118,.092,hr)*step(.45,r);
      float sh=1.70-.55*sq(abs(z)/.25),
        body=smoothstep(.255,.225,abs(z))*smoothstep(.016,-.016,q.y-sh-.05*(r-.7))*step(.45,r);
      float r2=hash1(r*91.7),r3=hash1(r*53.1);
      vec3 cloth=mix(mix(vec3(.030,.034,.045),vec3(.060,.050,.042),r2),r3>.8?vec3(.16,.030,.026):vec3(.045,.060,.085),
        step(.55,r3));
      vec3 skin=vec3(.21,.13,.095)*(.55+.6*r2),hair=mix(vec3(.018,.014,.012),vec3(.10,.070,.040),r3*r3);
      vec3 hc=mix(skin,hair,smoothstep(-.020,.012,hy+hz*sign(d.z)*.7+.03*(r2-.5)));
      float lit=.42+.75*smoothstep(1.1,1.95,q.y);
      if(seat>0.)c=vec3(.020,.028,.050)*lit*warm*1.4;
      c=mix(c,cloth*lit*warm*1.6*(.7+.6*smoothstep(-.2,.2,z*sign(d.z)+.1)),body);
      c=mix(c,hc*lit*warm*1.5*(.75+.5*smoothstep(-.1,.1,hy))*(.75+.5*smoothstep(-.09,.09,hz*sign(d.z))),head);
      if(r3>.72&&r>.45){
        float ph=length(vec2(z*1.6-.12,(q.y-1.52)*1.));
        c+=vec3(.35,.55,.9)*.55*smoothstep(.05,.03,ph)+vec3(.10,.16,.26)*head*.6*smoothstep(.02,-.08,hy);
      }
    }
  }
  return c*.66;
}
`;
