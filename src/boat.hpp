#pragma once
// Summer Harbor | little varnished launch. Local coordinates in 1/100 hull lengths:
// x forward, y up, z to starboard. Full elevation pass and a reflected-camera pass.
#include <algorithm>
#include <vector>
#include <cmath>
#include <cstdint>
namespace launch {
namespace boat_detail {
struct V {
  double x,y,z;
  V operator+(V a) const {return {x+a.x,y+a.y,z+a.z};}
  V operator-(V a) const {return {x-a.x,y-a.y,z-a.z};}
  V operator*(double k) const {return {x*k,y*k,z*k};}
};
inline double sat(double x){return std::max(0.,std::min(1.,x));}
inline unsigned tint(unsigned c,double k) {
  auto f=[k](unsigned b){return std::min(255u,unsigned((b&255)*k+0.5));};
  return (f(c>>16)<<16)|(f(c>>8)<<8)|f(c);
}
struct Pixel {float depth=-1e6f; unsigned col=0;};
struct Boat {
  static constexpr int S=3;
  static constexpr double pi=3.141592653589793, sn=.6691306063588582, cs=.7431448254773942;
  int ox,oy,n;
  std::vector<Pixel> tile;
  const double A,B,C,D,E,F,m,k,u,v;
  Boat(double x,double y,double len,double yaw,double pitch,double roll,bool mirror):
    ox(int(std::floor(x-len*.72))),oy(int(std::floor(y-len*.72))),
    n((int(std::ceil(len*1.44))+3)*S),tile(n*n),
    A(std::cos(yaw)),B(std::sin(yaw)),C(std::cos(pitch)),D(std::sin(pitch)),
    E(std::cos(roll)),F(std::sin(roll)),m(mirror?-1.:1.),k(len*S/100.),u((x-ox)*S),v((y-oy)*S){}
  V project(V a) const {
    double y=a.y*E-a.z*F, z=a.z*E+a.y*F;
    double x=a.x*C-y*D, h=(a.x*D+y*C)*m;
    double forward=x*B+z*A;
    return {u+(x*A-z*B)*k,v+(forward*sn-h*cs)*k,forward*cs+h*sn};
  }
  void tri(V a,V b,V c,unsigned col) {
    auto l=[&](double t){return std::max(0,int(std::ceil(t-.5)));};
    auto h=[&](double t){return std::min(n-1,int(std::floor(t-.5)));};
    int x0=l(std::min({a.x,b.x,c.x})),x1=h(std::max({a.x,b.x,c.x}));
    int y0=l(std::min({a.y,b.y,c.y})),y1=h(std::max({a.y,b.y,c.y}));
    b=b-a;c=c-a;
    double det=b.x*c.y-b.y*c.x;
    if(std::abs(det)<1e-8||x1<x0||y1<y0)return;
    const double ex=c.y/det,ey=-c.x/det,fx=-b.y/det,fy=b.x/det;
    for(int y=y0;y<=y1;++y){
      double q=ex*(x0+.5-a.x)+ey*(y+.5-a.y);
      double t=fx*(x0+.5-a.x)+fy*(y+.5-a.y);
      for(int x=x0;x<=x1;++x,q+=ex,t+=fx){
        if(q< -1e-6||t< -1e-6||q+t>1.000001)continue;
        float z=float(a.z+b.z*q+c.z*t);
        Pixel &p=tile[y*n+x];if(z>=p.depth-1e-5f)p={z,col};
      }
    }
  }
  void quad(V a,V b,V c,V d,unsigned col){
    a=project(a);b=project(b);c=project(c);d=project(d);
    tri(a,b,c,col);tri(a,c,d,col);
  }
  double light(double x,double z) const {
    return sat(.49-.37*(x*A-z*B)-.29*(x*B+z*A));
  }
  void box(double a,double b,double h,double j,double c,double d,unsigned face,unsigned top=0,unsigned end=0){
    V p={a,h,c},q={b,h,c},r={b,h,d},s={a,h,d},up={0,j-h,0};
    auto side=[&](V t,V e,unsigned col,double x,double z){quad(t,e,e+up,t+up,tint(col,.83+.32*light(x,z)));};
    side(p,q,face,0,-1);side(s,r,face,0,1);
    side(q,r,end?end:face,1,0);side(p,s,end?end:face,-1,0);
    quad(p,q,r,s,tint(face,.47));
    quad(p+up,q+up,r+up,s+up,top?top:tint(face,1.22));
  }
  void cyl(double x,double z,double y,double h,double r,double r2,unsigned base,unsigned shine,unsigned cap,int N=12){
    auto ring=[&](double t,double w,double a){return V{x+w*std::cos(t),a,z+w*std::sin(t)};};
    for(int i=0;i<N;i++){
      double a=i*(2*pi/N),b=(i+1)*(2*pi/N);
      V p=ring(a,r,y),q=ring(b,r,y),s=ring(a,r2,h),t=ring(b,r2,h);
      double d=light(std::cos(.5*(a+b)),std::sin(.5*(a+b)));
      quad(p,q,t,s,d>.51&&d<.8?shine:tint(base,.60+.86*d));
      quad(s,t,{x,h,z},{x,h,z},cap);
      quad(q,p,{x,y,z},{x,y,z},tint(base,.54));
    }
  }
  // Loft the hull between strakes. Distinct near-black waterline, ultramarine
  // antifouling, ivory planks and a continuous brass-edged gunwale.
  void hull(){
    const int N=32;
    auto strake=[](double f,double t,double g,double sign){
      double w=17.34-2.56*(1.-f)*(1.-f)-.8*f-16.28*std::pow(f,4.5);
      double sheer=1.25*std::pow(1.-f,4.)+4.8*std::pow(f,4.);
      return V{-50.+100.*f+2.9*(1.-g)*(1.-2.*f), t-2.18*sat((12.-t)/12.)+sheer*(.35+.65*t/13.),sign*w*g};
    };
    for(int sg:{-1,1})for(int i=0;i<N;i++){
      double a=i/double(N),b=(i+1.)/N;
      auto P=[&](double t,double g){return strake(a,t,g,sg);};
      auto Q=[&](double t,double g){return strake(b,t,g,sg);};
      auto stripe=[&](double yl,double gl,double yh,double gh,unsigned col){
        quad(P(yl,gl),Q(yl,gl),Q(yh,gh),P(yh,gh),col);
        if(i==0&&sg==1)quad(P(yl,gl),strake(a,yl,gl,-1),strake(a,yh,gh,-1),P(yh,gh),tint(col,.86));
      };
      double normalX=.45*std::pow(a,2)+1.85*std::pow(a,4);
      double L=light(std::min(1.,normalX),sg/std::hypot(1.,normalX));
      double k1=.89+.24*L-.036*std::pow(a,2.);
      stripe(-1.6,.735,-.65,.81,0x071932);
      stripe(-.65,.81,2.85,.878,tint(0x0f356e,k1));
      stripe(2.85,.878,3.8,.89,tint(0x104b93,k1));
      stripe(3.8,.89,4.22,.90,0x17304a);
      stripe(4.22,.90,5.15,.912,tint(0xe4cabe,k1));
      stripe(5.15,.912,7.8,.956,tint(0xffe6cc,k1));
      stripe(7.8,.956,8.15,.961,tint(0xbda597,k1));
      stripe(8.15,.961,10.95,.991,tint(0xffeed9,k1));
      stripe(10.95,.991,11.8,1,tint(0xb69b92,k1));
      stripe(11.8,1,12.72,1.043,0x3e1727);
      stripe(12.72,1.043,13.88,1.043,tint(0x954923,k1));
      stripe(13.88,1.043,14.15,1.02,(i+2)%7<2?0xffefb7:0xffb043);
      stripe(14.15,1.02,14.15,.891,i%9==1?0xffedb2:0xe99a45);
      stripe(14.15,.891,12.5,.9,0x6c2b17);
      stripe(12.5,.9,8.9,.85,0xf6d8b8);
      // Spread deck boards along the centreline.
      V p=P(8.9,.85),q=Q(8.9,.85);
      quad(p,q,{q.x,q.y,0},{p.x,p.y,0},i<8?0xae5d24:0xd38338);
      for(double zz=2; zz<std::min(std::abs(p.z),std::abs(q.z)); zz+=3.4)
        quad({p.x,p.y+.02,sg*zz},{q.x,q.y+.02,sg*zz},{q.x,q.y+.02,sg*(zz+.21)},{p.x,p.y+.02,sg*(zz+.21)},0x76381b);
      p=P(-1.6,.735);q=Q(-1.6,.735);
      quad(p,q,{q.x,q.y,0},{p.x,p.y,0},0x081d3e);
    }
    box(-49.,-46.6,9,13.9,-13,13,0x793619,0xffbb60);
    box(-46.2,-34.,9.2,10.1,-11,11,0x612616,0x743116);
    for(int i=-3;i<4;i++){
      double z=i*3.;
      box(-46.2,-34.,10.1,10.17,z-1.28,z+1.28,0x672b19,i%2?0xb15b28:0xcd7435);
      box(-37.+.35*i,-34.,10.17,10.19,z-1.32,z+1.32,0x613219,0x813819);
    }
    box(21,24,9.25,10.8,-10,10,0x7d361c,0x914522);
    box(31.3,34.8,10.,12.45,-8.6,8.6,0x713619,0xe29d4a);
    cyl(46,0,14.4,21.6,1.16,1.03,0xaf551b,0xffdd8f,0xfff0a3);
    cyl(46,0,20.9,22.4,1.5,2.56,0xa3481b,0xffdea2,0xffcc50);
    cyl(46,0,22.35,23.95,2.56,1.67,0xf49432,0xffffbd,0xfffada);
    cyl(45.8,0,15,17.6,2.3,1.75,0x814121,0xffdc70,0xffeebe);
  }
  void window(bool end,int sg,double x,double y,double w,double h,double z){
    auto g=[&](double a,double b,double c,double d,double e,unsigned col){
      auto p=[&](double s,double t){return end?V{sg*(z+e),y+t,x+s}:V{x+s,y+t,sg*(z+e)};};
      quad(p(a,b),p(c,b),p(c,d),p(a,d),col);
    };
    g(-1.15,-1.22,w+1.25,h+1.25,.04,0x623d36);
    g(-.85,-.7,w+.86,h+.96,.08,0x081d36);
    g(0,0,w,h,.12,0x144068);
    g(.4,.1,w-.3,h-1,.16,0x12548c);
    g(.4,.2,w-.3,h*.48,.18,0x206da6);
    g(0,-1.2,w+.75,-.72,.22,0xe6be8c);
    g(.4,.1,.78,h,.22,0x12305c);
    g(.4,h-.86,w-.3,h,.22,0x0a2850);
    auto streak=[&](double a,double b,double c,double d,double width,unsigned col){
      auto p=[&](double s,double t){return end?V{sg*(z+.28),y+t*h,x+w*s}:V{x+w*s,y+t*h,sg*(z+.28)};};
      quad(p(a,b),p(c,d),p(c+width,d),p(a+width,b),col);
    };
    streak(.025,.06,.65,.92,.11,0x7bceff);
    streak(.065,.08,.28,.36,.065,0xbadfff);
    streak(.25,.03,.68,.57,.047,0x3281b6);
    streak(.65,.02,.89,.34,.075,0x46acd5);
  }
  void cabin(){
    box(-32.8,20.6,9.,31.3,-11.85,11.85,0xfff0da,0xaa5727,0xac5627);
    box(-33.05,20.9,28.5,31.8,-11.98,11.98,0xb19ca5,0x572721,0x613324);
    for(int s:{-1,1}){
      double side=s*11.88;
      box(-31.,19.8,12.5,13.39,side-.063,side+.063,0xc48355,0xd18c45);
      box(-30.8,-30.33,14.4,28.7,side-.031,side+.031,0xffdb9c);
      window(false,s,-23.9,16.3,16.,11.1,11.85);
      window(false,s,-2.62,16.3,16.,11.1,11.85);
      double z=s*11.88;
      box(-33.6,-31.2,10,31.6,z-.75,z+.75,0x87401d,0x843d18,0xba6129);
      box(19.85,21.2,10,31.3,z-.51,z+.51,0xc57836,0xb85c24,0x7f371d);
      window(true,1,s<0?-9.66:1.88,17.,7.75,10.3,20.63);
    }
    box(-33.6,-32.8,10,30.1,-9.6,9.6,0x61291b,0x6d2414,0x512414);
    box(-33.83,-33.5,10,29.9,-8.1,8.1,0x924217,0xab591b,0xc66c2d);
    for(int i=-2;i<3;i++)box(-33.98,-33.77,10.4,18.3,i*3.-.22,i*3.+.22,0x873812);
    window(true,-1,-6.8,19.7,13.6,8.4,33.85);
    box(-34.5,-34.,16.8,17.9,4.5,6.35,0x6f311a,0xffcb70,0xffb33e);
    auto roofY=[](double z){return 34.65-3.1*std::pow(z/14.65,2.);};
    for(int i=0;i<16;++i){
      double a=-14.65+i*29.3/16.,b=a+29.3/16.;
      V p={-35.,roofY(a),a},q={23.,roofY(a),a},s={-35.,roofY(b),b},r={23.,roofY(b),b},down={0,-2.1,0};
      unsigned red=i<4?0xe32b20:i<11?0xff4122:i<14?0xf83722:0xea2819;
      quad(p,q,r,s,red);
      // Small raised seams catch the key light. Roof panels remain pixel-sized.
      auto strip=[&](double x,double z,double d,double e,unsigned col) {
        auto pp=[&](double X,double Z){return V{X,roofY(a)+(roofY(b)-roofY(a))*Z+.035,a+(b-a)*Z};};
        quad(pp(x,z),pp(x+d,z),pp(x+d,z+e),pp(x,z+e),col);
      };
      if(i==15||i==0){
        strip(-33,.15,54,.36,0xff7235);
        for(double x:{-30.,-18.,2.,17.})strip(x,.28,2.68,.56,0xffc473);
      }
      if(i==3||i==12){
        strip(-32,.0,53,.28,0xe02919);
        strip(-30,.29,49,.29,0xff5c30);
      }
      if(i==7||i==8||i==9){
        strip(-16.+(i-7)*.5,.04,5.4,.92,0xb52113);
        strip(12.+(i-7)*.5,.04,5.85,.92,0xbe1a13);
      }
      quad(p+down,q+down,r+down,s+down,0x5c1915);
      quad(p,s,s+down,p+down,0xbf2014);
      quad(q,r,r+down,q+down,0x9d180e);
      quad(p,s,s+V{1.,0,0},p+V{1.,0,0},i<10?0xff9a52:0xff6725);
      if(i==0||i==15) {
        V u=i?s:p,w=i?r:q;
        quad(u,w,w+down,u+down,0x9d1513);
        quad(u,w,w+down*.25,u+down*.25,0xff8a4c);
        quad(u+down*.75,w+down*.75,w+down,u+down,0x4f1422);
      }
    }
    // Hatch with beaded brass frame, short exhaust, polished collar.
    box(-2.2,14.6,33.3,34.99,-5.7,5.7,0x713117,0x893012);
    box(-1.9,14.15,34.95,36.55,-5.6,5.6,0xb96720,0xffd675,0xda822c);
    box(-.8,13.02,36.5,36.7,-4.58,4.58,0xaa5215,0xf3a235);
    box(.6,12.8,36.69,36.76,2.2,3.2,0xf2a234,0xffcd6a);
    box(.6,12.8,36.69,36.76,-1.1,-.35,0xf2a234,0xffc254);
    box(-1.9,14.15,36.54,36.88,-5.6,-4.85,0xffc247,0xffed9f);
    box(-1.9,-.9,36.55,36.88,-5.4,5.4,0xffcd5a,0xfffbb1);
    cyl(-17.2,0,33.4,35.18,5.,4.7,0x743317,0xffb240,0xffdf8d);
    cyl(-17.2,0,35.18,36.4,4.1,3.7,0xdf8236,0xffde9f,0xffefa0);
    cyl(-17.2,0,36.4,43.32,2.1,2.1,0xbd5e1b,0xffe7a4,0xd97526);
    cyl(-17.2,0,43.3,44.1,2.9,3.4,0x793219,0xffca59,0xffce73);
    cyl(-17.2,0,44.1,46.3,3.4,3.15,0xd6731f,0xffefb5,0xffd070);
    cyl(-17.2,0,46.3,46.4,1.85,1.85,0xa9571c,0xbf6b27,0x823712);
  }
  void outboard(){
    box(-56,-49,7.5,13,-4.4,4.4,0x243044,0x4c5a6c);
    box(-60,-53,-1.5,14,-3.3,3.3,0x1a2941,0x142436);
    box(-61,-53,7,10,-4.5,4.5,0x111f38,0x253b59);
    box(-62.5,-50.5,9.85,20.7,-7.2,7.2,0x2d4566,0x637b98,0x364663);
    box(-62.9,-50,13.8,15.75,-7.45,7.45,0x101d32,0x99a9b5);
    box(-62,-51,20.6,21.29,-6.8,6.8,0x6e8498,0x919fb0);
    box(-61.8,-60.4,21.28,21.45,-5.9,6.23,0xcddef5,0xd7e9f1);
    box(-62.8,-61.8,15.7,20.6,-6.25,-5.5,0xb1c3d6);
    for(int s:{-1,1}) {
      double z=s*7.29;
      box(-60.8,-54.,11.15,11.85,z-.12,z+.12,0x253450);
      box(-61.8,-54.,18.35,19.5,z-.15,z+.15,0x3e536d);
      box(-62.5,-59.,15.02,15.32,z-.31,z+.31,0xc0c7ca);
    }
  }
  void resolve(unsigned char* out,int w,int h){
    for(int y=S;y<n-S;y+=S)for(int x=S;x<n-S;x+=S){
      int dx=ox+x/S,dy=oy+y/S;
      if(dx<0||dy<0||dx>=w||dy>=h) continue;
      int r=0,g=0,b=0,a=0;
      for(int j=0;j<S;j++)for(int i=0;i<S;i++){
        int id=(y+j)*n+x+i;
        unsigned col=tile[id].col;
        if(!col) {
          if(!tile[id-3].col&&!tile[id+3].col&&!tile[id-3*n].col&&!tile[id+3*n].col)continue;
          col=0x1d192b;
        }
        r+=col>>16;g+=(col>>8)&255;b+=col&255;++a;
      }
      if(!a)continue;
      unsigned char* dst=out+4*(dy*w+dx);
      dst[0]=r/a;dst[1]=g/a;dst[2]=b/a;dst[3]=int(255.*a/(S*S)+.5);
    }
  }
};
}
inline void draw(unsigned char *rgba,int W,int H,double cx,double cy,double len,double yaw,double pitch,double roll,bool mirror){
  boat_detail::Boat m(cx,cy,len,yaw,pitch,roll,mirror);
  m.hull();m.cabin();m.outboard();m.resolve(rgba,W,H);
}
}
