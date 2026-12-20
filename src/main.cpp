#include "water.hpp"
namespace harbor{
unsigned char atlas[14][36][132];
void Frame::spray(){
 const float flat=t<2&&!clean?mix(455.f,-8.f,s(.14,1.91,t)):576;
 auto spec=[&](int x,int y,float a,int r){
    if(x>=flat||x>=W||y<0||y>=W||g[id(x,y)].margin<.9f)return;
    for(int j=-r;j<=r;j++){
      dot(x+j,y,glow,a*(1-.35f*abs(float(j))/r));
      if(abs(j)<r*.54f)dot(x+j,y+1,milk,a*.82f);
    }
    if(a>.77f){ dot(x,y-1,milk,a*.93f);dot(x,y+2,milk,a*.84f);}
 };
 // Discrete sun glints. Give each a finite life with fade-in and fade-out.
 for(int i=0;i<175;i++){
  int k=i*2179;float b=t*(.43f+.41f*rnd(k+9))+rnd(k+8);int period=(int)b;float age=b-period;
  float a=L.surface*sq(sinf(pi*age))*(.44f+.56f*rnd(k+period*19+5));
  k+=period*361;
  float y=63+443*rnd(k+3),x=i<57?(.56f*y-19+150*(rnd(k)-.5f)):(i<116?500-77*sinf(y*.011f)+150*(rnd(k)-.5f):565*rnd(k));
  if(g[id(x,y)].shore<18)continue;
  spec(ir(x+age*7),ir(y+2*age),a,ir(1+5*a));
  if(i%3==0)spec(ir(x+age*5-7),ir(y+2*age+3),a*.82f,ir(1+3*a));
 }
 // Sun glitter travels in little ripple groups of different phase.
 for(int i=1;i<=31;i++){
  float u=i*18.62f;
  float y=(i<16?137.f:351.f)+35*sinf(u*1.32f)+16*cosf(u+.14f*t);
  float x=(i<16?83.f:469.f)+sinf(u*.73f)*52.f+5*cosf(t+u*.44f);
  float glint=s(.03f,1.f,sinf(u+.483f*i+2.56f*t))*L.surface;
  spec(ir(x),ir(y),glint*.93f,ir(1+6*glint));
 }
 if(L.wake==0)return;
 // Ballistic droplets peel off both shoulders and the propeller. Spawn from
 // the saved pose for each birth time, never from the current boat position.
 for(int j=0;j<20;j++){
  const auto&q=poses[max(frame-j,0)];float power=L.wake*s(1.15,7.f,q.spd);
  if(power<=.01f)continue;
  V fwd={cosf(q.yaw),sinf(q.yaw)},st=fwd.perp();
  for(int z=0;z<13;z++){
   int key=(frame-j+400)*3751+z*79;float age=(j+rnd(key+9))/60;
   float life=.11f+.24f*rnd(key+4);if(age>life)continue;
   float forward=z<8?49.f-33.f*rnd(key+5):-71;
   float u=(z%2?-1:1)*(z<8?19.f-11.f*s(5,58,forward):8*rnd(key+17));
   float dd=(32+96*rnd(key))*power*age*(u<0?-1:1);
   V b=V{q.x,q.y/S}+fwd*(forward-age*(z<8?-22:50))+st*(u+dd);
   float lift=age*(life-age)*(126+260*rnd(key+7))*power;
   int x=ir(b.x),y=ir(b.y*S-lift);
   if(x>=flat||g[id(x,y)].margin<.6f)continue;
   float fade=s(life,.05,age)*power;
   dot(x,y,milk,fade);dot(x+1,y,foam,fade*.66f);
   if(z%3==0)dot(x,y-1,milk,fade*.59f);
  }
 }
}
void Frame::type(){
 if(clean)return;
 auto box=[&](int x,int y,int w,int h,RGB fill,float a,int rad=0){
  for(int j=0;j<h;j++){int pad=min(j,h-1-j)<rad?(rad-min(j,h-1-j)):0;
   for(int i=pad;i<w-pad;i++)dot(x+i,y+j,fill,a);
  }
 };
 auto word=[&](int which,int x,int y,RGB col,float a){
  for(int j=0;j<36;j++)for(int i=0;i<132;i++)if(atlas[which][j][i])dot(x+i,y+j,col,atlas[which][j][i]*a/255.f);
 };
 constexpr RGB ink={7,35,48},cream={255,253,228},gold={255,203,93},mint={109,245,216};
 if(t<2){
   int split=ir(mix(455.f,-8.f,s(.14,1.91,t)));
   box(split-2,0,5,W,ink,.29f);box(split-1,0,2,W,cream,.97f);
   for(int y=-13;y<=13;y++)for(int x=-13;x<=13;x++){
    float d=hypotf(x,y);
    if(d<=13)dot(split+x,246+y,d<11?ink:cream,.98f);
    if(abs(y)<=4 && abs(abs(x)-8+abs(y))<2)dot(split+x,246+y,cream,1);
   }
   float fade=s(1.61,1.23,t);
   // Labels sit close to their corresponding half, clear of the moving vessel.
   if(fade>0){
    box(12,21,111,37,ink,.88f*fade,5);word(7,23,21,mint,fade);
    box(453,21,111,37,ink,.94f*fade,5);word(6,464,21,cream,fade);
   }
 }else if(t<9.36){
   int layer=min(5,int(t)-2),x=21,y=498;
   float a=s(9.36,8.74,t);
   box(x,y+3,193,54,ink,.33f*a,6);box(x,y,193,54,ink,.91f*a,6);
   word(8+layer,x+11,y+3,gold,a); box(x+50,y+11,1,20,mint,.39f*a);
   word(layer,x+62,y+3,cream,a);
   for(int k=0;k<6;k++){
    box(x+12+k*29,y+42,24,3,cream,.23f*a);
    if(k<=layer)box(x+12+k*29,y+42,24,3,k==layer?gold:mint,.99f*a);
   }
   if(layer==4){
    float on=s(6,6.12,t)*s(7,6.82,t);
    V last;
    for(int k=0;k<5;k++){
     float ang=p.yaw+pi*.5f*k;
     V v={p.x+cosf(ang)*23.92f,cy+sinf(ang)*23.92f*S};
     if(k!=0){
      for(int l=0;l<=32;l++)if(l%6<3){
        V q=mix(last,v,l/32.f);dot(ir(q.x),ir(q.y),cream,on*.82f);
      }
     }
     last=v;
     for(int j=-5;j<=5;j++)for(int i=-5;i<=5;i++){
      float r=sqrtf(i*i+j*j);
      if(r<=5)dot(ir(v.x)+i,ir(v.y)+j,(r>4?ink:(r>2.7?cream:gold)),on);
     }
    }
   }
 }
}
void Frame::render(){
 float roll=p.roll*L.boat*.57f, pitch=p.pitch*L.boat*.57f;
 ::launch::draw((u8*)hull.data(),W,W,cx,cy,length,p.yaw,pitch,roll,false);
 ::launch::draw((u8*)mirror.data(),W,W,cx,2*p.y-cy,length,p.yaw,pitch,roll,true);
 trace();water();spray();
 for(int i=0;i<N;i++){const auto&u=hull[i];if(u.a)img[i]=mix(img[i],RGB{float(u.r),float(u.g),float(u.b)},u.a/255.f);}
 type();
}
vector<u8> Frame::exportRGB(){
 vector<u8> v(N*3);for(int i=0;i<N;i++){auto c=img[i];v[i*3]=asbyte(c.r);v[i*3+1]=asbyte(c.g);v[i*3+2]=asbyte(c.b);}return v;
}
}
int main(int argc,char**argv){
 using namespace harbor;
 setup();
 ifstream file("art/titles.bin",ios::binary);if(!file.read((char*)atlas,sizeof(atlas)))return 4;
 bool clean=argc>1&&string(argv[1])=="clean";
 int start=argc>2?atoi(argv[2]):0,end=argc>3?atoi(argv[3]):720, stride=argc>4?atoi(argv[4]):1;
 int threads=getenv("JOBS")?max(1,atoi(getenv("JOBS"))):5;
 if(start<0||end>720||stride<1)return 3;
 // Keep output ordered. A bounded number of frames can be in flight.
 vector<future<vector<u8>>> out(threads);
 for(int k=start,j=0;k<end+threads*stride;k+=stride,j++){
  auto& slot=out[j%threads];if(slot.valid()){auto b=slot.get();if(fwrite(b.data(),1,b.size(),stdout)!=b.size())return 2;}
  if(k<end)slot=async(std::launch::async,[k,clean](){Frame f(k,clean);f.render();return f.exportRGB();});
  if(k<end&&k%120==0)fprintf(stderr,"frame %d\n",k);
 }
}

