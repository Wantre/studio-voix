// Les quatre mondes : décor 3D calculé par la carte graphique, couleurs et matière de l'interface.
// Tout est généré ici, aucune image n'est chargée.

const T = (o) => o;
export const MONDES = {
  eclipse: T({ nom: 'Éclipse', desc: 'Deux astres de pierre, une lune entre eux', scheme: 'dark',
    css: { bg: '#0d0d0d', slab: '#1d1d1c', slab2: '#2b2b29', slab3: '#3a3a37', ink: '#f0eee8', ink2: '#b0ada5', lit: '#f0ece1', onlit: '#141412', rec: '#e2321f', well: '#0b0b0b', wink: '#e9e7e1', wink2: '#98958d', edge: '#00000099', shine: '#ffffff1f', sk: '#f4f1ea', veil: '#000000b0' },
    pal: ['#f2efe6', '#cf9f72', '#8ea9c2', '#c0705a', '#a9bd92', '#a08fb8', '#dcc678', '#8b867c'], row: ['#121212', '#171716', '#242422'] }),
  escalier: T({ nom: 'Escalier', desc: 'Du plâtre rose, un nuage rouge, la fin du jour', scheme: 'light',
    css: { bg: '#24364e', slab: '#c79c8d', slab2: '#d9b1a2', slab3: '#b58677', ink: '#27131a', ink2: '#5b323a', lit: '#8f2f46', onlit: '#ffeae4', rec: '#b3202c', well: '#1a2738', wink: '#f3dcd2', wink2: '#a9b4c4', edge: '#5a2f2a80', shine: '#ffe9df80', sk: '#fff4ee', veil: '#0d1a2ca0' },
    pal: ['#e08d86', '#c4566c', '#c3c97f', '#8fb0cf', '#e8c0ae', '#a87fa6', '#d98d5b', '#7fa79a'], row: ['#1a2738', '#1f2e42', '#2c405b'] }),
  maree: T({ nom: 'Marée', desc: 'Un nuage de feu au-dessus de l’océan', scheme: 'dark',
    css: { bg: '#141f2c', slab: '#223243', slab2: '#304459', slab3: '#3e556d', ink: '#f6ecdc', ink2: '#b3c0cd', lit: '#f2a552', onlit: '#2b1503', rec: '#e4472b', well: '#0f1822', wink: '#f3e6d2', wink2: '#8fa3b6', edge: '#05090fb0', shine: '#ffffff24', sk: '#fdf4e6', veil: '#0b1420b0' },
    pal: ['#f4b062', '#e07a3f', '#ffe0ac', '#7fa3c4', '#c9d6e0', '#d9927a', '#5f8f9e', '#e3c588'], row: ['#101a25', '#14202d', '#20313f'] }),
  sillons: T({ nom: 'Sillons', desc: 'Des billes rouges qui roulent dans le sable', scheme: 'light',
    css: { bg: '#a98656', slab: '#cdac7b', slab2: '#dec092', slab3: '#b9945f', ink: '#271706', ink2: '#5c3f1d', lit: '#c3201a', onlit: '#fff1e6', rec: '#a80f12', well: '#2c1d10', wink: '#f3dfbd', wink2: '#bda27a', edge: '#5b3c1880', shine: '#fff1d199', sk: '#241304', veil: '#d9b983b0' },
    pal: ['#d8281f', '#e8603c', '#b8332a', '#ee8a5a', '#d14a44', '#f0a878', '#c2452a', '#e0705c'], row: ['#2c1d10', '#332213', '#49331e'] }),
};
/** Couleurs du monde courant, lues par tous les dessins. */
export const W = { id: 'eclipse', ...MONDES.eclipse.css, pal: MONDES.eclipse.pal, row: MONDES.eclipse.row };
export const BASE = ['#ffc94a', '#ff7d5c', '#f06aa8', '#b58bff', '#6fa8ff', '#4fd0d6', '#63d08a', '#c3d64f'];
/** Une piste garde un numéro de couleur : chaque monde le traduit dans sa palette. */
export const teinte = (c) => { const i = BASE.indexOf(c); return i < 0 ? c : W.pal[i]; };
const subs = new Set();
export const onMonde = (f) => subs.add(f);

// ---------- Matière des panneaux ----------
const mats = new Map();
function matiere(id) {
  if (mats.has(id)) return mats.get(id);
  const S = 384, h = new Float32Array(S * S), R = (() => { let a = 7 + id.length * 31; return () => (a = (a * 16807) % 2147483647) / 2147483647; })();
  const grid = (n) => { const g = Float32Array.from({ length: n * n }, R); return (x, y) => { const fx = ((x % n) + n) % n, fy = ((y % n) + n) % n, i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), i1 = (i + 1) % n, j1 = (j + 1) % n; return (g[j * n + i] * (1 - a) + g[j * n + i1] * a) * (1 - b) + (g[j1 * n + i] * (1 - a) + g[j1 * n + i1] * a) * b; }; };
  const a = grid(4), b = grid(8), c = grid(32), d = grid(96), e = grid(192), st = { eclipse: [1, 5], escalier: [1, 1], maree: [1, 3], sillons: [1, 1] }[id];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S, w = a(u * 4, v * 4) - 0.5, w2 = b(u * 8, v * 8) - 0.5, k = id === 'maree' ? 0.25 : id === 'eclipse' ? 0.3 : 0.05;
    const X = u + w * k, Y = v + w2 * k;
    h[y * S + x] = 0.5 * c(X * 32 * st[0], Y * 32 * st[1]) + 0.35 * d(X * 96, Y * 96 * (id === 'eclipse' ? 2 : 1)) + (id === 'maree' ? 0.05 : 0.3) * e(u * 192, v * 192);
  }
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d'), im = g.createImageData(S, S), amp = { eclipse: 150, escalier: 95, maree: 120, sillons: 125 }[id];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const i = y * S + x, l = (h[i] - h[y * S + ((x + 1) % S)] + h[i] - h[((y + 1) % S) * S + x]) * amp, o = i * 4; im.data[o] = im.data[o + 1] = im.data[o + 2] = l > 0 ? 255 : 0; im.data[o + 3] = Math.min({ eclipse: 20, escalier: 30, maree: 24, sillons: 30 }[id], Math.abs(l) * 0.6); }
  g.putImageData(im, 0, 0);
  const url = `url(${cv.toDataURL()})`;
  mats.set(id, url);
  return url;
}
export function setMonde(id) {
  if (!MONDES[id]) id = 'eclipse';
  const m = MONDES[id], r = document.documentElement;
  Object.assign(W, m.css, { id, pal: m.pal, row: m.row });
  for (const [k, v] of Object.entries(m.css)) r.style.setProperty('--' + k, v);
  r.style.setProperty('--mat', matiere(id));
  r.style.colorScheme = m.scheme;
  r.dataset.monde = id;
  prog = null; scene.force = true;
  for (const f of subs) f(id);
}

// ---------- Décors ----------
const HEAD = `#version 300 es
precision highp float;precision highp sampler3D;
out vec4 O;
uniform sampler3D uG; // bruit préparé d'avance
uniform vec4 uR;      // zone à dessiner : x, y, largeur, hauteur
uniform vec4 uV;      // décalage x, y, échelle, vue (0 bandeau, 1 plein écran)
uniform vec4 uA;      // graves, médiums, aigus, lecture
uniform float uT, uP; // temps, position dans la mesure
uniform vec4 uB[12];  // corps : position, rayon
uniform vec4 uC[12];  // couleur, choix
uniform int uN;
#define sat(x) clamp(x,0.,1.)
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float h31(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return textureLod(uG,(i+f+.5)/64.,0.).r;}
float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return textureLod(uG,vec3((i+f+.5)/64.,.5/64.),0.).r;}
float fbm(vec3 p,int o){float a=.5,s=0.;for(int i=0;i<o;i++){s+=a*n3(p);p=p*2.03+vec3(7.1,3.3,1.7);p.xy*=rot(.5);a*=.5;}return s;}
float fb2(vec2 p,int o){float a=.5,s=0.;for(int i=0;i<o;i++){s+=a*n2(p);p=rot(.6)*p*2.03+11.3;a*=.5;}return s;}
vec3 tone(vec3 c){c=max(c,0.);return pow(c*(2.51*c+.03)/(c*(2.43*c+.59)+.14),vec3(1./2.2));}
vec3 lin(vec3 c){return pow(c,vec3(2.2));}
float dot2(vec2 v){return dot(v,v);}
float box(vec3 p,vec3 b){vec3 q=abs(p)-b;return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.);}
float stairs(vec2 p,vec2 wh,float n){vec2 ba=wh*n;float d=min(dot2(p-vec2(clamp(p.x,0.,ba.x),0.)),dot2(p-vec2(ba.x,clamp(p.y,0.,ba.y))));float s=sign(max(-p.y,p.x-ba.x));float dia=length(wh);p=mat2(wh.x,-wh.y,wh.y,wh.x)*p/dia;float id=clamp(round(p.x/dia),0.,n-1.);p.x-=id*dia;p=mat2(wh.x,wh.y,-wh.y,wh.x)*p/dia;float hh=wh.y/2.;p.y-=hh;if(p.y>hh*sign(p.x))s=1.;p=(id<.5||p.x>0.)?p:-p;d=min(d,dot2(p-vec2(0.,clamp(p.y,-hh,hh))));d=min(d,dot2(p-vec2(clamp(p.x,0.,wh.x),hh)));return sqrt(d)*s;}
float ext(float d,float z,float h){vec2 w=vec2(d,abs(z)-h);return min(max(w.x,w.y),0.)+length(max(w,0.));}
vec2 uvp(){vec2 f=gl_FragCoord.xy-uR.xy;return (f-.5*uR.zw)/uR.w*uV.z+uV.xy;}
void cam(vec3 ro,vec3 ta,float f,vec2 p,out vec3 rd){vec3 w=normalize(ta-ro),u=normalize(cross(w,vec3(0,1,0))),v=cross(u,w);rd=normalize(p.x*u+p.y*v+f*w);}
float grain(){return (h21(gl_FragCoord.xy+fract(uT)*61.)-.5)*.022;}
`;
const STONE = `
// Pierre brossée par le vent : bruit étiré et tordu, éclairé en relief.
float veins(vec3 q,float fr){vec3 w=vec3(fbm(q*1.4,4),fbm(q*1.4+5.2,4),fbm(q*1.4+9.7,4))-.47;q+=w*1.15;vec3 s=q*fr;s.y*=3.2;return fbm(s,7);}
vec3 astre(vec3 n,vec3 q,vec3 L,float fr,float bump,float fill){
 float e=.0035;vec3 w=vec3(fbm(q*1.4,4),fbm(q*1.4+5.2,4),fbm(q*1.4+9.7,4))-.47;q+=w*1.15;vec3 s=q*fr*vec3(1,3.2,1);
 float h=fbm(s,7),hx=fbm(s+vec3(e*fr*4.,0,0),7),hy=fbm(s+vec3(0,e*fr*4.,0),7);
 vec3 t=normalize(cross(n,vec3(.1,1,.2))),b=cross(n,t);
 vec3 m=normalize(n-bump*((hx-h)*t+(hy-h)*b)/e*.085);
 float d=max(dot(m,L),0.),g=smoothstep(.12,1.,dot(n,L)),lim=pow(1.-max(n.z,0.),2.5);
 float alb=.05+.62*pow(h,2.2)*1.6+.16*smoothstep(.5,.72,fbm(q*2.6,4));
 return vec3(alb*(d*g*(.5+1.5*lim)+fill));}
`;
const FRAG = {
  eclipse: STONE + `
void main(){
 vec2 p=uvp();float px=uV.z/uR.w;vec3 c=lin(vec3(.112));
 vec2 ax=normalize(vec2(.5,-.866));float br=uA.x*.012,r0=.137+br,R=uV.w>.5?1.62:9.;
 if(uV.w<.5)ax=normalize(vec2(.1,-1.));
 vec2 cA=-ax*(R+r0),cB=ax*(R+r0);float sp=uT*.012;
 float sh=1.;
 for(int k=0;k<2;k++){vec2 o=k==0?cA:cB;vec2 d=(p-o)/R;float l=length(d);if(l<1.+px/R){
  vec3 n=vec3(d,sqrt(max(0.,1.-l*l)));vec3 L=normalize(vec3(k==0?ax:-ax,.12));
  vec3 q=n;q.xz*=rot(k==0?sp:-sp*.8+2.);q.xy*=rot(k==0?-.55:-.5);
  vec3 a=astre(n,q*(uV.w>.5?1.5:7.)+(k==0?0.:4.),L,2.1,1.,.003)*(uV.w>.5?1.:1.5);
  float sh=1.;for(int i=0;i<uN;i++){vec2 dd=p-uB[i].xy;sh*=1.-.75*smoothstep(uB[i].w*2.1,uB[i].w*.8,length(dd-(k==0?-ax:ax)*uB[i].w*.7));}
  float g=smoothstep(r0*2.4,r0*.6,length(p-(k==0?-ax:ax)*r0*.7));
  a*=sh*(1.-.8*g)*(1.+uA.x*.35);
  c=mix(c,a,smoothstep(1.+px/R,1.-px/R,l));}}
 for(int i=-1;i<uN;i++){if(i<0&&uV.w<.5)continue;vec2 o=i<0?vec2(0):uB[i].xy;float r=i<0?r0:uB[i].w;vec2 d=(p-o)/r;float l=length(d);if(l<1.+px/r){
  vec3 n=vec3(d,sqrt(max(0.,1.-l*l)));float fi=float(i);vec3 q=n;float a=uP*6.2831+fi*1.7+uT*.05;q.xy*=rot(-.6);q.xz*=rot(a);
  vec3 L=normalize(vec3(-ax.y*.9,ax.x+.5,.55)),L2=normalize(vec3(ax.y*.9,-.5,.35));
  vec3 s=astre(n,q*1.1+fi*3.1,L,2.4,1.1,.03)+.55*astre(n,q*1.1+fi*3.1,L2,2.4,1.1,.0);
  vec3 t=i<0?vec3(1):lin(uC[i].rgb)*1.25;
  s*=1.9*t;if(i>=0)s+=uC[i].w*pow(1.-n.z,2.5)*t*1.4;
  c=mix(c,s,smoothstep(1.+px/r,1.-px/r,l));}}
 O=vec4(tone(c*(uV.w>.5?.62:.36))+grain(),1);}`,

  escalier: `
float mat;
float hill(vec2 p){return -.05-.03*p.x*p.x*.35+.12*sin(p.x*.8+1.)*.5-.05*p.y;}
float bat(vec3 p){
 float d=1e9;
 d=min(d,ext(stairs(vec2(.98-p.z,p.y+.3),vec2(.16,.143),7.),p.x+1.335,.385));                    // marches de face
 d=min(d,box(p-vec3(-.44,.2,-.32),vec3(.52,.6,.42)));                                                   // mur bas
 d=min(d,ext(stairs(vec2(p.x+.5,p.y-.79),vec2(.145,.1),4.),p.z+.32,.42));                          // petites marches
 d=min(d,box(p-vec3(.285,1.2,.02),vec3(.215,1.56,.62)));                                               // tour
 d=min(d,ext(stairs(vec2(1.62-p.x,p.y-1.3),vec2(.1,.13),11.),p.z+1.15,.3));                         // grand escalier du fond
 d=min(d,box(p-vec3(1.05,.4,-1.15),vec3(.58,.95,.3)));
 float r=box(p-vec3(1.075,.6,-.38),vec3(.575,.97,.45));
 r=min(r,ext(stairs(vec2(p.x-.5,p.y-1.56),vec2(.125,.09),6.),p.z+.38,.45));
 r=min(r,box(p-vec3(1.44,1.7,-.38),vec3(.21,.4,.45)));
 vec2 a=vec2(p.x-1.23,p.y-.72);float ar=a.y>0.?length(a)-.2:abs(a.x)-.2;ar=max(ar,-p.y-.4);
 r=max(r,-ext(ar,p.z-.07,.42));
 return min(d,r)-.006;}
float corps(vec3 p,out int id){float d=1e9;id=-1;for(int i=0;i<uN;i++){float e=length(p-uB[i].xyz)-uB[i].w;if(e<d){d=e;id=i;}}return d;}
float gH(vec2 q){return hill(q)-.3;}
float map(vec3 p){int k;float g=(p.y-gH(p.xz)-.05*n2(p.xz*vec2(26.,9.)))*.7,b=bat(p),c=corps(p,k);mat=0.;float d=g;if(b<d){d=b;mat=1.;}if(c<d){d=c;mat=2.+float(k);}return d;}
float shadow(vec3 o,vec3 l){float t=.02,r=1.;for(int i=0;i<34;i++){float h=map(o+l*t);r=min(r,10.*h/t);t+=clamp(h,.02,.25);if(r<.01||t>5.)break;}return sat(r);}
vec3 nor(vec3 p){vec2 e=vec2(.0015,0);float d=map(p);return normalize(vec3(map(p+e.xyy)-d,map(p+e.yxy)-d,map(p+e.yyx)-d));}
float dens(vec3 p){vec3 q=(p-vec3(-.62,1.72,-.1))/vec3(.98,.5,.55)*(1.-uA.x*.05);q.y=q.y<0.?q.y*1.9:q.y;q.x*=q.x<0.?.85:1.1;float s=1.-length(q);if(s<-.35)return 0.;float n=fbm(p*3.4+vec3(uT*.03,0,uT*.02),5),b=1.-abs(2.*n3(p*7.+uT*.03)-1.);return sat((s*1.15+(n-.5)*1.6+(b-.5)*.22-.12)*4.5);}
vec3 sky(vec3 rd){vec2 q=rd.xy/max(.25,-rd.z);float y=rd.y;vec3 c=mix(lin(vec3(.36,.5,.6)),lin(vec3(.13,.25,.42)),smoothstep(-.02,.5,y));c=mix(lin(vec3(.2,.23,.36)),c,smoothstep(-.12,.13,y));
 float n=fb2(q*vec2(1.6,5.)+vec2(uT*.004,3.),6);float m=smoothstep(.54,.78,n)*smoothstep(-.03,.12,y)*smoothstep(.62,.2,y);float li=fb2(q*vec2(1.6,5.)+vec2(uT*.004-.05,3.12),6);
 return mix(c,mix(lin(vec3(.24,.27,.38)),lin(vec3(.93,.82,.72)),sat((n-li)*5.+.35)),m*.85);}
void main(){
 vec2 p=uvp();vec3 ro=vec3(.35+sin(uT*.05)*.12,.95,6.4),ta=vec3(.02,1.02,0),rd;cam(ro,ta,3.2,p,rd);
 vec3 L=normalize(vec3(-.62,.62,.72)),c=sky(rd);float t=3.6,h;bool hit=false;
 for(int i=0;i<110;i++){h=map(ro+rd*t);if(h<.0012*t){hit=true;break;}t+=h*.9;if(t>16.)break;}
 float T=hit?t:16.;
 if(hit){vec3 q=ro+rd*t;float m=mat;vec3 n=nor(q);
  float sh=shadow(q+n*.006,L);vec3 al;
  if(m<.5){float g=n2(q.xz*vec2(34.,8.)),g2=n2(q.xz*vec2(70.,20.)+q.y*30.);al=mix(lin(vec3(.35,.13,.1)),lin(vec3(.86,.56,.44)),g*.55+g2*.45*g);al*=.55+.6*fb2(q.xz*2.5,3);n=normalize(n+vec3(g-.5,.6,g2-.5)*.9);}
  else if(m<1.5){float e=.004;float b0=fbm(q*22.,4),b1=fbm(q*22.+vec3(e*60.,0,0),4),b2=fbm(q*22.+vec3(0,e*60.,0),4);n=normalize(n-.35*vec3(b1-b0,b2-b0,0));al=lin(vec3(.75,.56,.51))*(.8+.28*fbm(q*3.,3));}
  else{int k=int(m-1.5);al=lin(uC[k].rgb);n=normalize(n+.05*(fbm(q*30.,3)-.5));}
  float d=max(dot(n,L),0.)*sh,ao=sat(.45+.55*map(q+n*.16)/.16);
  vec3 a=al*(d*lin(vec3(1.,.9,.82))*1.75+ao*lin(vec3(.36,.38,.52))*(.7+.5*n.y));
  vec3 cq=q-vec3(-.62,1.72,-.1);a+=al*lin(vec3(.75,.2,.28))*.5/(1.+dot(cq,cq)*3.)*sat(dot(n,normalize(-cq))+.4);
  if(m>1.5){int k=int(m-1.5);a+=al*uC[k].w*.9*pow(1.-max(dot(n,-rd),0.),2.);a+=.35*pow(max(dot(reflect(rd,n),L),0.),24.)*sh;}
  c=mix(a,c,smoothstep(9.,16.,t)*.5);}
 // Nuage
 vec3 ce=vec3(-.62,1.72,-.1);float b=dot(ro-ce,rd),q=dot(ro-ce,ro-ce)-1.8,di=b*b-q;
 if(di>0.){float s=sqrt(di),t0=max(0.,-b-s),t1=min(T,-b+s),st=(t1-t0)/40.;float tr=1.;vec3 ac=vec3(0);t0+=st*h21(gl_FragCoord.xy+fract(uT)*7.);
  if(t1>t0)for(int i=0;i<40;i++){vec3 x=ro+rd*(t0+st*float(i));float d=dens(x);if(d>.01){float l=exp(-(dens(x+L*.1)+dens(x+L*.24))*1.25);float a=1.-exp(-d*st*17.);vec3 k=mix(lin(vec3(.27,.07,.14)),lin(vec3(.78,.33,.39)),l)*(.95+uA.x*.7+uA.y*.3);ac+=tr*a*k;tr*=1.-a;if(tr<.02)break;}}
  c=c*tr+ac;}
 vec2 v=p*vec2(.45,.8);c*=1.-.32*dot(v,v)*uV.w;
 O=vec4(tone(c*.74)+grain(),1);}`,

  maree: `
float wave(vec2 p,int o){float t=uT*.35,h=.42*exp(-dot((p-vec2(-.6,-5.5))*vec2(.32,.42),(p-vec2(-.6,-5.5))*vec2(.32,.42)))+.16*exp(-dot((p-vec2(5.,-4.))*vec2(.4,.5),(p-vec2(5.,-4.))*vec2(.4,.5)));
 h+=.05*sin(p.x*1.1+t*1.3+sin(p.y*.9))+.04*sin(p.y*1.7-t+p.x*.6);float a=.055*(1.+uA.x*.6);vec2 q=p*1.7;for(int i=0;i<o;i++){float n=n2(q+vec2(t*.6,-t*.4));h+=a*(1.-abs(2.*n-1.));q=rot(.9)*q*1.95+3.;a*=.46;}return h*.85-.12;}
float bloc(vec3 p){p-=vec3(.03,0,.55);p.xz*=rot(.32);p.y+=.35;float d=ext(stairs(vec2(.62-p.z,p.y),vec2(.31,.3),4.),p.x,.52);d=max(d,-(p.z+.62));return d-.008;}
float corps(vec3 p,out int id){float d=1e9;id=-1;for(int i=0;i<uN;i++){float e=length(p-uB[i].xyz)-uB[i].w;if(e<d){d=e;id=i;}}return d;}
const vec3 CE=vec3(.05,1.95,.2);
float dens(vec3 p){vec3 q=(p-CE)/vec3(.95,.42,.55)*(1.-uA.x*.06);q.y=q.y<0.?q.y*1.4:q.y*1.05;float s=1.-length(q);if(s<-.3)return 0.;float n=fbm(p*3.+vec3(uT*.04,0,0),6),b=1.-abs(2.*n3(p*6.5+uT*.04)-1.);return sat((s+(n-.5)*2.1+(b-.5)*.25-.16)*4.);}
vec3 sky(vec3 rd){float y=rd.y;vec3 c=mix(lin(vec3(.47,.48,.51)),lin(vec3(.17,.25,.36)),smoothstep(-.02,.42,y));return mix(c,lin(vec3(.52,.5,.5)),.35*smoothstep(-.2,.7,rd.x)*smoothstep(.4,0.,y));}
vec3 glow(vec3 ro,vec3 rd){vec3 o=ro-CE;float b=dot(o,rd);vec3 q=(o-rd*min(b,0.))/vec3(1.,.55,.7);return lin(vec3(1.,.62,.28))*exp(-dot(q,q)*2.4)*step(b,0.);}
float sh(vec3 o,vec3 l){float t=.03,r=1.;for(int i=0;i<18;i++){float h=bloc(o+l*t);r=min(r,8.*h/t);t+=clamp(h,.03,.3);if(r<.01||t>3.)break;}return sat(r);}
void main(){
 vec2 p=uvp();vec3 ro=vec3(sin(uT*.06)*.12,1.02,6.2),ta=vec3(.04,.98,0),rd;cam(ro,ta,2.9,p,rd);
 vec3 c=sky(rd),L=normalize(vec3(-.45,.75,.65));float t=1.2;int hit=0,k=-1;
 for(int i=0;i<140;i++){vec3 q=ro+rd*t;int kk;float w=(q.y-wave(q.xz,3))*.62,b=bloc(q),s=corps(q,kk);float d=min(w,min(b,s));if(d<.0012*t){hit=d==w?1:d==b?2:3;k=kk;break;}t+=d;if(t>26.)break;}
 float T=hit>0?t:26.;
 if(hit==1){vec3 q=ro+rd*t;float e=.0025*t;float h=wave(q.xz,7);vec3 n=normalize(vec3(h-wave(q.xz+vec2(e,0),7),e,h-wave(q.xz+vec2(0,e),7)));
  vec3 r=reflect(rd,n);r.y=abs(r.y);float f=.03+.97*pow(1.-max(dot(n,-rd),0.),5.);vec3 rc=sky(r)*.8+glow(q,r)*1.1;
  float tt=.02;for(int i=0;i<26;i++){float d=bloc(q+r*tt);if(d<.006){rc=lin(vec3(.85,.45,.18))*.75;break;}tt+=d;if(tt>3.)break;}
  vec3 a=lin(vec3(.07,.115,.17))*(.55+.6*max(dot(n,L),0.));a+=lin(vec3(.95,.5,.2))*.16*exp(-dot(q.xz-vec2(0,.9),q.xz-vec2(0,.9))*.7)*max(n.y,0.)*(1.+uA.x);
  for(int i=0;i<uN;i++){vec2 d=q.xz-uB[i].xz;a+=lin(uC[i].rgb)*.3*exp(-dot(d,d)/(uB[i].w*uB[i].w)*1.6);}
  c=mix(a+rc*f+pow(max(dot(r,L),0.),60.)*.25,sky(vec3(rd.x,.0,rd.z)),smoothstep(9.,26.,t));}
 if(hit>=2){vec3 q=ro+rd*t;vec2 e=vec2(.002,0);vec3 n,al;
  if(hit==2){float d=bloc(q);n=normalize(vec3(bloc(q+e.xyy)-d,bloc(q+e.yxy)-d,bloc(q+e.yyx)-d));float b0=fbm(q*15.,5),b1=fbm(q*15.+vec3(.12,0,0),5),b2=fbm(q*15.+vec3(0,.12,0),5);n=normalize(n-2.2*vec3(b1-b0,b2-b0,0));al=lin(vec3(.74,.43,.22))*(.3+1.1*b0);al*=mix(.35,1.,smoothstep(-.05,.12,q.y-wave(q.xz,3)));}
  else{n=normalize(q-uB[k].xyz);float b0=fbm(q*20.,4);al=lin(uC[k].rgb)*(.7+.5*b0);n=normalize(n+.25*(b0-.45));al*=mix(.4,1.,smoothstep(-.02,.08,q.y-wave(q.xz,3)));}
  float d=max(dot(n,L),0.)*(hit==2?sh(q+n*.01,L):1.);vec3 g=normalize(CE-q);float gd=dot(CE-q,CE-q);
  c=al*(d*lin(vec3(1.,.93,.86))*1.5+lin(vec3(.33,.42,.55))*(.55+.35*n.y)+lin(vec3(1.,.62,.3))*(1.6+uA.x*1.5)*sat(dot(n,g)*.7+.3)/(1.+gd));
  if(hit==3)c+=al*uC[k].w*1.2*pow(1.-max(dot(n,-rd),0.),2.);}
 float b=dot(ro-CE,rd),q=dot(ro-CE,ro-CE)-1.5,di=b*b-q;
 c+=glow(ro,rd)*(.1+uA.x*.12);
 if(di>0.){float s=sqrt(di),t0=max(0.,-b-s),t1=min(T,-b+s),st=(t1-t0)/44.;float tr=1.;vec3 ac=vec3(0);t0+=st*h21(gl_FragCoord.xy+fract(uT)*7.);
  if(t1>t0)for(int i=0;i<44;i++){vec3 x=ro+rd*(t0+st*float(i));float d=dens(x);if(d>.01){float l=exp(-(dens(x+vec3(.02,.1,.05))+dens(x+vec3(.05,.26,.12)))*1.1);float a=1.-exp(-d*st*18.);vec3 k=mix(lin(vec3(.72,.27,.08)),lin(vec3(1.,.8,.52)),l*l)*(.74+uA.x*1.1+uA.y*.4);ac+=tr*a*k;tr*=1.-a;if(tr<.02)break;}}
  c=c*tr+ac;}
 vec2 v=p*vec2(.4,.7);c*=1.-.25*dot(v,v)*uV.w;O=vec4(tone(c*.8)+grain(),1);}`,

  sillons: `
const float PAS=.74;
float prof(float r){float k=r/PAS,f=fract(k),i=floor(k);if(r<.62)return -.16*cos(min(r/.62,1.)*3.14159)*.5-.109;float w=smoothstep(0.,.72,f)*smoothstep(1.,.76,f);return .2*w+.028*k-.2;}
float haut(vec2 p,int o){float r=length(p);float h=prof(r+.02*(n2(p*3.)-.5));h+=.014*sin(r*16.-uT*5.)*uA.x*exp(-r*.35);h+=.02*(fb2(p*5.,2)-.5);if(o>2)h+=.02*(fb2(p*19.,o)-.5);return h;}
float bille(vec3 p,int i,out vec3 lp){vec4 b=uB[i];p-=b.xyz;float a=atan(b.z,b.x);p.xz*=rot(-a);p.zy*=rot(b.x*0.+uP*6.2831+float(i)*1.3+uT*.1);p.xy*=rot(.5+float(i));lp=p/b.w;float l=length(p);if(l>b.w*1.6)return l-b.w*1.25;float lat=lp.y/max(l/b.w,.01);float rb=.075*cos(lat*13.+sin(atan(lp.z,lp.x))*1.2);float d=l-b.w*(1.-.04+rb);d=max(d,-(length(p.xz)-b.w*.33));return d*.62;}
float corps(vec3 p,out int id){float d=1e9;id=-1;vec3 l;for(int i=0;i<uN;i++){float e=bille(p,i,l);if(e<d){d=e;id=i;}}return d;}
float map(vec3 p,out int k){float g=(p.y-haut(p.xz,2))*.62,b=corps(p,k);if(g<b){k=-1;return g;}return b;}
float shadow(vec3 o,vec3 l){float t=.03,r=1.;int k;for(int i=0;i<40;i++){float h=map(o+l*t,k);r=min(r,9.*h/t);t+=clamp(h,.02,.2);if(r<.01||t>3.)break;}return sat(r);}
void main(){
 vec2 p=uvp();vec3 ro=vec3(0,5.6,4.6),ta=vec3(0,0,.12),rd;cam(ro,ta,2.9,p,rd);rd.xz*=1.;
 float t=4.4;int k=-1;bool hit=false;for(int i=0;i<100;i++){float d=map(ro+rd*t,k);if(d<.0012){hit=true;break;}t+=d;if(t>16.)break;}
 vec3 q=ro+rd*t,L=normalize(vec3(-.75,.62,-.42)),n,al;vec3 c;
 if(k<0){float e=.009,h=haut(q.xz,6);n=normalize(vec3(h-haut(q.xz+vec2(e,0),6),e,h-haut(q.xz+vec2(0,e),6)));float f=fb2(q.xz*2.2,5);al=mix(lin(vec3(.56,.44,.3)),lin(vec3(.78,.65,.47)),f*1.2);
  float gl=smoothstep(.8,.86,n2(q.xz*30.)*.55+n2(q.xz*4.)*.5);al=mix(al,vec3(1.),gl*.4);}
 else{vec2 e=vec2(.0018,0);vec3 l;float d=bille(q,k,l);n=normalize(vec3(bille(q+e.xyy,k,l)-d,bille(q+e.yxy,k,l)-d,bille(q+e.yyx,k,l)-d));al=lin(uC[k].rgb);}
 float s=shadow(q+n*.012,L),d=max(dot(n,L),0.)*s;int kk;float ao=sat(.4+.6*map(q+n*.14,kk)/(.14*.62));
 c=al*(d*lin(vec3(1.,.92,.82))*1.5+ao*lin(vec3(.52,.46,.42))*(.5+.35*n.y));
 if(k>=0){float f=pow(1.-max(dot(n,-rd),0.),4.);c+=(.5*pow(max(dot(reflect(rd,n),L),0.),26.)*s+f*.12);c+=al*uC[k].w*.8;}
 else for(int i=0;i<uN;i++){vec3 v=uB[i].xyz-q;c+=al*lin(uC[i].rgb)*.35*sat(dot(n,normalize(v)))*uB[i].w*uB[i].w/dot(v,v);}
 vec2 v=p*vec2(.4,.7);c*=1.-.22*dot(v,v)*uV.w;
 O=vec4(tone(c*.86)+grain(),1);}`,

  // La bille de lecture, posée sur le bandeau du studio.
  bille: STONE + `
void main(){vec2 p=uvp();float px=uV.z/uR.w,r=.8+uA.x*.05;vec2 d=p/r;float l=length(d);if(l>1.16){O=vec4(0);return;}
 vec3 n=vec3(d,sqrt(max(0.,1.-l*l)));float a=uP*6.2831;vec3 q=n,c;int m=int(uC[0].w);vec3 L=normalize(vec3(-.55,.7,.55));
 if(m==3||m==4){float f=1.;vec2 dd=d;q.xy*=rot(.5);q.yz*=rot(a);float lat=q.y;float rb=cos(lat*13.+sin(atan(q.z,q.x))*1.2);vec3 t=normalize(vec3(-q.y*q.x,1.-q.y*q.y,-q.y*q.z)+1e-4);t.yz*=rot(-a);t.xy*=rot(-.5);n=normalize(n+t*.55*sin(lat*13.+sin(atan(q.z,q.x))*1.2));
  float ho=smoothstep(.36,.3,length(q.xz))*step(0.,1.);c=lin(uC[0].rgb)*(max(dot(n,L),0.)*2.3+.28+.12*rb);c*=mix(1.,.06,ho);c+=.55*pow(max(dot(reflect(vec3(0,0,-1),n),L),0.),22.)*(1.-ho);}
 else{q.xy*=rot(-.6);q.xz*=rot(a);c=(astre(n,q*1.1,L,2.4,1.,.12)*2.+.9*astre(n,q*1.1,normalize(vec3(.8,-.5,.3)),2.4,1.1,0.))*1.5*lin(uC[0].rgb);}
 if(m==2)c+=lin(vec3(1.,.55,.2))*.35*(.4+uA.x)*pow(1.-n.z,1.4);
 float al=smoothstep(1.+px*2./r,1.-px*2./r,l);O=vec4(tone(c*1.15)*al,al);}`,
};

// ---------- Moteur graphique ----------
let gl = null, cv = null, prog = null, orb = null, vao = null, cost = 0, scale = 1, last = 0, nf = 0, t0 = performance.now(), phase = 0;
const cache = new Map();
export const scene = { vue: 'bandeau', bodies: [], strip: null, orb: null, orbRec: false, A: [0, 0, 0, 0], off: false, lost: false, force: false };
function build(id) {
  const k = id;
  if (cache.has(k)) return cache.get(k);
  const sh = (ty, src) => { const s = gl.createShader(ty); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const p = gl.createProgram(), f = sh(gl.FRAGMENT_SHADER, HEAD + FRAG[id]);
  gl.attachShader(p, sh(gl.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}'));
  gl.attachShader(p, f);
  gl.linkProgram(p);
  const o = { p, f, u: null, ok: null };
  cache.set(k, o);
  return o;
}
const ext = () => gl.getExtension('KHR_parallel_shader_compile');
/** Le bruit commun à tous les décors, dans une texture : la compilation prend bien moins longtemps. */
function bruit() {
  const n = 64, d = new Float32Array(n ** 3); let a = 4242;
  for (let i = 0; i < d.length; i++) { a = (a * 48271) % 2147483647; d[i] = a / 2147483647; }
  gl.bindTexture(gl.TEXTURE_3D, gl.createTexture());
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.R16F, n, n, n, 0, gl.RED, gl.FLOAT, d);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
}
/** Prêt ? La compilation se fait en arrière-plan, sans figer la page. */
function ready(o) {
  if (o.ok !== null) return o.ok;
  const e = ext();
  if (e && !gl.getProgramParameter(o.p, e.COMPLETION_STATUS_KHR)) return false;
  o.ok = gl.getProgramParameter(o.p, gl.LINK_STATUS);
  if (!o.ok) { console.error(`décor : ${gl.getShaderInfoLog(o.f) || gl.getProgramInfoLog(o.p)}`); return false; }
  o.u = Object.fromEntries(['uR', 'uV', 'uA', 'uT', 'uP', 'uB', 'uC', 'uN'].map((n) => [n, gl.getUniformLocation(o.p, n)]));
  return true;
}
export function initScene(canvas) {
  cv = canvas;
  gl = cv.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: 'high-performance' });
  if (!gl) { document.documentElement.classList.add('nogl'); return false; }
  vao = gl.createVertexArray(); bruit();
  cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); scene.lost = true; });
  cv.addEventListener('webglcontextrestored', () => { cache.clear(); prog = orb = null; vao = gl.createVertexArray(); bruit(); scene.lost = false; scene.force = true; });
  return true;
}
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

/** Où se tient chaque piste dans le monde. Même géométrie que le décor, pour poser les étiquettes. */
export function placer(id, i, n, ph, lv) {
  if (id === 'eclipse') {
    const side = i % 2 ? -1 : 1, k = Math.floor(i / 2), R = 1.62, pas = Math.min(0.32, 0.72 / Math.ceil(n / 2)), s = side * (0.17 + pas * 0.45 + k * pas), fitR = Math.sqrt((R + 0.137) ** 2 + s * s) - R, r = Math.min(fitR * 0.86, 0.095 + 0.02 * k, pas * 0.42) * (1 + lv * 0.22);
    const w = Math.sin(performance.now() / 2600 + i * 1.9) * (fitR - r) * 0.5;
    return [0.866 * s + 0.5 * w, 0.5 * s - 0.866 * w, 0, r];
  }
  if (id === 'escalier') {
    const S = [[-1.34, 0.7, 0.04], [0.285, 2.76, 0.3], [-0.1, 1.11, 0.05], [1.44, 2.1, -0.2], [-1.34, 0.13, 0.62], [1.23, -0.32, 0.38], [2.15, -0.42, 0.9], [-0.72, 0.8, 0], [-0.5, -0.33, 1.1], [0.62, -0.36, 1.15], [0.82, 1.83, -0.15], [-2.05, -0.4, 0.8]][i % 12], r = [0.13, 0.16, 0.1, 0.14, 0.09, 0.13, 0.09, 0.1, 0.16, 0.13, 0.17, 0.14][i % 12];
    return [S[0], S[1] + r + lv * 0.32, S[2], r];
  }
  if (id === 'maree') {
    const [x, z] = [[-1.75, 1.3], [1.8, 1.1], [-2.75, 0.2], [2.7, -0.1], [-1, 2.3], [1.15, 2.3], [-1.6, -0.6], [1.7, -0.9], [-2.3, 2.2], [2.3, 2.3], [0.1, 2.7], [-3.6, -0.8]][i % 12], r = 0.15 + (i % 4) * 0.018, t = performance.now() / 1000;
    return [x, 0.07 + Math.sin(t * 0.9 + i * 1.3) * 0.045 + lv * 0.38, z, r];
  }
  const ring = 1 + (i % 3), PAS = 0.74, r = 0.2, R = (ring + 0.16) * PAS + 0.04, k = Math.floor(i / 3), m = Math.max(1, Math.ceil((n - ring + 1) / 3)), a = (k / m + ph / ring) * Math.PI * 2 + ring * ring * 1.9;
  return [Math.cos(a) * R, (0.028 * R) / PAS - 0.2 + r * 0.98 + lv * 0.3, Math.sin(a) * R, r];
}
const CAM = { escalier: { ro: (t) => [0.35 + Math.sin(t * 0.05) * 0.12, 0.95, 6.4], ta: [0.02, 1.02, 0], f: 3.2 }, maree: { ro: (t) => [Math.sin(t * 0.06) * 0.12, 1.02, 6.2], ta: [0.04, 0.98, 0], f: 2.9 }, sillons: { ro: () => [0, 5.6, 4.6], ta: [0, 0, 0.12], f: 2.9 } };
/** Cadrage de la vue plein écran : le décor garde sa composition sur écran large ou haut. */
export const cadre = (id, w, h) => { const wide = w / h, z = { eclipse: 1.75, escalier: 2.75, maree: 2.2, sillons: 2.35 }[id]; return [id === 'escalier' ? 0.24 : 0, { eclipse: 0, escalier: 0.12, maree: -0.14, sillons: -0.1 }[id], wide < 1.1 ? z * (1.1 / wide) * 0.8 : z]; };
export function projeter(id, b, w, h) {
  const [ox, oy, z] = cadre(id, w, h);
  let x, y, r;
  if (id === 'eclipse') [x, y, r] = [b[0], b[1], b[3]];
  else {
    const c = CAM[id], ro = c.ro(time()), sub = (a, q) => a.map((v, i) => v - q[i]), nm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); }, cr = (a, q) => [a[1] * q[2] - a[2] * q[1], a[2] * q[0] - a[0] * q[2], a[0] * q[1] - a[1] * q[0]], dt = (a, q) => a[0] * q[0] + a[1] * q[1] + a[2] * q[2];
    const f = nm(sub(c.ta, ro)), u = nm(cr(f, [0, 1, 0])), v = cr(u, f), d = sub(b.slice(0, 3), ro), zz = dt(d, f);
    x = (dt(d, u) / zz) * c.f; y = (dt(d, v) / zz) * c.f; r = (b[3] / zz) * c.f;
  }
  return [w / 2 + ((x - ox) / z) * h, h / 2 - ((y - oy) / z) * h, (r / z) * h];
}
const time = () => (performance.now() - t0) / 1000;
function pass(o, rect, view, extra = {}) {
  const [x, y, w, h] = rect.map(Math.round);
  gl.useProgram(o.p);
  gl.viewport(x, y, w, h); gl.scissor(x, y, w, h);
  gl.uniform4f(o.u.uR, x, y, w, h); gl.uniform4f(o.u.uV, ...view); gl.uniform4f(o.u.uA, ...scene.A); gl.uniform1f(o.u.uT, time()); gl.uniform1f(o.u.uP, extra.phase ?? phase);
  const B = extra.b || [], n = Math.min(12, B.length);
  gl.uniform1i(o.u.uN, n);
  if (o.u.uB) gl.uniform4fv(o.u.uB, new Float32Array(48).map((_, i) => B[i >> 2]?.p[i & 3] ?? 0));
  if (o.u.uC) gl.uniform4fv(o.u.uC, new Float32Array(48).map((_, i) => { const q = extra.c?.[i >> 2] ?? B[i >> 2]?.c; return q ? q[i & 3] : 0; }));
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}
/** Une image. Le décor s'allège tout seul si la carte graphique peine : la musique passe avant. */
export function drawScene(now, ph, playing) {
  if (!gl || scene.lost || document.hidden) return;
  const full = scene.vue !== 'bandeau', still = matchMedia('(prefers-reduced-motion: reduce)').matches && !playing;
  const gap = Math.max(still ? 900 : playing || full ? 24 : 60, cost * 2.6);
  if (!scene.force && (scene.off || now - last < gap)) return;
  prog ??= build(W.id); orb ??= build('bille');
  if (!ready(prog)) return;
  if (scene.force) scene.force = false;
  last = now; phase = ph;
  const d = Math.min(1.5, devicePixelRatio || 1) * (full ? scale : 1), w = Math.round(innerWidth * d), h = Math.round(innerHeight * d);
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const a = performance.now();
  gl.bindVertexArray(vao);
  gl.enable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
  if (full) { const c = cadre(W.id, w, h); pass(prog, [0, 0, w, h], [...c, 1], { b: scene.bodies }); cv.classList.add('ok'); }
  else {
    gl.disable(gl.SCISSOR_TEST); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.SCISSOR_TEST);
    const r = scene.strip?.getBoundingClientRect();
    if (r?.width) { const v = { eclipse: [0, 0, 0.62, 0], escalier: [3.5, 0.24, 1.5, 0], maree: [3.7, 0.08, 1.7, 0], sillons: [0, 0.05, 1.05, 0] }[W.id]; pass(prog, [r.left * d, h - r.bottom * d, r.width * d, r.height * d], v); cv.classList.add('ok'); }
  }
  if (scene.orb?.offsetParent && !document.body.classList.contains('chez')) {
    const q = scene.orb?.getBoundingClientRect();
    if (!ready(orb)) scene.force = true; else if (q.width) { document.documentElement.classList.add('gl3d'); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); const m = scene.orbRec ? 4 : { eclipse: 0, escalier: 1, maree: 2, sillons: 3 }[W.id], col = scene.orbRec ? [0.86, 0.1, 0.07] : { eclipse: [1, 1, 1], escalier: [0.86, 0.88, 0.62], maree: [1, 0.72, 0.42], sillons: [0.85, 0.13, 0.09] }[W.id]; pass(orb, [q.left * d, h - q.bottom * d, q.width * d, q.height * d], [0, 0, 2, 0], { c: [[...col, m]] }); }
  }
  // Mesure vraie du temps de calcul, de temps en temps.
  if (++nf % 24 === 3) {
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    cost = performance.now() - a;
    if (full) { if (cost > 14 && scale > 0.35) scale = Math.max(0.35, scale * 0.8); else if (cost < 5 && scale < 1) scale = Math.min(1, scale * 1.15); }
  }
}
/** Aperçu d'un monde dans un petit dessin à part. */
export async function vignette(id, c, bodies = []) {
  if (!gl) return;
  const o = build(id);
  for (let i = 0; !ready(o); i++) { if (o.ok === false || i > 400 || scene.lost) return; await new Promise((r) => setTimeout(r, 50)); }
  const w = Math.min(c.width, cv.width), h = Math.min(c.height, cv.height), A = scene.A;
  scene.A = [0, 0, 0, 0];
  gl.bindVertexArray(vao); gl.enable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
  pass(o, [0, 0, w, h], [...cadre(id, w, h), 1], { b: bodies });
  c.getContext('2d').drawImage(cv, 0, cv.height - h, w, h, 0, 0, c.width, c.height);
  scene.A = A; scene.force = true; drawScene(performance.now(), phase, false);
}
export const mesure = () => ({ cost, scale, ready: prog?.ok === true });
/** Bille éclairée, pour les coups de batterie et les poignées. */
const sprites = new Map();
export function bille(g, x, y, r, col, a = 1) {
  if (r < 0.8) return;
  const q = Math.max(2, Math.round(r * 2)), k = W.id + col + q;
  if (!sprites.has(k)) {
    if (sprites.size > 500) sprites.clear();
    const c = document.createElement('canvas'), R = q; c.width = c.height = R * 2 + 4;
    const h = c.getContext('2d'), m = R + 2, z = h.createRadialGradient(m - R * 0.38, m - R * 0.42, R * 0.05, m, m, R);
    const [cr, cg, cb] = rgb(col).map((v) => v * 255), mix = (t, n) => 'rgb(' + [cr, cg, cb].map((v) => Math.round(v + (n - v) * t)).join() + ')';
    z.addColorStop(0, mix(0.55, 255)); z.addColorStop(0.35, mix(0.08, 255)); z.addColorStop(0.75, mix(0.35, 0)); z.addColorStop(1, mix(0.68, 0));
    h.beginPath(); h.arc(m, m, R, 0, 7); h.fillStyle = z; h.fill(); h.clip();
    if (W.id === 'sillons' && R > 8) { h.lineWidth = R * 0.12; h.strokeStyle = 'rgba(0,0,0,.28)'; for (let i = -2; i <= 2; i++) { h.beginPath(); h.ellipse(m, m + i * R * 0.42, R * 1.02, R * 0.2, -0.45, 0, Math.PI); h.stroke(); } }
    if (W.id === 'eclipse' && R > 8) for (let i = 0; i < 26; i++) { h.fillStyle = i % 2 ? 'rgba(0,0,0,.13)' : 'rgba(255,255,255,.1)'; const an = i * 2.4, d = R * Math.sqrt(i / 26); h.beginPath(); h.ellipse(m + Math.cos(an) * d, m + Math.sin(an) * d, R * 0.2, R * 0.08, an * 1.7, 0, 7); h.fill(); }
    sprites.set(k, c);
  }
  const s = sprites.get(k), w = r * 2 * (s.width / (q * 2)), o = g.globalAlpha;
  g.globalAlpha = o * a; g.drawImage(s, x - w / 2, y - w / 2, w, w); g.globalAlpha = o;
}
const lum = (c) => { const [r, v, b] = rgb(c); return 0.3 * r + 0.59 * v + 0.11 * b; };
export const encre = (c) => (lum(c) > 0.42 ? '#15100d' : '#fff6ee');
/** Pierre de couleur : dégradé vertical d'un clip ou d'une note. */
const grads = new Map();
export function pierre(g, col, y, h) {
  const k = col + Math.round(y) + '|' + Math.round(h);
  if (grads.size > 400) grads.clear();
  if (!grads.has(k)) { const z = g.createLinearGradient(0, y, 0, y + h), [r, v, b] = rgb(col).map((q) => q * 255), f = (t, n) => 'rgb(' + [r, v, b].map((q) => Math.round(q + (n - q) * t)).join() + ')'; z.addColorStop(0, f(0.2, 255)); z.addColorStop(0.12, f(0, 0)); z.addColorStop(0.8, f(0.12, 0)); z.addColorStop(1, f(0.34, 0)); grads.set(k, z); }
  return grads.get(k);
}
export { rgb };
