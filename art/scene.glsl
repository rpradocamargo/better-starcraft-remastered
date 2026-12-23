uniform vec2 size; out vec4 result;
#define PI 3.14159265
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 hash2(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float hash3(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
// Value noise with its slopes.
vec3 noised(vec2 x){ vec2 i=floor(x),f=fract(x),u=f*f*f*(f*(f*6.-15.)+10.),du=30.*f*f*(f*(f-2.)+1.);
  float a=hash(i),b=hash(i+vec2(1,0)),c=hash(i+vec2(0,1)),d=hash(i+vec2(1,1));
  return vec3(a+(b-a)*u.x+(c-a)*u.y+(a-b-c+d)*u.x*u.y, du*(vec2(b-a,c-a)+(a-b-c+d)*u.yx)); }
float noise(vec2 x){ return noised(x).x; }
float noise3(vec3 x){ vec3 i=floor(x),f=fract(x); f=f*f*(3.-2.*f);
  return mix(mix(mix(hash3(i),hash3(i+vec3(1,0,0)),f.x),mix(hash3(i+vec3(0,1,0)),hash3(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash3(i+vec3(0,0,1)),hash3(i+vec3(1,0,1)),f.x),mix(hash3(i+vec3(0,1,1)),hash3(i+vec3(1,1,1)),f.x),f.y),f.z); }
const mat2 R=mat2(.8,-.6,.6,.8);
float fbm(vec2 p,int n){ float a=.5,s=0.; for(int i=0;i<n;i++){ s+=a*noise(p); p=R*p*2.03+7.1; a*=.5; } return s; }
float fbm3(vec3 p,int n){ float a=.5,s=0.; for(int i=0;i<n;i++){ s+=a*noise3(p); p=p*2.03+vec3(3.1,1.7,5.3); p.xz=R*p.xz; a*=.5; } return s; }
// Hills that look worn down by water.
float eroded(vec2 p,int n){ float a=0.,b=1.; vec2 d=vec2(0); for(int i=0;i<n;i++){ vec3 v=noised(p); d+=v.yz; a+=b*v.x/(1.+dot(d,d)); b*=.5; p=R*p*2.; } return a; }
float ridged(vec2 p,int n){ float a=.5,s=0.,w=1.; for(int i=0;i<n;i++){ float v=1.-abs(2.*noise(p)-1.); v*=v*w; w=clamp(v*2.,0.,1.); s+=a*v; p=R*p*2.05+3.3; a*=.5; } return s; }
float cells(vec2 p){ vec2 i=floor(p),f=fract(p); float d=9.; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 o=vec2(x,y); vec2 r=o+hash2(i+o)*.8+.1-f; d=min(d,dot(r,r)); } return sqrt(d); }

#if THEME==0   // Badlands: worn mesas in low sun
const vec3 SUN=normalize(vec3(-.80,.33,.18)); const vec3 SUNC=vec3(1.,.60,.32)*4.6; const vec3 AMB=vec3(.30,.27,.44)*.62; const float EXPO=.60;
const vec3 LOW=vec3(1.0,.44,.20), HIGH=vec3(.13,.12,.25), FOG=vec3(.62,.29,.18); const float DENSE=.0098; const float CLOUDS=.55;
const vec3 EYE=vec3(0,8.6,-10); const float TILT=-.03; const float WATER=-99.;
#elif THEME==3 // Ashworld: black rock, rivers of lava
const vec3 SUN=normalize(vec3(.35,.22,.9)); const vec3 SUNC=vec3(1.,.34,.12)*1.5; const vec3 AMB=vec3(.20,.15,.17)*.7; const float EXPO=.62;
const vec3 LOW=vec3(.58,.13,.04), HIGH=vec3(.055,.03,.045), FOG=vec3(.22,.055,.03); const float DENSE=.0125; const float CLOUDS=1.;
const vec3 EYE=vec3(0,6.6,-6); const float TILT=-.04; const float WATER=-99.;
#elif THEME==4 // Jungle: canopy in mist over a river
const vec3 SUN=normalize(vec3(-.72,.40,.42)); const vec3 SUNC=vec3(1.,.86,.54)*3.6; const vec3 AMB=vec3(.20,.40,.42)*.72; const float EXPO=.62;
const vec3 LOW=vec3(.60,.74,.52), HIGH=vec3(.05,.19,.28), FOG=vec3(.26,.47,.42); const float DENSE=.0125; const float CLOUDS=.75;
const vec3 EYE=vec3(0,7.2,-4); const float TILT=-.07; const float WATER=.35;
#elif THEME==5 // Desert: dunes and pillars of rock
const vec3 SUN=normalize(vec3(.86,.27,.12)); const vec3 SUNC=vec3(1.,.68,.36)*4.4; const vec3 AMB=vec3(.30,.34,.52)*.62; const float EXPO=.60;
const vec3 LOW=vec3(1.05,.62,.32), HIGH=vec3(.12,.22,.42), FOG=vec3(.74,.46,.27); const float DENSE=.0092; const float CLOUDS=.30;
const vec3 EYE=vec3(3.,5.6,-7); const float TILT=-.02; const float WATER=-99.;
#elif THEME==6 // Ice: peaks under an aurora
const vec3 SUN=normalize(vec3(-.60,.34,-.30)); const vec3 SUNC=vec3(.62,.80,1.)*1.55; const vec3 AMB=vec3(.07,.19,.33)*.72; const float EXPO=.68;
const vec3 LOW=vec3(.07,.27,.38), HIGH=vec3(.010,.030,.085), FOG=vec3(.065,.20,.31); const float DENSE=.0105; const float CLOUDS=.10;
const vec3 EYE=vec3(0,4.0,-6); const float TILT=.03; const float WATER=.55;
#elif THEME==7 // Twilight: spires and still water at dusk
const vec3 SUN=normalize(vec3(.46,.10,.88)); const vec3 SUNC=vec3(1.,.40,.46)*3.2; const vec3 AMB=vec3(.24,.18,.50)*.78; const float EXPO=.60;
const vec3 LOW=vec3(.95,.34,.50), HIGH=vec3(.035,.040,.19), FOG=vec3(.25,.12,.36); const float DENSE=.0105; const float CLOUDS=.65;
const vec3 EYE=vec3(0,4.6,-6); const float TILT=.015; const float WATER=.75;
#else
const vec3 SUN=normalize(vec3(.2,.6,.3)); const vec3 SUNC=vec3(1), AMB=vec3(.2), LOW=vec3(0), HIGH=vec3(0), FOG=vec3(0); const float DENSE=.0; const float CLOUDS=0.;
const vec3 EYE=vec3(0); const float TILT=0., WATER=-99., EXPO=1.;
#endif

#if THEME==0||THEME==5
#define PACE .13
#else
#define PACE .26
#endif
float valley(vec2 p){ return smoothstep(2.,17.,abs(p.x-3.5*sin(p.y*.045))); }
// How high the ground is.
float ground(vec2 p,int n){
#if THEME==0
  vec2 q=p+3.*vec2(noise(p*.09),noise(p*.09+9.)); float m=eroded(q*.055+vec2(1.3,4.),n>7?9:6);
  float open=smoothstep(7.,30.,abs(p.x-6.*sin(p.y*.03+.6)))*.62+.30*smoothstep(60.,130.,p.y); float shape=smoothstep(.60,.80,m*.72+open-.18); float tall=shape*(8.+8.*noise(p*.035+3.));
  float layer=1.15, k=tall/layer+.35*noise(p*.6); float f=fract(k); float steps=(floor(k)+smoothstep(.25,.95,f))*layer;
  float h=mix(tall,steps,.72*smoothstep(.2,1.5,tall)); h+=.9*fbm(p*.22,n-3)*(1.-.5*shape); { float b=1.-cells(p*.55+3.); float big=step(.45,noise(floor(p*.55+3.)*.7)); h+=.75*sqrt(max(b-.60,0.))*big*(1.-shape); float b2=1.-cells(p*1.7+8.); h+=.34*sqrt(max(b2-.55,0.))*step(.42,noise(floor(p*1.7+8.)*.6))*(1.-shape); float b3=1.-cells(p*.19+1.); h+=2.6*sqrt(max(b3-.70,0.))*step(.6,noise(floor(p*.19+1.)*.9+4.))*(1.-shape); } if(n>7) h+=.10*fbm(p*2.3,5)+.05*ridged(p*1.1,4); return h;
#elif THEME==3
  float v=valley(p); float r=ridged(p*.048+vec2(4.2,1.7),n); float h=r*11.*(.18+.82*v)+1.6*fbm(p*.2,n-2)-.6;
  h+=3.6*exp(-dot((p-vec2(-15.,62.))*.075,(p-vec2(-15.,62.))*.075))*4.; if(n>7) h+=.16*fbm(p*2.7,5); return h;
#elif THEME==4
  float v=valley(p); float h=eroded(p*.045+vec2(7.,2.),n-2)*6.6*(.05+.95*v)-.9+1.1*v;
  if(h>WATER-.3){ float s=clamp((h-WATER)*1.2,0.,1.); float t=1.-cells(p*1.05); float u=1.-cells(p*2.3+4.); h+=s*(1.35*sqrt(max(t,0.))+.45*max(u,0.)); if(n>7) h+=s*.22*fbm(p*7.,4); } return h;
#elif THEME==5
  vec2 q=p+4.*vec2(noise(p*.05),noise(p*.05+5.)); float a=q.x*.115+q.y*.06+1.7*noise(p*.035); float w=fract(a); float dune=w<.72?smoothstep(0.,1.,w/.72):pow(1.-(w-.72)/.28,1.6);
  float h=dune*2.5*(.45+.9*noise(p*.05+2.))+2.*noise(p*.028);
  if(n>7) { float a=q.x*8.5+q.y*4.6+3.*noise(p*.9)+2.*noise(p*2.3); h+=.022*(abs(sin(a))*-1.+.6)*smoothstep(0.,.2,w)*smoothstep(.95,.7,w)+.012*fbm(p*9.,3); }
  float rock=0.; { vec2 u=p+5.*vec2(noise(p*.16),noise(p*.16+8.))-2.5+1.2*vec2(noise(p*.7),noise(p*.7+3.)); 
    rock=max(rock,smoothstep(9.,6.2,length(u-vec2(-21.,47.)))); rock=max(rock,.62*smoothstep(6.,3.8,length(u-vec2(-9.,60.)))); rock=max(rock,1.25*smoothstep(13.,9.,length(u-vec2(31.,86.)))); rock=max(rock,.8*smoothstep(4.6,2.8,length(u-vec2(13.,70.)))); rock=max(rock,1.5*smoothstep(26.,18.,length(u-vec2(-52.,135.)))); }
  if(rock>0.){ float k=rock*13./1.7+.5*noise(p*.8); h+=mix(rock*13.,(floor(k)+smoothstep(.2,.95,fract(k)))*1.7,.55)+(n>7?.35*fbm(p*1.9,5)*min(rock*4.,1.):0.); } return h;
#elif THEME==6
  float v=smoothstep(5.,30.,length((p-vec2(0.,14.))*vec2(1.,.55))); float h=v*(eroded(p*.042+vec2(2.1,8.4),n)*13.5-1.5)+.3*v+.35*fbm(p*.3,n-3)-.1; return h;
#elif THEME==7
  float v=smoothstep(3.,22.,abs(p.x-4.*sin(p.y*.05))); float h=2.4*fbm(p*.11,n-2)*(.4+.6*v)-.35+1.1*v;
  vec2 g=p*.085+3.*vec2(noise(p*.02),noise(p*.02+4.)); vec2 i=floor(g),f=fract(g); float s=0.;
  vec2 off=.05*vec2(noise(p*.6),noise(p*.6+7.)); for(int k=0;k<4;k++){ vec2 o=vec2(k&1,k>>1)-step(f,vec2(.5)); vec2 r=hash2(i+o+.5); float d=length(o+.3+r*.4-f+off); float big=hash(i+o+9.); s=max(s,big*big*exp(-d*3.2*sqrt(d*3.2))); }
  h+=s*17.*v; h+=v*1.1*ridged(p*.16,n-3)*(.4+s*2.); if(n>7) h+=.09*fbm(p*2.6,4); return h;
#else
  return 0.;
#endif
}
float clouds(vec3 d){ vec2 p=d.xz/(d.y+.12)*1.15; float w=fbm(p*.7+3.,4); float c=fbm(p*vec2(.75,1.25)+w*1.6,8); return smoothstep(.42,.86,c)*smoothstep(-.01,.16,d.y); }
float stars(vec3 d,float much){ vec2 p=vec2(atan(d.x,d.z),d.y)*150.; vec2 i=floor(p); vec2 r=hash2(i); float b=hash(i+3.); if(b>much) return 0.; float s=length(fract(p)-(.2+.6*r)); return (.25+.75*pow(hash(i+8.),4.))*exp(-s*s*90.); }
// A world in the sky, with its night side dark, and a ring if it has one.
vec3 world(vec3 d,vec3 at,float r,vec3 light,vec3 tint,vec3 air,float ring,vec3 behind){
  vec3 x=normalize(cross(vec3(0,1,0),at)),y=cross(at,x); vec2 p=vec2(dot(d,x),dot(d,y))/r; if(dot(d,at)<0.) return behind; vec3 c=behind; float q=length(p);
  vec2 g=mat2(.94,-.34,.34,.94)*p; g.y*=4.6; float rr=length(g); float band=smoothstep(1.45,1.5,rr)*smoothstep(2.35,2.3,rr)*(.35+.65*noise(vec2(rr*22.,1.)))*(.6+.4*noise(vec2(rr*60.,4.)))*ring;
  bool front=g.y<0.; if(!front) c=mix(c,tint*1.25,band*.55);
  if(q<1.){ vec3 n=vec3(p,sqrt(1.-q*q)); vec3 l=vec3(dot(light,x),dot(light,y),-dot(light,at)); float k=smoothstep(-.12,.55,dot(n,l)); vec3 s=n*2.1; s.y*=1.7; float t=fbm3(s*1.4+fbm3(s*2.2,4)*1.4,6);
    float rim=pow(1.-n.z,3.2); vec3 body=tint*(.35+1.15*t)*k+air*rim*(.25+1.8*k); float e=smoothstep(1.,.985,q); c=mix(c,mix(body,behind+body*.9,.24),e); }
  else c+=air*.22*exp(-(q-1.)*14.)*smoothstep(-.3,.8,dot(normalize(p),vec2(dot(light,x),dot(light,y))));
  if(front) c=mix(c,tint*1.25,band*.55); return c; }

vec3 sky(vec3 d,bool full){
  float up=max(d.y,0.); float s=max(dot(d,SUN),0.); vec3 c=mix(LOW,HIGH,1.-exp(-up*5.2)); c=mix(c,FOG*1.05,exp(-up*17.));
  c+=SUNC*(.055*pow(s,5.)+.11*pow(s,40.)+.5*pow(s,520.));
  if(full){
#if THEME==0
    c+=stars(d,.10)*smoothstep(.25,.6,d.y)*.5; c=world(d,normalize(vec3(.34,.165,1.)),.082,SUN*vec3(1,1,-.35),vec3(.80,.56,.46),vec3(.9,.55,.42),0.,c); c=world(d,normalize(vec3(.55,.115,1.)),.022,SUN*vec3(1,1,-.35),vec3(.72,.60,.62),vec3(.8,.6,.6),0.,c);
#elif THEME==4
    c=world(d,normalize(vec3(.30,.155,1.)),.115,SUN*vec3(1,1,-.3),vec3(.46,.66,.66),vec3(.55,.9,.9),0.,c);
#elif THEME==5
    c=world(d,normalize(vec3(-.36,.165,1.)),.060,SUN*vec3(1,1,-.35),vec3(.86,.72,.58),vec3(1.,.8,.6),1.,c);
#elif THEME==6
    c+=stars(d,.13)*vec3(.8,.92,1.)*1.6; c=world(d,normalize(vec3(.45,.215,1.)),.045,normalize(vec3(-.7,.4,-.35)),vec3(.62,.76,.9),vec3(.5,.8,1.),0.,c);
    { float a=0.; vec3 au=vec3(0); for(int i=0;i<46;i++){ float t=(.75+pow(float(i),1.42)*.0022)/(d.y*2.+.38); vec3 q=d*t*7.; vec2 u=q.zx; float n=noise(u*.55+vec2(3.,1.)); float m=ridged(vec2(u.x*.10+n*.55,u.y*.34+n*.75)+vec2(1.3,5.2),4); m=pow(clamp(m*1.55-.22,0.,1.),2.4); a=mix(a,m,.5);
      float k=float(i)/46.; au+=a*mix(vec3(.10,1.,.56),mix(vec3(.10,.55,1.),vec3(.62,.24,1.),k),smoothstep(.12,.75,k))*exp(-k*2.6)*smoothstep(0.,5.,float(i)); } c+=au*.105*smoothstep(.03,.24,d.y); }
#elif THEME==7
    c+=stars(d,.12)*smoothstep(.12,.45,d.y)*vec3(.95,.85,1.); c=world(d,normalize(vec3(-.25,.155,1.)),.105,SUN*vec3(1,1.6,-.2),vec3(.62,.42,.74),vec3(1.,.55,.85),1.,c);
#endif
    if(CLOUDS>0.){ float k=clouds(d); float l=clouds(normalize(d+SUN*.09)); vec3 lit=mix(AMB*1.0,SUNC*.27+AMB*.5,clamp(.35+k-l*1.1,0.,1.)*(.35+.65*pow(.5+.5*dot(d,SUN),2.)));
#if THEME==3
      lit=mix(vec3(.055,.035,.04),LOW*.9,pow(clamp(1.-d.y*2.4,0.,1.),2.)*clamp(.75-l*.8+.2*k,0.,1.));
#endif
      c=mix(c,lit,k*CLOUDS*.92); }
  }
  return c; }

float march(vec3 o,vec3 d,float most){ float t=.4; for(int i=0;i<700;i++){ vec3 p=o+d*t; float h=p.y-max(ground(p.xz,7),WATER); if(h<.0012*t) return t; if(t>most||(p.y>26.&&d.y>0.)) break; t+=max(h*PACE,.0025*t); } return -1.; }
float shade(vec3 o,vec3 l){ float s=1.,t=.12; for(int i=0;i<90;i++){ vec3 p=o+l*t; float h=p.y-ground(p.xz,6); s=min(s,9.*h/t); if(s<.003||p.y>24.) break; t+=clamp(h*.55,.05,1.6); } return clamp(s,0.,1.); }
vec3 normal(vec2 p,float t){ float e=max(.0016*t,.006); float a=ground(p-vec2(e,0),11)-ground(p+vec2(e,0),11), b=ground(p-vec2(0,e),11)-ground(p+vec2(0,e),11); return normalize(vec3(a,2.*e,b)); }
vec3 air(vec3 c,vec3 d,float t,float y){ float low=1.-exp(-pow(t*DENSE*(1.+.9*exp(-max(y,0.)*.35)),1.55)); float s=pow(max(dot(d,SUN),0.),6.); vec3 f=mix(FOG,FOG*.55+SUNC*.22,s); return mix(c,f,low); }

vec3 surface(vec3 p,vec3 d,float t){
  vec3 n=normal(p.xz,t); float steep=n.y; vec3 c; float shine=0.; vec3 glow=vec3(0); float big=fbm(p.xz*.35,4), fine=fbm(p.xz*4.,4);
#if THEME==0
  float y=p.y+.45*noise(p.xz*.5)+.12*noise(p.xz*3.); float a=noise(vec2(y*2.1,3.)),b=noise(vec2(y*6.7,8.)); vec3 rock=mix(vec3(.40,.155,.085),vec3(.66,.33,.18),a); rock=mix(rock,vec3(.78,.55,.38),smoothstep(.62,.8,b)*.7); rock*=.72+.5*fine;
  vec3 dust=mix(vec3(.60,.32,.18),vec3(.50,.25,.15),big)*(.85+.3*fine); c=mix(rock,dust,smoothstep(.70,.90,steep));
#elif THEME==3
  c=mix(vec3(.055,.047,.050),vec3(.105,.085,.082),big)*(.6+.8*fine); c=mix(c,vec3(.13,.115,.115),smoothstep(.78,.95,steep)*.5); shine=.25;
  float river=smoothstep(7.5,2.5,abs(p.x-3.5*sin(p.z*.045)+2.5*(fbm(p.xz*.23,4)-.5)*4.)); float deep=smoothstep(1.05,.12,p.y+.55*fbm(p.xz*.8,3)-.2)*(.12+.88*river); float crack=1.-abs(2.*noise(p.xz*1.25+2.*fbm(p.xz*.9,3))-1.); crack=pow(crack,7.); float crust=fbm(p.xz*2.2,5); float hot=deep*(crack*1.1+smoothstep(.47,.30,crust)*.85*river); hot+=.6*pow(crack,2.)*smoothstep(3.6,1.,p.y)*smoothstep(.45,.62,big);
  glow=mix(vec3(1.7,.20,.02),vec3(3.4,1.45,.32),clamp(hot,0.,1.))*hot*1.7+vec3(.10,.014,.003)*deep;
#elif THEME==4
  float leaf=fbm(p.xz*9.,3), kind=noise(floor(p.xz*1.05)); c=mix(vec3(.028,.085,.034),vec3(.13,.21,.05),big*.5+.6*leaf*kind+.15); c=mix(c,vec3(.10,.24,.13),noise(p.xz*.12)*.6); c*=.55+.7*fine; if(p.y<WATER+.22) c=mix(vec3(.17,.14,.09),c,smoothstep(WATER+.05,WATER+.22,p.y));
#elif THEME==5
  float y=p.y+.3*noise(p.xz*.7); vec3 sand=mix(vec3(.74,.46,.25),vec3(.86,.60,.36),big)*(.90+.2*fine); vec3 rock=mix(vec3(.42,.21,.13),vec3(.62,.36,.22),noise(vec2(y*2.6,2.)))*(.7+.5*fine); c=mix(rock,sand,smoothstep(.60,.80,steep)); 
#elif THEME==6
  vec3 rock=mix(vec3(.08,.10,.14),vec3(.17,.19,.24),big)*(.6+.8*fine); float snow=smoothstep(.52,.74,steep+.18*(fine-.5)+.04*p.y*.25); c=mix(rock,vec3(.66,.77,.88),snow); shine=.18*snow;
#elif THEME==7
  vec3 rock=mix(vec3(.17,.125,.20),vec3(.30,.20,.29),big)*(.6+.8*fine); vec3 moss=mix(vec3(.15,.20,.21),vec3(.25,.17,.30),noise(p.xz*.4))*(.7+.5*fine); c=mix(rock,moss,smoothstep(.72,.93,steep));
  float seed=cells(p.xz*1.15+3.); float lone=step(.80,noise(floor(p.xz*1.15+3.)*.9+5.)); glow=vec3(.25,.95,1.)*exp(-seed*seed*60.)*vec3(.35,.9,1.)*smoothstep(.66,.8,fbm(p.xz*.16+7.,3)+.16)*2.6*smoothstep(4.5,1.,p.y);
#else
  c=vec3(.5);
#endif
  float sun=max(dot(n,SUN),0.); if(sun>0.) sun*=shade(p+n*.05,SUN); float open=clamp(.5+.5*n.y,0.,1.); float hollow=clamp(.55+(p.y-ground(p.xz,3)*.93)*.25,.35,1.); vec3 back=normalize(vec3(-SUN.x,.1,-SUN.z));
  vec3 light=SUNC*sun+AMB*open*hollow*1.25+LOW*.13*max(dot(n,back),0.)*hollow; vec3 r=c*light; if(shine>0.) r+=shine*SUNC*.4*pow(max(dot(reflect(d,n),SUN),0.),18.)*sun+shine*sky(reflect(d,n),false)*pow(1.-max(dot(-d,n),0.),4.);
#if THEME==3
  // What the lava lights up around it.
  r+=c*vec3(3.4,.75,.12)*1.05*exp(-max(p.y-.2,0.)*.62)*(.4+.6*(1.-open*.4));
#elif THEME==4
  r+=c*SUNC*.18*pow(max(dot(d,SUN),0.),3.);
#elif THEME==6
  r+=c*vec3(.03,.30,.20)*open*.8;
#endif
  return r+glow; }

vec3 trace(vec3 o,vec3 d){
  float t=march(o,d,190.); if(t<0.) return sky(d,true); vec3 p=o+d*t; vec3 c;
  if(WATER>-9.&&p.y<WATER+.02&&ground(p.xz,7)<WATER){
    vec2 w=p.xz; float e=.02+.0008*t; float rough=THEME==6?.012:.028; float a=fbm(w*vec2(1.6,3.4),4),b=fbm((w+vec2(e,0))*vec2(1.6,3.4),4),g=fbm((w+vec2(0,e))*vec2(1.6,3.4),4); vec3 n=normalize(vec3((a-b)/e*rough,1.,(a-g)/e*rough)); vec3 r=reflect(d,n); r.y=abs(r.y)+.002;
    float u=march(p+vec3(0,.03,0),r,120.); vec3 m=u<0.?sky(r,true):air(surface(p+r*u,r,u+t),r,u,p.y+r.y*u); float f=.04+.96*pow(1.-max(dot(-d,n),0.),5.);
    float deep=clamp((WATER-ground(p.xz,7))*1.2,0.,1.);
#if THEME==6
    float crack=pow(1.-abs(2.*noise(w*.8+fbm(w*.7,4)*1.8)-1.),18.); vec3 body=mix(vec3(.10,.24,.32),vec3(.05,.15,.23),deep)+crack*.22; body*=AMB*1.6+SUNC*.12; m*=.92;
#elif THEME==4
    vec3 body=mix(vec3(.10,.15,.10),vec3(.03,.09,.08),deep);
#else
    vec3 body=mix(vec3(.10,.08,.15),vec3(.035,.03,.09),deep);
#endif
    c=mix(body,m,clamp(f*1.25,0.,1.));
  } else c=surface(p,d,t);
  return air(c,d,t,p.y); }

#if THEME==2
// Installation: a hall of metal that goes on for a long way.
float box(vec3 p,vec3 b){ vec3 q=abs(p)-b; return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.); }
float cut(vec2 p,vec2 b,float c){ p=abs(p)-b; float q=max(p.x,p.y); return max(q,(p.x+p.y+c)*.7071); }
vec2 one(vec2 a,vec2 b){ return a.x<b.x?a:b; }
vec2 map(vec3 p){
  float z=mod(p.z,6.)-3., id=floor(p.z/6.); vec3 q=vec3(abs(p.x),p.y,z);
  float hall=-cut(p.xy-vec2(0,2.6),vec2(6.2,4.1),2.2); // walls, floor and roof
  float far=mod(p.z,1.5)-.75; hall+=.05*smoothstep(.03,.0,abs(far))+.045*smoothstep(.03,.0,abs(fract(p.y*.8)-.5)/.8)*step(-1.2,p.y);
  hall-=.09*smoothstep(.0,.05,box(vec3(mod(q.x,1.5)-.75,0,far),vec3(.58,1,.58)))*step(p.y,-1.3)*0.;
  vec2 r=vec2(hall,1.);
  float rib=max(-cut(p.xy-vec2(0,2.6),vec2(5.35,3.35),1.9),abs(z)-.42); rib=max(rib,-(-cut(p.xy-vec2(0,2.6),vec2(5.62,3.6),2.)*-1.)*0.-9.); r=one(r,vec2(max(rib,-1.),2.));
  float groove=max(-cut(p.xy-vec2(0,2.6),vec2(5.27,3.27),1.87),abs(z)-.10); r=one(r,vec2(groove,2.));
  float strip=max(-cut(p.xy-vec2(0,2.6),vec2(5.255,3.255),1.86),abs(z)-.045); r=one(r,vec2(strip,5.));
  r=one(r,vec2(max(length(q.xy-vec2(5.35,1.05))-.17,-9.),3.)); r=one(r,vec2(length(q.xy-vec2(5.55,1.5))-.10,3.)); r=one(r,vec2(length(q.xy-vec2(5.45,.62))-.075,3.));
  r=one(r,vec2(box(q-vec3(5.35,1.05,1.5),vec3(.24,.62,.10))-.02,2.)); r=one(r,vec2(box(q-vec3(5.35,1.05,-1.5),vec3(.24,.62,.10))-.02,2.));
  // The way in the middle, and what lights it from below.
  r=one(r,vec2(box(q-vec3(0,-1.42,0),vec3(1.9,.12,9.))-.02,4.)); r=one(r,vec2(box(q-vec3(2.05,-1.36,0),vec3(.09,.16,9.))-.02,2.)); r=one(r,vec2(box(q-vec3(2.23,-1.42,0),vec3(.035,.05,9.)),6.));
  // Machines along the walls.
  float h=hash(vec2(id,p.x>0.?1.:2.)); vec3 m=q-vec3(4.55,-.75,0.); float body=box(m,vec3(.55,.50+.55*h,1.35))-.05; body=max(body,-box(m-vec3(-.55,.12,0),vec3(.16,.26+.3*h,1.05))); r=one(r,vec2(body,2.));
  r=one(r,vec2(box(m-vec3(-.44,.10,(floor(mod(p.z*3.,3.))-1.)*.0),vec3(.05,.10,.88)),h>.45?7.:6.));
  // Beams and cables overhead.
  r=one(r,vec2(box(vec3(q.x-1.55,p.y-6.05,q.z),vec3(.20,.28,9.))-.03,2.)); r=one(r,vec2(length(vec2(q.x-.95,p.y-6.2+.10*cos(p.z*1.05)))-.085,3.)); r=one(r,vec2(length(vec2(q.x-.65,p.y-6.28+.13*cos(p.z*1.05+.6)))-.055,3.));
  // The gate at the end, with a light behind it.
  float e=p.z-58.; r=one(r,vec2(max(-cut(p.xy-vec2(0,2.1),vec2(2.7,2.9),1.3),abs(e)-.6),2.)); r=one(r,vec2(abs(e-1.5)-.05,8.));
  return r; }
vec3 lamp(float m,vec3 p){ if(m==5.) return vec3(.42,.80,1.)*(4.2-1.*step(.72,hash(vec2(floor(p.z/6.),4.)))*3.4); if(m==6.) return vec3(.20,.62,1.)*3.4; if(m==7.) return vec3(1.,.46,.13)*3.2*(.55+.45*step(.35,fract(p.z*2.))); if(m==8.) return vec3(.55,.85,1.)*(2.4+1.6*exp(-dot(p.xy-vec2(0,2.),p.xy-vec2(0,2.))*.16)); return vec3(0); }
vec3 bump(vec3 p){ vec2 e=vec2(.0012,0); return normalize(vec3(map(p+e.xyy).x-map(p-e.xyy).x,map(p+e.yxy).x-map(p-e.yxy).x,map(p+e.yyx).x-map(p-e.yyx).x)); }
float reachOf(vec3 o,vec3 d,float most,out float m){ float t=.02; m=0.; for(int i=0;i<260;i++){ vec2 h=map(o+d*t); if(h.x<.0009*t+.0006){ m=h.y; return t; } t+=h.x*.72; if(t>most) break; } return most; }
float occ(vec3 p,vec3 n){ float s=0.,a=1.; for(int i=1;i<7;i++){ float h=.07*float(i*i)*.55; s+=(h-map(p+n*h).x)*a; a*=.62; } return clamp(1.-1.25*s,0.,1.); }
vec3 metal(vec3 p,vec3 d,vec3 n,float m,float seed,bool again){
  vec3 q=p; vec2 u=abs(n.y)>.6?q.xz:(abs(n.x)>.5?q.zy:q.xy); float wear=fbm(u*1.6,6),fine=fbm(u*vec2(22.,3.),3),plate=hash(floor(vec2(p.z/1.5,abs(n.y)>.6?p.x*.7:p.y*.8))+7.);
  vec3 base=mix(vec3(.17,.19,.225),vec3(.27,.29,.325),plate)*(.62+.55*wear)*(.9+.2*fine); if(m==2.) base=mix(vec3(.21,.215,.23),vec3(.31,.31,.32),wear); if(m==3.) base=vec3(.13,.135,.15); if(m==4.) base=vec3(.12,.13,.15)*(.55+.9*step(.5,fract((p.x+p.z)*2.2))*.35+.35*step(.5,fract((p.x-p.z)*2.2))); base=mix(base,vec3(.22,.12,.065),smoothstep(.60,.80,fbm(u*1.1+9.,5))*.55);
  if(m==2.&&abs(p.x)>3.8&&p.y<-1.0&&fract((p.z+p.y)*1.4)>.5) base=mix(base,vec3(.60,.38,.07),.55);
  float a=occ(p,n); vec3 c=base*vec3(.030,.045,.070)*a*1.7;
  // The strips on the ribs near it, and the light at the end.
  float k=floor(p.z/6.); for(int i=-1;i<=1;i++){ float z=(k+float(i))*6.+3.; vec3 col=lamp(5.,vec3(0,0,z)); for(int j=0;j<3;j++){ vec3 l=vec3(j==0?0.:(j==1?-5.:5.),j==0?5.7:2.6,z)-p; float dd=dot(l,l); l/=sqrt(dd); float w=max(dot(n,l),0.); vec3 hv=normalize(l-d); c+=(base*w+.55*pow(max(dot(n,hv),0.),38.)*w)*col*.62/(1.2+dd*.55)*a; } }
  { vec3 l=vec3(0,2.,57.)-p; float dd=length(l); l/=dd; float w=max(dot(n,l),0.); vec3 hv=normalize(l-d); c+=(base*w*1.4+.8*pow(max(dot(n,hv),0.),26.)*w)*vec3(.5,.8,1.)*9./(6.+dd*.55)*a*.55; }
  { float x=abs(abs(p.x)-2.23); float w=exp(-x*1.7)*exp(-max(p.y+1.42,0.)*1.4); c+=base*vec3(.16,.55,1.)*w*1.9*a; }
  { float z=mod(p.z,6.)-3.; vec3 l=vec3(sign(p.x)*3.95,-.6,p.z+clamp(-z,-.9,.9))-p; float id=floor(p.z/6.),h=hash(vec2(id,p.x>0.?1.:2.)); float dd=dot(l,l); l/=sqrt(dd); vec3 col=h>.45?vec3(1.,.46,.13):vec3(.2,.6,1.); c+=base*max(dot(n,l)*.8+.2,0.)*col*1.5/(.35+dd*1.3)*a; }
  return c; }
vec3 hallway(vec3 o,vec3 d){ float m; float t=reachOf(o,d,90.,m); vec3 p=o+d*t; vec3 c=vec3(.05,.10,.16);
  if(m>0.){ if(m>=5.) c=lamp(m,p); else { vec3 n=bump(p); c=metal(p,d,n,m,0.,false); float polish=m==4.?.55:(n.y>.7?.75:.22); float f=polish*(.07+.93*pow(1.-max(dot(-d,n),0.),4.)); vec3 r=reflect(d,normalize(n+.018*(vec3(hash(p.xz*91.),hash(p.zx*83.),hash(p.xy*77.))-.5))); float k; float u=reachOf(p+n*.01,r,50.,k); vec3 g=p+r*u; vec3 s=k>=5.?lamp(k,g):(k>0.?metal(g,r,bump(g),k,0.,true):vec3(.05,.1,.16)); c+=s*f; } }
  // Haze that carries the light.
  vec3 h=vec3(0); float st=t/42.; for(int i=0;i<42;i++){ vec3 q=o+d*st*(float(i)+hash(gl_FragCoord.xy+float(i))); float z=abs(mod(q.z,6.)-3.); float dens=.6+.8*fbm3(q*vec3(.5,.7,.35),3); float ring=abs(cut(q.xy-vec2(0,2.6),vec2(5.25,3.25),1.86)); vec3 col=lamp(5.,q); h+=col*.0017/(.10+ring*ring*.55+z*z*.65)*dens*st; h+=vec3(.42,.72,1.)*.0065*exp(-(58.-q.z)*.05)*dens*st; }
  float fog=1.-exp(-t*.017); return mix(c,vec3(.045,.11,.19)*.8,fog)+h; }
#endif

void main(){ vec3 sum=vec3(0);
  for(int y=0;y<SAMPLES;y++)for(int x=0;x<SAMPLES;x++){ vec2 s=(gl_FragCoord.xy+(vec2(x,y)+.5)/float(SAMPLES)-.5*size)/size.y;
#if THEME==2
    vec3 o=vec3(.75,.55,-2.); vec3 f=normalize(vec3(-.012,.012+.0,1.)); vec3 r=normalize(cross(vec3(0,1,0),f)),u=cross(f,r); s.y-=-.10; vec3 d=normalize(f*.80+r*s.x+u*(s.y-.05)); vec3 c=hallway(o,d); c*=.85;
#else
    vec3 o=EYE; o.y=max(o.y,ground(o.xz,7)+2.4); vec3 d=normalize(vec3(s.x,s.y-.12+TILT*2.,1.05)); vec3 c=trace(o,d)*EXPO;
#endif
    c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14); sum+=c; }
  vec3 c=clamp(sum/float(SAMPLES*SAMPLES),0.,1.); c=pow(c,vec3(1./2.2)); { vec3 k=c*c*(3.-2.*c); c=mix(c,k,.72); c=pow(c,vec3(1.14)); float g=dot(c,vec3(.3,.59,.11)); c=max(mix(vec3(g),c,1.10),0.); } vec2 v=gl_FragCoord.xy/size-.5; c*=1.-.42*dot(v,v)*1.6; c+=(hash(gl_FragCoord.xy)-.5)/255.; result=vec4(c,1); }
