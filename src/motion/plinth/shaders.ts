/**
 * Материалы пьедесталов: полированный сланец, золото, стекло маяка. Картинок не грузим. Свет считается по точкам камня —
 * тем же, что на скине героя, — а номер и резьба остаются гладкими и по-настоящему утоплены: луч взгляда идёт в глубину.
 */

/** Половина точки скина: мельче — уже не похоже на блоки. */
const COMMON = `precision highp float;
uniform float time,floorY,yaw;uniform vec3 eye,tint;uniform sampler2D plate;uniform vec4 panel;
varying vec3 vP,vN;varying vec4 vAt,vRim;
vec3 lin(vec3 c){return pow(c,vec3(2.2));}
vec3 enc(vec3 c){c=max(c,0.);c=c/(1.+max(max(c.r,max(c.g,c.b))-1.,0.)*.55);return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));}
float h1(float n){return fract(sin(n*127.1)*43758.5453);}
float h3(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}
float box(vec3 d,vec3 l,vec3 u,vec2 s,float e){vec3 v=cross(l,u);float f=dot(d,l);if(f<.05)return 0.;vec2 p=abs(vec2(dot(d,u),dot(d,v))/f);vec2 m=1.-smoothstep(s-e,s+e,p);return m.x*m.y;}
// Ночь лобби, какой её видит полировка: синева, бирюзовая и сиреневая волны, лампа спереди справа и узкая слева.
vec3 night(vec3 d){float y=d.y;vec3 c=mix(vec3(.006,.007,.024),vec3(.020,.024,.085),clamp(y*.9+.35,0.,1.));
float w=.16+.10*sin(d.x*2.6+time*.12);c+=vec3(.02,.20,.21)*exp(-pow((y-w)*6.,2.))*(.35+.65*smoothstep(.5,-.9,d.x));
c+=vec3(.16,.05,.26)*exp(-pow((y-w+.28)*6.,2.))*(.35+.65*smoothstep(-.5,.9,d.x));
c+=vec3(1.,.97,.92)*3.2*box(d,normalize(vec3(.55,.62,.62)),vec3(0,.7071,-.7071),vec2(.30,.42),.10);
c+=vec3(.55,.75,1.)*1.1*box(d,normalize(vec3(-.95,.30,.35)),vec3(0,1,0),vec2(.6,.10),.05);return c;}
// Тень от ступней и тела: герой стоит на камне, а не над ним.
float under(vec3 p){float c=cos(yaw),s=sin(yaw);vec2 q=vec2(c*p.x-s*p.z,s*p.x+c*p.z);
vec2 d=max(abs(q)-vec2(3.9,1.9),0.);float foot=exp(-dot(d,d)*.55);
vec2 r=p.xz-vec2(-2.6,-2.2);float body=exp(-dot(r*vec2(.17,.24),r*vec2(.17,.24)));return (1.-.78*foot)*(1.-.42*body);}
float glyph(vec2 u){return texture2D(plate,u).r;}
// Куда на табличке попадает точка передней стенки.
vec2 onPlate(vec2 p){return (p-panel.xy)/panel.zw+.5;}
// Резьба в глубину: x — на дне 1, на стенке 0; y — глубина места; z — попали ли в букву.
vec3 carve(vec3 p,vec3 v,float deep){vec2 u=onPlate(p.xy);if(glyph(u)<.5)return vec3(0.);
vec2 st=v.xy/max(-v.z,.05)*deep/16.;vec2 q=p.xy;for(int i=1;i<=16;i++){q+=st;if(glyph(onPlate(q))<.5)return vec3(0.,float(i)/16.,1.);}return vec3(1.,1.,1.);}
`
const TAIL = 'if(vP.y<floorY)discard;'

export const VERTEX = `attribute vec4 at,rim;varying vec3 vP,vN;varying vec4 vAt,vRim;
void main(){vP=position;vN=normal;vAt=at;vRim=rim;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`

/** Точка, нормаль, край: общее начало для камня и металла. */
const SURFACE = `vec3 n=normalize(vN),v=normalize(vP-eye);
vec3 q=(floor(vP*2.+n*-.01)+.5)/2.;q=mix(q,vP,abs(n));
vec4 e=vec4(vAt.x,vAt.z-vAt.x,vAt.y,vAt.w-vAt.y);
// Фаска: полоска в четверть клетки по наружным рёбрам; угол внутрь темнеет.
vec4 out4=step(e,vec4(.25))*max(vRim,0.);float bev=max(max(out4.x,out4.y),max(out4.z,out4.w));
vec4 in4=(1.-smoothstep(vec4(0.),vec4(1.1),e))*max(-vRim,0.);float ao=1.-.55*max(max(in4.x,in4.y),max(in4.z,in4.w));
vec3 r3=abs(n.y)>.5?vec3(1,0,0):vec3(n.z,0,-n.x),u3=abs(n.y)>.5?vec3(0,0,-1):vec3(0,1,0);
vec3 nb=normalize(n+(r3*(out4.y-out4.x)+u3*(out4.w-out4.z))*.9);
`

/** Обычный номер: полированный сланец, в буквах и в щели под плитой — свет. */
export const SLATE = `${COMMON}
void main(){${TAIL}${SURFACE}
float top=step(.5,n.y);float g=h3(floor(q*2.)+n*7.);float seam=step(vP.y,-3.34)*step(-3.96,vP.y)*(1.-top)*step(.5,abs(n.x)+abs(n.z));
// Сланец слоистый: точки сбиваются в короткие горизонтальные чёрточки.
float str=h3(vec3(floor((q.x+q.z)*.7+floor(q.y*2.)*3.7),floor(q.y*2.),n.x*3.+n.z*5.));
float k=top>.5?floor(g*4.)/4.:floor(mix(g,str,.7)*4.)/4.;
vec3 base=lin(mix(vec3(.168,.168,.196),vec3(.252,.252,.292),k));
if(top>.5){vec2 a=abs(fract(q.xz/5.+.5)-.5)*5.;float cut=step(2.25,max(a.x,a.y));base*=mix(1.,.55,cut);}
float key=max(dot(nb,normalize(vec3(.50,.62,.72))),0.),side=max(dot(nb,normalize(vec3(-.85,.25,.35))),0.);
float sh=top>.5?under(q):1.;
vec3 c=base*(.30+1.75*key*sh+.35*max(nb.y,0.)*sh)+base*vec3(.5,.75,1.3)*side*.8;
vec3 ref=reflect(v,normalize(nb+.05*(vec3(h3(floor(q*2.)+3.),h3(floor(q*2.)+5.),h3(floor(q*2.)+9.))-.5)));
float f=.045+.62*pow(1.-max(dot(-v,nb),0.),4.);c+=night(ref)*f*(top>.5?mix(.35,1.,sh):1.);
c+=bev*(base*1.6+.012);c*=ao;
// Свет в щели между плитой и подошвой, он же ложится на подошву.
c+=tint*seam*(1.3+.25*sin(time*1.7+vP.x*.4));
float spill=exp(-max(-3.95-vP.y,0.)*1.6)*step(vP.y,-3.94);float away=length(max(abs(vP.xz)-vec2(5.5,4.),0.));c+=tint*spill*(top>.5?mix(.62,.12,smoothstep(3.2,5.8,away)):.13);
if(n.z>.5){vec2 u=onPlate(vP.xy);vec3 w=carve(vP,v,.62);float gl=texture2D(plate,u).g*step(0.,u.x)*step(u.x,1.)*step(0.,u.y)*step(u.y,1.);
float br=1.+.10*sin(time*1.7);c+=tint*gl*.30*br;
if(w.z>.5){float d=w.y;vec3 hot=mix(tint,vec3(1.),.62);c=w.x>.5?hot*2.1*br:mix(tint*.35,hot*1.5,d*d)*br;}}
gl_FragColor=vec4(enc(c),1.);}`

/** Красивый номер: золото с лавром и меандром, по нему раз в несколько секунд проходит блик. */
export const GOLD = `${COMMON}uniform vec3 metal;uniform float ornate;
void main(){${TAIL}${SURFACE}
float top=step(.5,n.y);vec3 cell=floor(q*2.);float along=abs(n.z)>.5?vP.x*sign(n.z):-vP.z*sign(n.x);
float belt=ornate*step(vP.y,-3.58)*step(-4.36,vP.y)*(1.-top);
// Зубцы по поясу: клетка через клетку, как резьба на блоке.
float carved=belt*step(.5,fract(along*.5+.25))*step(-4.12,vP.y);
vec2 pu=onPlate(vP.xy);float inside=step(0.,pu.x)*step(pu.x,1.)*step(0.,pu.y)*step(pu.y,1.)*step(.5,n.z)*ornate;
vec3 nn=nb;float leaf=0.;
if(inside>.5){vec2 d=vec2(1./1344.,1./336.)*4.;float a=texture2D(plate,pu).b;leaf=a;
vec2 gr=vec2(texture2D(plate,pu+vec2(d.x,0)).b-texture2D(plate,pu-vec2(d.x,0)).b,texture2D(plate,pu+vec2(0,d.y)).b-texture2D(plate,pu-vec2(0,d.y)).b);nn=normalize(nn-vec3(gr*2.6,0.));}
if(top*ornate>.5){float ring=abs(length(q.xz*vec2(1.,1.25))-6.6);carved=max(carved,step(ring,.32)*.7);}
nn=normalize(nn+.13*(vec3(h3(cell+3.),h3(cell+5.),h3(cell+9.))-.5));
vec3 ref=reflect(v,nn);vec3 G=metal;
float sh=top>.5?under(q):1.;
// Комната для золота теплее ночи: иначе металл чернеет.
vec3 warm=mix(vec3(.10,.05,.018),vec3(.62,.44,.24),smoothstep(-.5,.75,ref.y))+vec3(.55,.42,.28)*pow(max(ref.y,0.),2.);
float key=max(dot(nn,normalize(vec3(.50,.62,.72))),0.);
vec3 c=G*(warm*.80+night(ref)*vec3(1.05,1.,.9)+vec3(.62,.54,.40)*key*key)*mix(.42,1.,sh);
c*=mix(.86,1.12,floor(h3(cell+n*4.)*4.)/3.);
c+=bev*G*vec3(.52,.50,.42);c+=leaf*G*.32;
c=mix(c,G*vec3(.085,.055,.03),carved*.86);c*=ao;
// Блик идёт наискось и редко: семь секунд пути, из них видно полторы.
float s=q.x*.8+q.y*.9-q.z*.35;float at=mod(time,7.)*18.-22.;float gl=exp(-pow((s-at)*.42,2.));c+=gl*vec3(1.,.84,.50)*(.42*(1.-carved)*sh);
// Поле таблички вынуто в глубину и тёмное, номер и лавр остались на поверхности и блестят.
float field=inside*step(abs(vP.x),5.)*step(abs(vP.y-panel.y),1.18);
if(field>.5){float ink=max(texture2D(plate,pu).r,leaf);vec2 o=vec2(-.0022,.0075);float up=max(texture2D(plate,pu+o).r,texture2D(plate,pu+o).b),low=max(texture2D(plate,pu-o).r,texture2D(plate,pu-o).b);
vec3 pit=lin(vec3(.150,.062,.020))*(1.+.7*gl)*(.75+.35*h3(cell+n*4.));pit*=1.-.55*max(up-ink,0.);
vec2 b2=vec2(5.-abs(vP.x),1.18-abs(vP.y-panel.y));pit*=mix(.45,1.,smoothstep(0.,.35,min(b2.x,b2.y)));
vec3 lit=G*(1.02+.55*(vP.y-panel.y)*.45+.9*gl)+vec3(.30,.24,.12);lit*=1.+.45*max(ink-up,0.)-.45*max(ink-low,0.);
c=mix(pit,lit,smoothstep(.35,.65,ink));}
gl_FragColor=vec4(enc(c),1.);}`

/** Рубины по углам: у каждой грани своя яркость. */
export const GEM = `${COMMON}
void main(){${TAIL}vec3 n=normalize(vN),v=normalize(vP-eye);vec3 r=reflect(v,n);float f=.06+.9*pow(1.-max(dot(-v,n),0.),3.);
float l=max(dot(n,normalize(vec3(.62,.60,.50))),0.);vec3 b=tint*(.10+1.25*l*l+.22*max(-n.x,0.));
gl_FragColor=vec4(enc(b+night(r)*f*1.8+vec3(1.,.55,.5)*pow(l,10.)*.55),1.);}`

/** Подножие маяка: чёрное вулканическое стекло, сверху на него льётся свет призмы. */
export const BASALT = `${COMMON}uniform float power;
void main(){${TAIL}${SURFACE}
float top=step(.5,n.y);float a=floor((q.x*2.+q.y*1.3+q.z)*.7+3.*h3(floor(q*.8)));float g=h3(vec3(a,floor((q.x-q.z*2.)*.6),n.y*3.));
vec3 base=lin(g>.9?vec3(.16,.24,.34):g>.6?vec3(.085,.10,.17):g>.25?vec3(.055,.06,.11):vec3(.035,.035,.075));
float key=max(dot(nb,normalize(vec3(.50,.62,.72))),0.);vec3 c=base*(.45+1.5*key);
float f=.06+.7*pow(1.-max(dot(-v,nb),0.),4.);c+=night(reflect(v,nb))*f;
float in1=length(max(abs(vP.xz)-vec2(7.,5.2),0.));float lit=exp(-in1*.75);
c+=tint*(top>.5?lit*(.55+base.b*6.):exp(-max(-3.9-vP.y,0.)*2.4)*lit*.30)*power;c+=bev*(tint*.20*power+.03);c*=ao;
gl_FragColor=vec4(enc(c),1.);}`

/**
 * Номер один: призма маяка. Луч взгляда преломляется, раз-другой отражается внутри и собирает свет сердцевины — та же
 * трассировка, что в заставке, только лучей по одному на точку.
 */
export const GLASS = `${COMMON}
uniform vec4 walls[8];uniform vec2 caps;uniform float power;
// Сколько света сердцевины собрал отрезок луча: столб огня по оси призмы.
float core(vec3 o,vec3 d,float t){float a=max(dot(d.xz,d.xz),1e-4),k=clamp(-dot(o.xz,d.xz)/a,0.,t);vec2 p=o.xz+d.xz*k;return exp(-dot(p,p)*.20);}
vec3 room(vec3 d){return night(d)*1.25+vec3(.03,.16,.20)*smoothstep(.1,1.,d.y)+vec3(.01,.045,.07);}
void main(){${TAIL}vec3 n=normalize(vN),v=normalize(vP-eye);
vec3 tone=vec3(.42,.93,1.);float top=step(.5,n.y);float cosi=max(dot(-v,n),0.);float f=.045+.955*pow(1.-cosi,5.);
vec3 c=night(reflect(v,n))*f*1.3;
vec3 d=refract(v,n,1./1.45),o=vP-n*.002;vec3 pass=vec3(1.);vec3 sum=vec3(0.);
for(int b=0;b<4;b++){float t=1e3;vec3 wn=vec3(0,1,0);
for(int i=0;i<8;i++){float k=dot(d,walls[i].xyz);if(k>1e-4){float x=(walls[i].w-dot(o,walls[i].xyz))/k;if(x<t){t=x;wn=walls[i].xyz;}}}
if(abs(d.y)>1e-4){float x=((d.y>0.?caps.y:caps.x)-o.y)/d.y;if(x<t){t=x;wn=vec3(0,sign(d.y),0);}}
float h=core(o,d,t);sum+=pass*(vec3(.18,.80,.95)*h*.75+vec3(1.)*h*h*h*h*.9)*power;
pass*=exp(-t*vec3(.105,.022,.014));o+=d*t;
// Ребро призмы внутри светится, как торец стекла.
float ed=1e3;for(int i=0;i<8;i++){float x=walls[i].w-dot(o,walls[i].xyz);if(dot(walls[i].xyz,wn)<.999)ed=min(ed,x);}ed=min(ed,min(caps.y-o.y+step(.5,wn.y)*9.,o.y-caps.x+step(.5,-wn.y)*9.));
sum+=pass*vec3(.20,.72,.86)*(1.-smoothstep(.05,.28,ed))*.8;
if(wn.y<-.5){sum+=pass*vec3(.10,.55,.68)*(.55+.45*exp(-dot(o.xz,o.xz)*.05));pass*=.35;}
vec3 ou=refract(d,-wn,1.45);float k=dot(ou,ou)<.01?1.:.06+.94*pow(1.-abs(dot(ou,wn)),5.);
if(k<1.)sum+=pass*(1.-k)*room(ou);pass*=k;if(max(pass.r,max(pass.g,pass.b))<.02)break;d=reflect(d,-wn);}
c+=sum*(1.-f)*tone;
// Наружные рёбра — тонкая светлая линия.
float e=1e3;for(int i=0;i<8;i++){if(dot(walls[i].xyz,n)<.999)e=min(e,walls[i].w-dot(vP,walls[i].xyz));}if(top<.5)e=min(e,min(caps.y-vP.y,vP.y-caps.x));
c+=vec3(.55,.95,1.)*(1.-smoothstep(.05,.16,e))*.75;
if(top>.5){float sh=under(vP);c*=mix(.45,1.,sh);c+=vec3(.16,.62,.72)*exp(-dot(vP.xz,vP.xz)*.035)*.55*sh;}
if(n.z>.5){vec2 u=onPlate(vP.xy);float in1=step(0.,u.x)*step(u.x,1.)*step(0.,u.y)*step(u.y,1.);float gl=texture2D(plate,u).g*in1;vec3 w=carve(vP,v,.5);
c=mix(c,c*.35,smoothstep(.1,.8,gl)*.8)+vec3(.10,.52,.62)*gl*.35;if(w.z>.5)c=w.x>.5?vec3(1.02,1.1,1.12)*1.35:mix(vec3(.10,.50,.60),vec3(.8,1.05,1.1),w.y);}
gl_FragColor=vec4(enc(c),1.);}`

/** Луч маяка: плоскость за спиной героя, свет прибавляется к странице. */
export const BEAM_VERTEX = 'varying vec2 vUv;varying vec3 vP;void main(){vUv=uv;vP=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}'
export const BEAM = `uniform float time,power,tall,screen;varying vec2 vUv;varying vec3 vP;
float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
void main(){vec2 p=vec2(floor(vP.x*2.)+.5,floor((vUv.y*tall)*2.)+.5)/2.;float x=abs(p.x),y=p.y;
float flow=ns(vec2(p.x*.55,y*.16-time*2.6)),fine=ns(vec2(p.x*1.4+9.,y*.5-time*6.));
float core=1.-smoothstep(2.9,3.6,x),mid=1.-smoothstep(6.8,8.2,x+flow*.9),out1=pow(max(0.,1.-x/19.),2.)*smoothstep(0.,.16,vUv.y);
// К верху окна луч тает сам: край холста не режет его.
float fade=pow(1.-vUv.y,.8)*smoothstep(0.,.012,vUv.y)*smoothstep(1.,.91,gl_FragCoord.y/screen);
vec3 c=vec3(.84,1.,1.)*core*(.74+.30*fine)+vec3(.12,.66,.82)*mid*(.36+.40*flow)+vec3(.03,.26,.40)*out1*.62;
gl_FragColor=vec4(c*fade*power,0.);}`

/** Тень пьедестала на полу. */
export const SHADE = `uniform float power;varying vec2 vUv;void main(){vec2 p=(floor(vUv*vec2(56.,34.))+.5)/vec2(56.,34.);float k=floor(smoothstep(1.,.52,length((p-.5)*2.))*6.)/6.;gl_FragColor=vec4(.010,.008,.028,k*.6*power);}`

/** Пылинка у сланца, искра на золоте, крупица света в луче: квадратик или звезда 7×7 точек. */
export const MOTE_VERTEX = 'attribute vec4 ink;varying vec4 vInk;varying vec2 vUv;void main(){vInk=ink;vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}'
export const MOTE = `varying vec4 vInk;varying vec2 vUv;void main(){vec2 p=abs(floor(vUv*7.)-3.);float k=vInk.a<.5?1.:p.x*p.y<.5?1.-max(p.x,p.y)*.28:p.x+p.y<2.5?.35:0.;gl_FragColor=vec4(vInk.rgb*k,0.);}`
