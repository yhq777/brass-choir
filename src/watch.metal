#include <metal_stdlib>
using namespace metal;
constant float PI=3.14159265, TAU=6.2831853;
struct Params {
    float4 eye, right, up, back, lens;
};
struct Vertex { packed_float3 pos; packed_float3 normal; float group,mat; };
struct Vary {float4 pos [[position]]; float3 p,n,local; float mat;};
float2 rot(float2 v,float a) {
    return float2(v.x*cos(a)-v.y*sin(a),v.y*cos(a)+v.x*sin(a));
}
float3 spin(float3 v,float a){return float3(rot(v.xy,a),v.z);}
float3 light() {return normalize(float3(-.92,-.47,1.4));}
float4 shadowCoord(float3 p) {
    float3 z=light(), x=normalize(cross(float3(0,0,1),z));
    return float4(dot(p,x)/5.5,dot(p,cross(z,x))/5.5,.5-dot(p,z)/13.,1);
}
Vary transform(Vertex v, constant Params& u) {
    float a=u.lens.x*(TAU/16.);
    int id=int(v.group);
    float turn=id<1?0.:(id==1?4*a:(id==2?a:-2*a+PI/24.));
    float3 p=spin(v.pos,turn);
    if(id>=3)p.xy+=rot(float2(2.4,0),a+(id-3)*TAU/3.);
    return {float4(0),p,spin(v.normal,turn),v.pos,v.mat};
}
vertex float4 shadowVert(const device Vertex* vs [[buffer(0)]],constant Params& u [[buffer(1)]], uint i [[vertex_id]]) {
    return shadowCoord(transform(vs[i],u).p);
}
vertex Vary vert(const device Vertex* vs [[buffer(0)]],constant Params& u [[buffer(1)]],uint i [[vertex_id]]) {
    Vary o=transform(vs[i],u);
    float3 d=o.p-u.eye.xyz;
    float z=-dot(d,u.back.xyz);
    o.pos=float4(dot(d,u.right.xyz)/u.right.w,dot(d,u.up.xyz)/u.up.w,(z-.15)*1.0015,z);
    return o;
}
float hash(float2 p) {
    float3 q=fract(float3(p.xyx)*float3(.1031,.1030,.0973));
    q+=dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
}
float noise(float2 p) {
    float2 i=floor(p),f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+float2(1,0)),f.x),mix(hash(i+float2(0,1)),hash(i+1.),f.x),f.y);
}
float vis(float3 p,float3 N,depth2d<float> tex) {
    constexpr sampler s(coord::normalized,filter::linear,address::clamp_to_edge,compare_func::less_equal);
    float3 q=shadowCoord(p+N*.004).xyz;
    float2 uv=q.xy*float2(.5,-.5)+.5;
    if(any(uv<.001)||any(uv>.999))return 1.;
    float v=0.;
    for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)
        v+=tex.sample_compare(s,uv+float2(i,j)*.00056,q.z-.00023);
    return mix(v/9.,1.,smoothstep(5.80,6.37,length(p.xy)));
}
// Broad softboxes, a narrow strip and a cool skylight reflected in the metal.
float3 studio(float3 r,float rough) {
    float3 c=mix(float3(.10,.064,.043),float3(.069,.116,.18),smoothstep(-.24,.52,r.z));
    float3 key=normalize(float3(-.54,.52,.84));
    float3 side=normalize(float3(.7,.6,.19));
    float3 edge=normalize(float3(.68,-.71,.42));
    float l=dot(r,key);
    float a=dot(r,side);
    float b=dot(r,edge);
    c+=float3(2.0,1.83,1.64)*smoothstep(.60,.985,l);
    c+=float3(1.5,1.8,2.6)*smoothstep(.89-rough*.3,.97,a);
    c+=float3(1.2,.66,.35)*smoothstep(.82,.98,b);
    c+=float3(3.2,2.85,2.55)*smoothstep(.94-rough*.12,.975,dot(r,normalize(float3(-.9,-.48,.39))));
    float line=abs(r.z-.23-.37*r.x);
    c+=float3(.84,.93,1.)*1.9*(1.-smoothstep(.013,.035+.44*rough,line))*smoothstep(.2,.8,r.y);
    c+=float3(.9,.55,.35)*2.*(1.-smoothstep(0.,.11+rough*.25,abs(r.x+.34)))*smoothstep(-.45,.2,r.z);
    c+=float3(.38,.32,.23)*smoothstep(.69,.98,r.z);
    return c;
}
float3 accent(int i) {
    return i==0 ? float3(.034,.93,.69) : (i==1 ? float3(1.,.155,.036) : float3(.147,.44,1.));
}
float3 glow(float t,float3 p) {
    float3 c=0.;
    for(int j=0;j<3;j++) {
        float a=t/16.*TAU+TAU/3.*j;
        float2 pos=rot(float2(2.4,0),a);
        float f=fract(a*16./TAU+.00002);
        float beat=exp(-9.*f);
        float2 lamp=rot(float2(4.35,0),a-f*TAU/16.);
        float2 path=rot(p.xy,-a+f*TAU/16.);
        float trail=smoothstep(2.55,2.82,path.x)*(1.-smoothstep(4.25,4.49,path.x));
        c+=accent(j)*beat*trail*(.48*exp(-abs(path.y)*9.)+2.2*exp(-abs(path.y)*96.));
        c+=accent(j)*(beat*.122/(.04+distance_squared(lamp,p.xy))+.033/(.077+distance_squared(p,float3(pos,.87))));
    }
    return c;
}
fragment float4 shade(Vary v [[stage_in]],constant Params& u [[buffer(1)]],depth2d<float> sm [[texture(0)]]) {
    float3 p=v.p, N=normalize(v.n), V=normalize(u.eye.xyz-p);
    float z=dot(u.eye.xyz-p,u.back.xyz);
    if (dot(N,V)<0.)N=-N;
    int m=int(v.mat+.5);
    float rad=length(v.local.xy);
    float2 xy=v.local.xy+v.local.z*float2(.811,.371);
    float grain=noise(float2(rad*400.,v.local.x*6.))-.5;
    float flake=noise(xy*197.)-.5;
    float rough=.25,metal=.94;
    float3 albedo=float3(.86,.486,.167);
    if(m==1){albedo=float3(1.,.711,.309);rough=.15;}
    if(m==2 || m==12){albedo=m==2?float3(.006,.025,.041):float3(.024,.117,.121);metal=.3;rough=.36;}
    if(m==3){albedo=float3(.44,.14,.04);rough=.30;}
    if(m==4){albedo=float3(.077,.091,.117);rough=.29;}
    if(m==5){albedo=float3(.82,.86,.93);rough=.18;}
    if(m==6){albedo=float3(.9,.81,.64);rough=.27;metal=.05;}
    if(m>=7){rough=.12;metal=.15;}
    if(m==2||m==12){albedo*=.9+.34*noise(xy*10.);}
    if(m<7){
        rough+=(grain+flake)*.095;
        albedo*=1.+grain*.17+flake*.087;
        float2 wave=normalize(v.local.xy+.001);
        N=normalize(N+.027*(grain+.42*flake)*float3(wave,0.));
    }
    float NoV=saturate(dot(N,V));
    float3 R=reflect(-V,N);
    float3 L=light();
    float3 env=studio(R,rough);
    float shadow=vis(p,N,sm);
    float fres=pow(1.-NoV,4.);
    float sunbeam=.5+.5*sin(u.lens.x*TAU*3./16.);
    float ao=clamp(.66+.46*p.z,.32,1.);
    float3 lit=float3(.14,.173,.23)+float3(1.15,.902,.627)*shadow*saturate(dot(N,L));
    float3 spec=mix(float3(.041),albedo,metal);
    float3 varnish=mix(spec,float3(.94),fres);
    float3 c=albedo*lit*(1.-metal);
    // Fine brushing and a darker, hand-polished lip at the face of each tooth.
    if (m==0) {
        float radial=sin(rad*457.+.76*noise(xy*8.));
        env*=.77+.064*radial+.14*noise(xy*2.);
    }
    if(m==2) env*=.45;

    c+=env*varnish*(.55+.39*shadow);
    c+=albedo*lit*metal*.20;
    c+=float3(1.,.76,.54)*pow(saturate(dot(R,L)),110.)*3.*shadow;
    c+=float3(.36,.74,1.)*.4*pow(saturate(dot(R,normalize(float3(.2,.76,.7)))),26.);
    c+=float3(1.,.43,.092)*(.28+sunbeam*.08)*max(0.,.36+dot(N,normalize(float3(0,0,.95)-p)))/(.26+length_squared(p-float3(0,0,.95)));
    if(m>=7 && m<10) {
        float f=sin(19.*v.local.z+noise(xy*6.)*6.+v.local.y*8.)*.5+.5;
        float3 base=accent(m-7);
        float3 gem=base*(.14+.38*f+.19*noise(xy*25.)+.61*pow(saturate(dot(-N,L)),1.4));
        c=gem*(1.-.45*NoV)+base*pow(1.-NoV,2.)*.75;
        float flash=exp(-6.*fract(u.lens.x+(m-7)*16./3.+.0001));
        c+=base*flash*(.98+2.*fres);
        c+=env*(.12+fres*.55)+float3(6.,5.,4.)*pow(saturate(dot(R,L)),120.);
    }
    if(m==10) {
        float clouds=noise(xy*8.)+.35*noise(xy*22.)+.16*noise(xy*75.);
        c=float3(3.44,1.06,.084)*(.5+.89*clouds)+float3(1.21,.82,.31)*pow(NoV,3.);
        c+=float3(4.,1.9,.7)*pow(1.-NoV,3.);
    }
    if(m==11) {
        c=float3(.67,.52,.32)*(.42+NoV*.6)+env*.18;
        float a=atan2(p.y,p.x);
        for(int j=0;j<3;j++) {
            float da=fract(u.lens.x/16.+j/3.-a/TAU+.0004);
            c+=accent(j)*exp(-da*100.)*11.;
        }
    }
    c+=glow(u.lens.x,p)*(.28+fres);
    return float4(c*ao,z);
}
struct Quad {float4 pos [[position]];float2 uv;};
vertex Quad plane(uint i [[vertex_id]]) {
    float2 xy=i==0?float2(-1,-1):(i==1?float2(3,-1):float2(-1,3));
    return {float4(xy,.9999,1.),xy};
}
fragment float4 ground(Quad q [[stage_in]], constant Params& u [[buffer(1)]],depth2d<float> sm [[texture(0)]]) {
    float3 d=u.right.xyz*q.uv.x*u.right.w+u.up.xyz*q.uv.y*u.up.w-u.back.xyz;
    float z=(-.73-u.eye.z)/min(d.z,-.0001);
    float3 p=u.eye.xyz+z*d;
    float r=length(p.xy);
    float silk=.67+.28*noise(p.xy*.83)+.15*noise(p.xy*6.)+.17*noise(p.xy*195.);
    float3 c=mix(float3(.012,.024,.035),float3(.032,.066,.079),saturate(.56+.12*p.y))*silk;
    c*=smoothstep(4.7,6.6,r)*.67+.12;
    c*=.53+.47*vis(p,float3(0,0,1),sm);
    c+=float3(.027,.011,.003)*exp(-abs(r-5.)*2.);
    return float4(c,min(z,90.));
}
kernel void develop(texture2d<float,access::sample> src [[texture(0)]],
                     device uchar4 *out [[buffer(0)]],constant Params &u [[buffer(1)]],
                     uint2 id [[thread_position_in_grid]]) {
    uint W=uint(u.lens.z),H=uint(u.lens.w);
    if(id.x>=W || id.y>=H)return;
    constexpr sampler s(coord::normalized,filter::linear,address::clamp_to_edge);
    float2 uv=(float2(id)+.5)/float2(W,H);
    float2 px=1./float2(W,H);
    float4 v=src.sample(s,uv);
    float zd=v.w;
    float coc=clamp(abs(zd-u.back.w)/max(zd,.1)*u.eye.w,0.,13.)*H/900.;
    float3 sum=v.xyz;
    float3 bloom=0.;
    float oc=0.;
    float tot=1.;
    float2 n=rot(float2(1.,0.),TAU*hash(float2(id)));
    for(int i=1;i<=20;i++) {
        float f=sqrt(float(i)/20.);
        n=rot(n,2.3999632);
        float4 q=src.sample(s,uv+px*n*f*coc);
        float w=smoothstep(-1.,-.05,q.w-zd);
        sum+=q.rgb*w;
        tot+=w;
        float4 d=src.sample(s,uv+px*n*(1.+f*f*H*.032));
        float dz=zd-d.w;
        oc+=smoothstep(.03,.20,dz)*(1.-smoothstep(.3,1.1,dz));
        float3 glow=src.sample(s,uv+px*n*(1.+f*f*f*H*.056)).rgb;
        bloom+=max(float3(0.),min(glow,6.)-1.05);
    }
    float3 col=sum/tot*max(.25,1.-.83*oc/20.)+bloom*.0075;
    float2 delta=uv-.5;
    col*=.94*(1.-.73*dot(delta,delta));
    col=col*(2.51*col+.03)/(col*(2.43*col+.59)+.14);
    col=pow(saturate(col),float3(.45454));
    col+=.009*(hash(float2(id))-.5);
    out[id.y*W+id.x]=uchar4(uchar3(saturate(col)*255.+.5),255);
}
