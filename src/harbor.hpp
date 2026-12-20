#pragma once
#include <cstdint>
#include <vector>
#include <array>
#include <cmath>
#include <string>
#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <iostream>
#include <fstream>
#include <thread>
#include <future>
#include <atomic>
#include "boat.hpp"
namespace harbor {
using namespace std;
using u8=unsigned char;
constexpr int W=576, N=W*W, FPS=60;
constexpr float S=0.66913060636f,C=0.74314482548f, length=124.f, pi=3.14159265359f;
struct V{
 float x,y;
 V operator+(V b)const{return {x+b.x,y+b.y};}
 V operator-(V b)const{return {x-b.x,y-b.y};}
 V operator*(float f)const{return {x*f,y*f};}
 float dot(V b)const{return x*b.x+y*b.y;}
 float len2()const{return dot(*this);}
 float len()const{return sqrtf(len2());}
 V unit()const{return *this*(1.f/max(.0001f,len()));}
 V perp()const{return {-y,x};}
};
struct RGB{
 float r,g,b;
 RGB operator+(RGB v)const{return {r+v.r,g+v.g,b+v.b};}
 RGB operator-(RGB v)const{return {r-v.r,g-v.g,b-v.b};}
 RGB operator*(float q)const{return {r*q,g*q,b*q};}
 RGB operator*(RGB v)const{return {r*v.r,g*v.g,b*v.b};}
};
constexpr RGB milk={255,255,234},foam={224,255,249},glow={255,242,164},sea={14,152,166},navy={4,37,52};
inline float sat(float x){return min(1.f,max(0.f,x));}
inline float sm(float t){return t*t*(3-2*t);}
inline float s(float a,float b,float x){return sm(sat((x-a)/(b-a)));}
inline float sq(float x){return x*x;}
inline float fexp(float x){float u=1.f-min(1.f,x*.0625f);u*=u;u*=u;u*=u;return u*u;}
inline float bell(float x){return fexp(x*x);}
inline int id(int x,int y){return min(W-1,max(0,x))+min(W-1,max(0,y))*W;}
inline u8 asbyte(float v){return u8(min(255.f,max(0.f,v+.5f)));}
inline int ir(float v){return (int)floorf(v+.5f);}
template<typename T> inline T mix(T a,T b,float k){return a+(b-a)*k;}
inline uint32_t hash(uint32_t x){x^=x>>16; x*=0x7feb352d;x^=x>>15;x*=0x846ca68b;x^=x>>16;return x;}
inline float rnd(uint32_t i){return (hash(i)&0xFFFFFF)*(1.f/16777216);}
float tbl[512*512];
inline float n(float x,float y){
 int ix=(int)floorf(x),iy=(int)floorf(y);float u=sm(x-ix),v=sm(y-iy);
 int a=(iy&511)<<9,b=((iy+1)&511)<<9,l=ix&511,r=(ix+1)&511;
 return mix(mix(tbl[a+l],tbl[a+r],u),mix(tbl[b+l],tbl[b+r],u),v);
}
struct Trail {V p;float age,speed;};
struct Pose {float x,y,yaw,spd,h,pitch,roll; vector<Trail> tr;};
Pose poses[720];
struct Geo{RGB bed;float margin,shore,ref,depth,foamEdge,post,shallow;};
Geo g[N]; RGB bg[N];float edge[W];
struct Layers{float depth,surface,mirror,rings,boat,wake;};
inline Layers layers(float t,bool clean){
 if(clean||t<2)return {1,1,1,1,clean?1.f:s(1.9f,1.31f,t),1};
 return {s(2,2.4,t),s(3,3.33,t),s(4,4.32,t),s(5,5.25,t),s(6,6.35,t),s(6.91,7.23,t)};
}
constexpr V pilings[]={{417,154},{470,168},{518,183},{542,182}};
const vector<V> outline={{0,46},{9,47},{14,43},{22,43},{33,50},{38,55},{50,60},{62,58},{68,54},
 {71,64},{83,69},{94,70},{105,76},{126,78},{143,72},{142,81},{158,86},{179,87},{183,82},{184,91},{193,92},
 {190,102},{199,108},{201,113},{225,121},{246,120},{258,115},{264,121},{273,125},{277,125},{289,128},
 {305,125},{309,131},{322,130},{329,124},{347,128},{355,126},{363,131},{371,130},{380,135},{388,135},{396,130},{407,138},{434,142},{460,149},{480,155},{507,163},{536,163},{554,157},{558,170},{575,180}};
void setup(){
 for(int i=0;i<512*512;i++)tbl[i]=rnd(i*1187+712);
 ifstream motion("tmp/voyage.dat");
 for(int k=0;k<720;k++){int i,size;auto&p=poses[k];motion>>i>>p.x>>p.y>>p.yaw>>p.spd>>p.h>>p.pitch>>p.roll>>size;
 if(!motion||i!=k||size<1||size>200)throw runtime_error("invalid helm sample");p.tr.resize(size);
 for(auto &q:p.tr)motion>>q.p.x>>q.p.y>>q.age>>q.speed;}
 vector<u8> bytes(N*3);ifstream f("tmp/bg.bin",ios::binary);
 if(!f.read((char*)bytes.data(),bytes.size()))throw runtime_error("shore plate missing");
 for(int i=0;i<N;i++)bg[i]={float(bytes[i*3]),float(bytes[i*3+1]),float(bytes[i*3+2])};
 for(int x=0;x<W;x++){
  int i=1;while(i+1<(int)outline.size()&&x>outline[i].x)i++;
  V a=outline[i-1],b=outline[i];edge[x]=mix(a.y,b.y,sat((x-a.x)/max(.1f,b.x-a.x)));
 }
 for(int y=0;y<W;y++)for(int x=0;x<W;x++){
  int k=y*W+x;auto&a=g[k];RGB c=bg[k];float r=y-edge[x];
  float post=1000,md=r;
  for(V p:pilings){
   float dx=abs(x-p.x),dy=(y-p.y)/S;
   float d=hypotf(dx,dy)-9;post=min(post,d);
   md=min(md,dy<0?dx-9:d);
  }
  float dist=1e6;
  for(size_t j=1;j<outline.size();j++){
    V p={float(x),float(y)},d=outline[j]-outline[j-1];V v=p-outline[j-1];dist=min(dist,(v-d*sat(v.dot(d)/d.len2())).len2());
  }
  float nearRock=sqrtf(dist);
  bool reed=(x>448 && y>412 && x+.73f*y>796 && c.g>c.b*1.35 && (c.r>76||c.b<50)) || (y>523&&x>400&&x+1.27*y>1170);
  bool warm=c.r>c.g*.79&&c.r>120;
  if((x>529&&y>454&&c.r>80&&c.g>95)||(x>515&&y>498&&x+y>1061))reed=true;
  if((x>454&&y>=422||x>=524&&y>=397)&&warm)reed=true;
  a.margin=reed?0:s(-.2,.9,md);
  if(r<3 && c.r>c.b*1.1 && c.r>98&&c.g<199)a.margin=0;
  a.shore=r;a.post=post;a.foamEdge=nearRock;
  float ref=s(331,379,x)*s(143,43,r)*s(2,11,r);
  a.ref=ref;
  a.depth=min(1.f,max(0.f,(r-16)/114))*s(1078,774,x*.85f+y);
  a.shallow=max(1.f-a.depth,s(.22,.6,(c.g-c.b)*.0065f)); if(y>224)a.shallow*=s(575,790,x*.81f+y);
  // Remove baked specular dashes from the diffuse bed. The shader lights
  // this patch again using time-coherent sun flecks rather than two copies.
  const bool inWater= r>13&&post>10&&ref<.04f&&a.margin>0&&!reed;
  if(inWater&&((x<161&&y<216)||(x>383&&y>314&&y<436))){
    const int lights[][4]={{0,74,79,99},{0,111,42,128},{27,127,99,151},{64,154,119,175},
       {93,175,148,191},{143,192,201,203},{451,318,555,337},{451,336,516,351},{424,351,489,362},{381,422,451,434}};
    for(auto& q:lights){
     if(x>=q[0]&&x<q[2]&&y>=q[1]&&y<q[3]&&c.r>33&&c.g>140&&c.r>c.b*.34f){
       RGB under=mix(bg[id(x,q[1]-1)],bg[id(x,q[3])],(y-q[1])*1.f/(q[3]-q[1]));
       c=mix(c,under,s(35,90,c.r));
     }
    }
  }
  if(ref>.002){
    float gold=s(-92,10,c.r-c.g);float dark=s(130,58,c.g);
    c=mix(c,RGB{4.f,111.f+.12f*c.g,110.f+.09f*c.b},sat((gold+dark+.2f)*ref*1.5f));
  }
  a.bed=c;
 }
}
struct Pixel{u8 r,g,b,a;};
struct Field{
 float age=0,spd=0,along=0,d=1e8f,side=0,u=0;
};
struct Frame{
 float t; int frame; bool clean;const Pose& p;Layers L;
 V dir,side;
 float cx,cy;
 vector<Field> tr;
 vector<RGB> img;
 vector<Pixel> hull,mirror;
 Frame(int k,bool clear):t(k/60.f),frame(k),clean(clear),p(poses[k]),L(layers(t,clean)),dir{cosf(p.yaw),sinf(p.yaw)},side(dir.perp()),cx(p.x),cy(p.y-p.h*C*L.boat),tr(N),img(N),hull(N),mirror(N){}
 void trace(); void water();void spray();void render();void type();
 vector<u8> exportRGB();
 void dot(int x,int y,RGB c,float alpha){if(unsigned(x)<W&&unsigned(y)<W)img[y*W+x]=mix(img[y*W+x],c,sat(alpha));}
};
}

