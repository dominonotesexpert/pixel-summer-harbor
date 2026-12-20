#pragma once
#include "harbor.hpp"
namespace harbor {
// CPU variant of the Cozywater wakeField projection. Store age, velocity,
// and accumulated arc length at the nearest point of the actual course.
void Frame::trace(){
 if(L.wake==0)return;
 float run=0;
 for(int i=1;i<(int)p.tr.size();++i){
  auto a=p.tr[i-1],b=p.tr[i];V v=b.p-a.p;float d=v.len();
  if(d<.01f)continue;
  if(a.age>4.5f||run>670)break;
  if(max(a.speed,b.speed)<.35f){run+=d;continue;}
  float span=min(140.f,60+run*.28f),iv=1.f/v.len2();
  int ymin=max(0,int((min(a.p.y,b.p.y)-span)*S)),ymax=min(W,int((max(a.p.y,b.p.y)+span)*S)+1);
  int xmin=max(0,int(min(a.p.x,b.p.x)-span)),xmax=min(W,int(max(a.p.x,b.p.x)+span)+1);
  for(int y=ymin;y<ymax;y++){
   float dy=y/S-a.p.y;
   for(int x=xmin;x<xmax;x++){
    V z={x-a.p.x,dy};float f=sat(z.dot(v)*iv);float rr=(z-v*f).len2();auto& out=tr[id(x,y)];
    if(rr<out.d)out={mix(a.age,b.age,f),mix(a.speed,b.speed,f),run+d*f,rr,z.dot(v.perp())/d,i-1+f};
   }
  }
  run+=d;
 }
}
inline float crush(float v,float levels){return floorf(v*levels+.5f)/levels;}
inline float caustics(float x,float y,float t){
 // Distance between two closest refracted cells produces the bright
 // seams. Warping the domain gives a moving net of broken light.
 float u=x*.036f+.28f*sinf(.042f*x+.067f*y+1.23f*t)+.18f*sinf(.093f*x-.039f*y-.89f*t);
 float v=y*.052f+.19f*sinf(x*.071f-y*.023f+.93f*t)+.21f*sinf(.11f*y+.048f*x+1.4f*t);
 int iu=(int)floorf(u),iv=(int)floorf(v);
 float d1=9,d2=10;
 for(int j=iv-1;j<=iv+1;j++)for(int i=iu-1;i<=iu+1;i++){
   int h=((i&511)<<9)+(j&511);
   float ox=i+.5f+.31f*sinf(t*1.35f+tbl[h]*6.283f);
   float oy=j+.5f+.31f*cosf(t*1.17f+tbl[h^338]*6.283f);
   float d=sq(ox-u)+sq(oy-v);
   d2=min(d2,max(d,d1));d1=min(d1,d);
 }
 float ridge=sqrtf(d2)-sqrtf(d1);
 return .48f*bell(10.4f*ridge)+.36f*bell(ridge*4.65f);
}
void Frame::water(){
 const float flat=t<2&&!clean?mix(455.f,-8.f,s(.14,1.91,t)):576;
 float ax=cosf(p.yaw),ay=sinf(p.yaw);
 for(int y=0;y<W;y++){
  float ze=y/S,tf=t*1.52f;
  float cur0=2.2f*sinf(0.19f*y+tf)+1.7f*sinf(y*.305f-1.42f*tf);
  for(int x=0;x<W;++x){
   int i=y*W+x;const auto&a=g[i];RGB c=bg[i];float land=1-a.margin;
   // Dappled summer light on the bank, driven in world space.
   if(land>.01f&&(y<126||y>417)){
    float trees=(c.g>c.r*.99&&c.g>c.b*1.07)?1:.28;
    float light=n(x*.031f+t*.20f,y*.031f+.15f*t)+.34f*n(x*.075f-t*.53f,y*.075f);
    c=c*(1+trees*(s(.5,.91,light)-.5f)*.095f);
   }
   if(a.margin<.001f){img[i]=c;continue;}
   RGB plain=mix(RGB{43,177,177},RGB{12,103,145},.15f+y*.00122f);
   if(x>=flat||L.depth==0){img[i]=mix(c,plain,a.margin);continue;}
   auto& f=tr[i];float wake=0,arm=0,ripple=0,swash=0,crest=0,wash=0,flux=0;
   float nx=x*.016f,ny=y*.043f;
   float h1=n(.55f*nx+.32f*t,.56f*ny-.43f*t);
   float h2=n(1.47f*nx-.43f*t,ny*1.79f+.6f*t);
   float h3=n(nx*4.12f+.17f*t,ny*4.72f-t*1.12f);
   float hl=sin(.047f*x+.175f*y-2.45f*t+3.45f*h1)+.52f*sinf(.31f*y-.038f*x+2.21f*t+3*h2);
   float rippleLight=.52f*hl+.78f*(h2-.5f)+.6f*(h3-.5f);
   V dp={x-cx,(y-p.y)/S};
   float along=dp.dot(dir),lat=dp.dot(side),speed=s(.35,6.6,p.spd);
   float hw=20.1f-s(8,68,along)*18.7f-s(-28,-65,along)*4;
   float hullDist=max(abs(lat)-hw,max(along-61,-along-60));
   float nearSurface=0;
   if(f.d<20500.f&&L.wake>.001f){
     float r=sqrtf(f.d);
     float age=f.age;
     float v=sat((f.spd-.55f)/5.5f);
     float dur=(1.f-s(1.46f,3.32f,age))*fexp(.59f*age);
     float len=f.along;
     float tailFade=s(0,3.4f,p.tr.size()-1.f-f.u);
     float k=v*dur*tailFade*L.wake;
     if(f.u<1.f&&along>2)k*=s(8,0,along);
     float noise1=n(x*.18f-t*1.2f,y*.22f+t*.95f);
     float noise2=n(x*.055f+.28f*t,y*.077f-.62f*t);
     float noise3=n(x*.53f-.95f*t,y*.69f+t*.55f);
     float base=16.f+len*.095f+min(age,2.4f)*4.7f;
     float jagged=(noise1-.5f)*7+(noise2-.5f)*10+(noise3-.5f)*4;
     float dd=r-base-jagged*.68f;
     float outer=dd-6-age*6;
     float line=bell(dd/(3.86f+age*1.35f));
     float burst=bell(outer/(2.4f+age));
     float falloff=s(0,24,len)*k;
     // Rolling fronts carry glints outside the much denser trail.
     float high=sin(dd*.27f-2.8f*t+.22f*noise1)*bell((dd-4.f)/(19+age*7.f))*falloff;
     ripple=high*4;
     crest=max(0.f,high)*.6f;flux=high;
     float swell=bell((dd-16-age*8.f)/2.3f)*s(.32,.68,noise2);
     float gap=1-s(.86f,1.98f,age)*s(.25,.68,noise1);
     arm=falloff*(line*1.2f+burst*.54f+swell*.49f)*(.52f+.8f*noise1+.61f*noise3)*gap;
     float behind=s(38,70,len);
     float vv=(r+.47f*jagged)/(13+age*3.4f);
     wash=bell(vv*1.18f)*behind*k*fexp(1.55f*age)*1.3f;
     float scallop=.25f+.57f*noise3+.27f*noise2;
     float sprayScale=1.6f*noise1+.8f*noise2+.8f*noise3;
     swash=wash*(.26f+scallop*.67f)*sprayScale;
     wake=falloff*bell(dd/(14+age*3))*gap+.44f*wash;
   }
   if(hullDist<55){
     float base=(1.f-s(-5,12,along))*.045f+.14f;
     float ringPhase=hullDist*.49f-3.54f*t+3.f*h2;
     float amp=bell((hullDist-3)/19.f)*L.rings;
     ripple+=sinf(ringPhase)*amp*1.3f;
     nearSurface=amp*max(0.f,sinf(ringPhase))*base;
     float edge=hullDist+(h3-.5f)*6;
     arm+=L.rings*bell(edge/(2.7f+2.2f*speed))*(.31f+speed*.79f)*(.47f+h3)*s(-66,-46,along);
     if(along<-48){
       swash+=bell((along+74)/16)*bell((lat+3*(h3-.5f))/11.5f)*L.wake*speed*(.67f+h3);
     }
   }
   float shore=0;
   if(a.post<51||a.foamEdge<44){
     float rad=min(a.post,a.foamEdge-.5f), phase=rad*.46f-3.24f*t+2.4f*h1+.7f*h2;
     float m=s(44,0,rad);
     ripple+=sinf(phase)*m*L.rings*1.72f;
     float thickness=(a.post<a.foamEdge)?1.45f:1.86f;
     float front=rad-1.6f-(1.9f+1.65f*sinf(t*2.83f+2.2f*h1+x*.016f))*s(.18,.7,h2)*2.f-(h3-.5f)*3;
     if(a.post<28){
       float edge=sin(.61f*rad-5.3f*t+.5f*h2);
       ripple+=1.55f*m*edge*L.rings;
       nearSurface+=s(.58f,1.f,edge)*m*L.rings*.35f;
     }
     shore=L.rings*(bell(front/thickness)*(.20f+.53f*h3)*(.5f+.62f*h2)+m*max(0.f,sinf(phase))*.23f);
     shore+=L.rings*bell((fmodf(rad+60.f-6.f*t,12.f)-6.f)/1.22f)*m*.4f*s(.2,.77,h2);
   }
   // Subsurface bed refraction is short, the reflected pier stretches more.
   float dx=(1.60f*hl+1.6f*(h3-.5f)+.26f*cur0)*L.surface+ripple;
   float dy=(1.15f*rippleLight*L.surface+.48f*ripple);
   float shoreFade=s(0,8,a.shore);
   int rid=id(x+ir(dx*shoreFade),y+ir(dy*shoreFade));
   RGB bed=g[rid].margin>.65f?g[rid].bed:a.bed;
   RGB w=mix(a.bed,bed,sat(a.shallow+.4f));
   // Caustic footprint in lake-bed coordinates. Two independent warped phases.
   if(a.shallow>.015f){
     float web=caustics(x,y,t);
     float ca=web*s(.19,.79,h1*.5f+h2*.5f)*a.shallow*shoreFade;
     w=w+RGB{69,71,41}*crush(ca,8);
   }
   RGB re=w;
   if(a.ref>0){
     int k=id(x+ir(dx*1.8f),y+ir(dy*1.55f));
     if(g[k].margin>.25f)re=mix(w,bg[k],a.ref);
   }
   if(a.shore>3&&a.shore<119&&x<405){
     int ty=ir(edge[x]-a.shore*.92f+dy*1.3f),tx=x+ir(dx*2.f);
     RGB above=bg[id(tx,ty)];
     re=mix(re,above,s(107,8,a.shore)*.17f*(1-a.ref));
   }
   w=mix(w,re,L.mirror);
   if(abs(dp.x)<116&&abs(dp.y)<158){
     float across=(dp-V{4,5}).dot(side),forward=(dp-V{4,5}).dot(dir);
     float occlude=s(1.47f,.52f,sq(across/25.f)+sq(forward/69.f));
     w=mix(w,navy,occlude*.76f);
     int idx=id(x+ir(dx*1.86f),y+ir(dy*1.76f));
     auto mp=mirror[idx];
     if(mp.a){
       RGB cm={(float)mp.r,(float)mp.g,(float)mp.b};
       float q=mp.a/255.f*L.mirror*(.62f+.14f*rippleLight)*(.98f-.25f*sat((y-p.y)*.019f));
       w=mix(w,cm*RGB{.95f,.89f,.85f}+RGB{1,20,19},q);
     }
   }
   // Pixel wavelets, deep saturated tones remain quiet away from highlights.
   float d1=crush(rippleLight,6);
   w=w+RGB{4,9,10}*(d1*L.surface)+RGB{28,54,60}*flux;
   float sheen=s(.82,1.33,rippleLight)*s(.26,.65,h1);
   float spec=s(.73,.88,h3)*s(.55,1.1,rippleLight);
   float band=bell((x-y*.58f+13+55*sinf(y*.026f)-t*4)*.009f)+.8f*bell((x-478+56*cosf(y*.019f))*.011f);
   w=mix(w,RGB{124,228,214},L.surface*sat(.21f*sheen+.25f*spec));
   w=mix(w,glow,L.surface*crush(sat(band*spec*.31f),5));
   float edged=arm+swash+shore+nearSurface+crest*.48f;
   if(wake>.01f||edged>.01f){
     float amt=crush(sat(edged),12);
     w=mix(w,RGB{50,213,218},sat(.53f*wake+.50f*wash+.47f*edged));
     w=mix(w,RGB{165,245,242},s(.065,.61,amt)*.84f);
     w=mix(w,foam,s(.34,.89,amt)*.95f);
     if(edged>1.17f)w=mix(w,milk,s(1.17,2,edged));
   }
   img[i]=mix(c,mix(plain,w,L.depth),a.margin);
  }
 }
}
}

