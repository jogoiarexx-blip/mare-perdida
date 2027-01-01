import * as THREE from 'three';
import {combine} from './DetailGeometry';
import type {AnimalKind} from '../ai/IslandFauna';
import type {PredatorKind} from '../ai/DivePredators';

type Point=[number,number,number];
type Ring=[number,number,number,number?];
type Motion=(x:number,y:number,z:number)=>Point;

// Uma malha por animal. Os padrões ficam nos vértices, sem texturas externas.
function paint(g:THREE.BufferGeometry,hex:number){
  const count=g.getAttribute('position').count,data=new Float32Array(count*3),c=new THREE.Color(hex);
  for(let i=0;i<count;i++)c.toArray(data,3*i);
  return g.setAttribute('color',new THREE.BufferAttribute(data,3));
}
function oval(hex:number,x:number,y:number,z:number,w:number,h:number,d:number,segments=6,rings=4){
  return paint(new THREE.SphereGeometry(1,segments,rings).scale(w,h,d).translate(x,y,z),hex);
}
function dot(hex:number,x:number,y:number,z:number,size:number){
  return paint(new THREE.OctahedronGeometry(size),hex).translate(x,y,z);
}
function box(hex:number,x:number,y:number,z:number,w:number,h:number,d:number){
  return paint(new THREE.BoxGeometry(w,h,d).translate(x,y,z),hex);
}
// Nadadeira triangular com duas faces e espessura no centro.
function fin(hex:number,a:Point,b:Point,c:Point){
  const u=new THREE.Vector3(...a),v=new THREE.Vector3(...b),w=new THREE.Vector3(...c);
  const n=v.clone().sub(u).cross(w.clone().sub(u)).normalize().multiplyScalar(.012);
  const center=u.clone().add(v).add(w).multiplyScalar(1/3);
  const g=new THREE.BufferGeometry().setFromPoints([u,v,w,center.clone().add(n),center.sub(n)]);
  g.setIndex([0,1,3,1,2,3,2,0,3,1,0,4,2,1,4,0,2,4]);
  g.computeVertexNormals();
  return paint(g,hex);
}

// Secções elípticas da cauda ao focinho, dorso escuro e ventre claro.
function hull(profile:Ring[],sides:number,top:number,flank:number,belly:number,bands:Record<number,number>={}){
  const position:number[]=[],colors:number[]=[],indices:number[]=[];
  const back=new THREE.Color(top),middle=new THREE.Color(flank),light=new THREE.Color(belly);
  for(let i=0;i<profile.length;i++){
    const [z,w,h,y=0]=profile[i];
    for(let j=0;j<sides;j++){
      const a=j*2*Math.PI/sides,t=Math.sin(a);
      position.push(Math.cos(a)*w,t*h+y,z);
      const color=bands[i]!==undefined?new THREE.Color(bands[i]):middle.clone().lerp(t>0?back:light,Math.abs(t));
      colors.push(color.r,color.g,color.b);
      if(i>0){
        const k=(i-1)*sides+j,l=(i-1)*sides+(j+1)%sides;
        indices.push(k,l,k+sides,l,l+sides,k+sides);
      }
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(position,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  g.setIndex(indices);g.computeVertexNormals();return g;
}

// Deslocamentos pré-calculados. Em cada quadro só mudam os pesos da animação.
function rig(parts:THREE.BufferGeometry[],motion:Motion){
  for(const part of parts)part.deleteAttribute('uv');
  const g=combine(parts),p=g.getAttribute('position'),d=new Float32Array(p.count*3);
  for(let i=0;i<p.count;i++)d.set(motion(p.getX(i),p.getY(i),p.getZ(i)),3*i);
  g.morphTargetsRelative=true;
  g.morphAttributes.position=[new THREE.BufferAttribute(d,3)];
  g.computeBoundingSphere();return g;
}
export function pose(mesh:THREE.Mesh,value:number){
  if(mesh.morphTargetInfluences)mesh.morphTargetInfluences[0]=value;
}

const black=0x101c29,white=0xffedc4;
const schools=[
  [0x17495e,0x58b8c5,0xe9f7ed,0xf1c951],
  [0xb43614,0xff8523,0xffd696,0xd83d16],
  [0x151f49,0x2670ce,0x7ad8ed,0xffd038]
];
export function shoalFish(type=0){
  const [top,flank,belly,tail]=schools[type];
  const scale=type===0?.78:type===1?1.36:1.1;
  const bands:Record<number,number>=type===1?{2:0xffefbe,4:0xffefbe}:type===2?{3:0x153164}:{};
  const parts=[
    hull([[-.25,0,0],[-.19,.022,.03],[-.11,.05,.077],[0,.065,.102],[.09,.052,.087],[.16,.038,.059],[.24,0,0]],6,top,flank,belly,bands),
    fin(tail,[0,0,-.17],[0,.106,-.34],[0,-.01,-.285]),
    fin(tail,[0,0,-.17],[0,-.106,-.34],[0,.01,-.285]),
    fin(top,[0,.059,-.135],[0,.145,-.07],[0,.07,.10])
  ];
  for(const s of [-1,1]){
    parts.push(dot(black,s*.038,.019,.151,.019),
      fin(tail,[s*.05,.005,.065],[s*.105,-.052,-.061],[s*.052,-.03,.025]));
  }
  const g=rig(parts,(x,_y,z)=>[.77*Math.max(0,-z-.05)**1.45,0,-Math.abs(x)*.03]);
  return g.scale(type===0?.85:1,scale,type===0?1.18:.95);
}

export function hunter(kind:PredatorKind,low:boolean){
  const parts:THREE.BufferGeometry[]=[];
  if(kind==='agua_viva'){
    const n=low?4:8;
    parts.push(oval(0xc989e9,0,.18,0,.37,.24,.37,low?6:10,low?3:5),
      oval(0xffbde6,0,.055,0,.40,.078,.40,low?6:10,3));
    for(let i=0;i<n;i++){
      const a=2*Math.PI*i/n;
      parts.push(paint(new THREE.CylinderGeometry(.024,.009,.59+.12*Math.cos(i*3),3,1,true)
        .translate(.245*Math.cos(a),-.245,.245*Math.sin(a)),i%2?0xa56ddb:0xffacce));
    }
    return rig(parts,(x,y,z)=>[x*.17+Math.max(0,-y)*.15,-y*.13,z*.17]);
  }
  if(kind==='moreia'){
    parts.push(hull([[-1,0,0],[-.77,.055,.09],[-.51,.088,.12],[-.2,.11,.15],[.18,.14,.18],[.46,.135,.15],[.65,0,0]],
      low?5:8,0x374929,0x84923c,0xf7c778,{1:0x455230,3:0x566b2f}),
      fin(0xe0b24a,[0,.06,-.83],[0,.22,.16],[0,.1,.45]));
    for(const s of [-1,1])parts.push(dot(black,s*.124,.049,.432,.035),
      fin(0x382323,[s*.14,-.025,.4],[0,-.018,.667],[s*.12,-.075,.451]));
    return rig(parts,(_x,_y,z)=>[.24*Math.sin(4*z-.6)*Math.min(1,.65-z),0,0]);
  }
  const hammer=kind==='tubarao_martelo',abyss=kind==='tubarao_abissal';
  const color=abyss?0x25364c:hammer?0x486476:0x537f8c;
  const size=abyss?1.22:hammer?1.1:1;
  parts.push(hull([[-1,0,0],[-.84,.055,.071],[-.61,.102,.128],[-.29,.184,.202],
    [.09,.249,.24],[.38,.225,.19],[.61,.16,.12],[.81,0,0]],low?6:10,
    abyss?0x131d36:0x2c4658,color,abyss?0x80a2b0:0xe1eee4),
    fin(color,[0,.15,.18],[0,.58,-.19],[0,.14,-.21]),
    fin(color,[0,0,-.79],[0,.46,-1.22],[0,-.01,-1.04]),
    fin(color,[0,.04,-.83],[0,-.29,-1.15],[0,.02,-1.01]));
  if(hammer)parts.push(oval(color,0,.012,.638,.57,.092,.153,low?6:10,4));
  for(const s of [-1,1]){
    parts.push(fin(color,[s*.12,-.05,.31],[s*.66,-.19,-.23],[s*.14,-.08,-.09]),
      dot(abyss?0x70fff5:black,s*(hammer?.535:.178),.046,hammer?.674:.526,.041));
    if(!low){
      for(let k=0;k<3;k++)parts.push(box(0x1f3542,s*(.244-k*.004),0,.12+k*.052,.012,.117,.016));
      parts.push(fin(0x361726,[s*.165,-.057,.556],[0,-.046,.79],[0,-.116,.586]));
      if(abyss)for(let k=0;k<4;k++)parts.push(dot(0x46ede1,s*(.213-k*.03),-.027,-.1-k*.113,.021));
    }
  }
  const g=rig(parts,(_x,_y,z)=>[.32*Math.max(0,-z-.08)**1.6,0,0]);
  return g.scale(size,size,size);
}

export function shoreAnimal(kind:AnimalKind){
  const parts:THREE.BufferGeometry[]=[];
  if(kind==='tartaruga'){
    parts.push(oval(0x48613f,0,.247,0,.426,.235,.54,9,5),
      oval(0xd4ad61,0,.172,0,.444,.093,.552,9,3),
      oval(0x91aa55,0,.25,.525,.153,.125,.207));
    for(let i=-1;i<=1;i++)parts.push(oval(0x879044,0,.461-i*i*.044,i*.21,.133,.034,.126,6,3));
    for(const s of [-1,1]){
      parts.push(dot(black,s*.122,.281,.605,.035));
      for(const z of [-.29,.28])parts.push(oval(0x728548,s*.365,.1,z,.18,.097,.127,5,3));
      for(const z of [-.14,.14])parts.push(oval(0x717a36,s*.22,.427,z,.109,.025,.125,6,3));
    }
  }else if(kind==='caranguejo'){
    parts.push(oval(0xcf4831,0,.195,0,.342,.182,.281,8,5),oval(0xffaa61,0,.13,.05,.306,.106,.257));
    for(const s of [-1,1]){
      for(let i=0;i<4;i++){
        const z=(i-1.5)*.118;
        parts.push(paint(new THREE.BoxGeometry(.28,.055,.064).rotateZ(s*.26).translate(s*.36,.16,z),0xde5f3a),
          paint(new THREE.BoxGeometry(.055,.239,.05).rotateZ(s*.53).translate(s*.53,.101,z),0x90302b));
      }
      parts.push(oval(0xe44729,s*.372,.234,.302,.161,.126,.145),
        fin(0xffae67,[s*.43,.285,.352],[s*.30,.38,.53],[s*.308,.268,.385]),
        fin(0xff9752,[s*.408,.223,.368],[s*.295,.2,.536],[s*.32,.163,.35]),
        box(0xe78245,s*.134,.349,.144,.046,.134,.05),dot(black,s*.134,.426,.156,.056));
    }
  }else{
    parts.push(oval(0x724535,0,.558,0,.35,.396,.641,8,5),oval(0x58382e,0,.54,.554,.282,.294,.33,7,5),
      oval(0xb4775c,0,.434,.849,.175,.128,.144),fin(0x362627,[0,.77,-.463],[0,1.075,.25],[0,.721,.614]));
    for(const s of [-1,1]){
      for(const z of [-.36,.338]){
        parts.push(box(0x593429,s*.217,.263,z,.156,.4,.173),box(0x30252a,s*.217,.069,z+.017,.157,.129,.199));
      }
      parts.push(dot(black,s*.218,.593,.713,.043),dot(0x492420,s*.064,.464,.976,.036),
        paint(new THREE.ConeGeometry(.123,.262,5).rotateZ(-s*.46).translate(s*.196,.797,.52),0x472e29),
        fin(white,[s*.146,.358,.821],[s*.294,.573,.87],[s*.23,.373,.889]));
    }
  }
  return rig(parts,(x,y,z)=>{
    const side=Math.sign(x),diagonal=side*Math.sign(z);
    if(kind==='caranguejo')return z>.25&&Math.abs(x)>.21?[side*.053,.074,0]:
      y<.22&&Math.abs(x)>.31?[.049*Math.sign(z),.034*diagonal,0]:[0,0,0];
    const leg=kind==='tartaruga'?y<.195&&Math.abs(x)>.32:y<.38;
    const strength=leg?Math.max(0,1-y/(kind==='tartaruga'?.205:.38)):0;
    return [0,diagonal*strength*.05,diagonal*strength*(kind==='tartaruga'?.1:.16)];
  });
}

export function cetacean(whale:boolean){
  const back=whale?0x223b50:0x456883;
  const parts=[hull([[-.96,0,0],[-.85,.06,.062],[-.55,.123,.113],[-.22,.199,.182],
    [.21,.24,.22],[.52,.19,.19],[.68,.109,.124],[.735,0,0]],10,back,0x6992aa,0xd8ece9),
    fin(back,[0,.14,.08],[0,.433,-.23],[0,.128,-.225])];
  if(!whale)parts.push(oval(0x94b7c4,0,-.051,.722,.066,.054,.18));
  for(const s of [-1,1]){
    parts.push(fin(back,[0,.01,-.78],[s*.413,.058,-1.1],[0,0,-1.006]),
      fin(back,[s*.154,-.046,.369],[s*.474,-.228,-.116],[s*.151,-.11,.023]),
      dot(black,s*.166,.019,.564,.025));
  }
  const g=rig(parts,(_x,_y,z)=>[0,.269*Math.max(0,-z-.1)**2,0]);
  return whale?g.scale(4,3.6,4.25):g;
}
export function seaTurtle(){
  const parts=[oval(0x507644,0,.032,0,.366,.176,.43,8,5),oval(0xe2bb73,0,-.043,0,.383,.085,.454),
    oval(0x85a451,0,.029,.449,.116,.099,.15)];
  for(const s of [-1,1]){
    parts.push(dot(black,s*.092,.055,.51,.027),
      fin(0x719558,[s*.228,.017,.31],[s*.699,-.077,.052],[s*.286,-.07,.069]),
      oval(0x67863f,s*.269,-.05,-.321,.137,.054,.14,5,3));
    for(const z of [-.128,.128])parts.push(oval(0x8d973e,s*.114,.179,z,.097,.029,.115,5,3));
  }
  return rig(parts,(x,_y,z)=>[0,Math.max(0,Math.abs(x)-.37)*.79,z>0?.022:0]);
}

// Mandíbula em coordenadas locais da articulação, com duas fileiras laterais de dentes.
export function sharkJaw(){
  const parts=[oval(0xcadce1,0,-.052,-.33,.308,.095,.4,10,4),
    oval(0x782e38,0,.015,-.348,.267,.055,.362,10,4)];
  for(const s of [-1,1])for(let i=0;i<6;i++){
    const a=(i+.45)*Math.PI/12;
    parts.push(paint(new THREE.ConeGeometry(.038,.107,4).translate(
      s*.257*Math.cos(a),.063,-.32-.34*Math.sin(a)),0xfff7df));
  }
  return combine(parts);
}
