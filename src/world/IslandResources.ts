import { islandDecor } from './IslandGeometry';
import { SeededRng } from '../core/SeededRng';
import { islandBiome,islandHeight,type IslandSpec } from './ChunkLayout';

export type ResourceKind='palm'|'rock'|'bush'|'chest';
export interface IslandResource {
  id:string; kind:ResourceKind; x:number;y:number;z:number;scale:number;angle:number;
  radius:number; label:string;loot:{itemId:string;count:number}[];
}
const definitions:Record<ResourceKind,{count:number;radius:number;label:string;loot:{itemId:string;count:number}[]}>={
  palm:{count:13,radius:.25,label:'Cortar coqueiro (machado)',loot:[{itemId:'madeira',count:5},{itemId:'folha',count:2},{itemId:'fibra',count:2}]},
  rock:{count:10,radius:.55,label:'Recolher pedras',loot:[{itemId:'pedra',count:3}]},
  bush:{count:5,radius:.25,label:'Colher frutos e fibras',loot:[{itemId:'fruta_colhida',count:2},{itemId:'fibra',count:2},{itemId:'semente_salina',count:1}]},
  chest:{count:1,radius:.45,label:'Vasculhar caixote abandonado',loot:[{itemId:'sucata',count:3},{itemId:'plastico',count:2},{itemId:'corda',count:1}]}
};
/** IDs não dependem de qualidade ou ordem de streaming. */
export function resourcesForIsland(spec:IslandSpec):IslandResource[]{
  if(spec.size)return archipelagoResources(spec);
  const out:IslandResource[]=[];
  for(const kind of ['palm','rock','bush','chest'] as const){
    const def=definitions[kind];
    // Streams separados para não deslocar a vegetação existente ao adicionar recursos.
    const decor=islandDecor(kind==='bush'||kind==='chest'?{...spec,seed:spec.seed+(kind==='bush'?193:379)}:spec,def.count,kind==='palm'?'palm':'rock');
    for(let i=0;i<decor.length;i++){
      const d=decor[i];
      out.push({...d,id:spec.id+':'+kind+':'+i,kind,x:spec.x+d.x,z:spec.z+d.z,radius:def.radius*d.scale,label:def.label,loot:def.loot.map(l=>({...l}))});
    }
  }
  return out;
}
// Reserva o centro para o marco e uma passagem até a praia. Cada espécie
// tem um fluxo independente, assim novos sorteios de loot não deslocam árvores.
function archipelagoResources(spec:IslandSpec):IslandResource[]{
  const out:IslandResource[]=[];
  const biome=islandBiome(spec);
  const scale=spec.size==='pequena'?.32:spec.size==='grande'?1.85:1;
  const [palms,rocks,bushes]={
    tropical:[14,6,6],verde:[17,5,9],rochoso:[4,16,3],arenoso:[5,7,2]
  }[biome];
  const counts={palm:palms,rock:rocks,bush:bushes,chest:1};
  const bonus={tropical:'coco',verde:'cogumelo',rochoso:'sucata',arenoso:'agua_pura'}[biome];
  for(const kind of ['chest','palm','rock','bush'] as const){
    const rng=new SeededRng(spec.seed+':v2:'+kind);
    const def=definitions[kind];
    const count=kind==='chest'?1:Math.max(1,Math.round(counts[kind]*scale*rng.range(.72,1.25)));
    for(let i=0;i<count;i++){
      for(let attempt=0;attempt<24;attempt++){
        const angle=rng.range(0,Math.PI*2);
        const radius=kind==='chest'?0:spec.radius*Math.sqrt(rng.range(.05,kind==='rock'?.59:.44));
        const x=spec.x+radius*Math.cos(angle),z=spec.z+radius*Math.sin(angle);
        const y=islandHeight(spec,x,z);
        if(y===null||y<.45)continue;
        if(kind!=='chest' && (radius<3 || (x>spec.x && Math.abs(z-spec.z)<1.3)))continue;
        if(out.some(n=>Math.hypot(n.x-x,n.z-z)<n.radius+1.35))continue;
        const s=kind==='chest'?1:rng.range(.78,1.33);
        const loot=def.loot.map(l=>({...l}));
        let label=def.label;
        if(kind==='chest'){
          const extra=new SeededRng(spec.seed+':cache');
          loot.push({itemId:bonus,count:spec.size==='grande'?3:1});
          if(spec.size!=='pequena')loot.push({itemId:extra.pick(['tecido','madeira','fibra']),count:extra.int(2,4)});
          if(spec.size==='grande')loot.push({itemId:'registro_atlas',count:1});
          label=spec.size==='grande'?'Recuperar arquivo Atlas':'Abrir caixa de provisões';
        }else if(kind==='palm' && biome==='tropical'){
          loot.push({itemId:'coco',count:1});
          label='Cortar coqueiro e colher coco (machado)';
        }else if(kind==='bush' && biome==='verde'){
          loot[0]={itemId:'cogumelo',count:2};label='Colher cogumelos e fibras';
        }
        out.push({id:spec.id+':'+kind+':'+i,kind,x,y,z,scale:s,angle,radius:def.radius*s,label,loot});
        break;
      }
    }
  }
  return out;
}
export function validResourceId(id:unknown):id is string{
  return typeof id==='string'&&/^island:-?\d{1,9}:-?\d{1,9}:(palm|rock|bush|chest):\d{1,2}$/.test(id);
}
export function blocksResourceMovement(nodes:readonly IslandResource[],depleted:ReadonlySet<string>,x:number,z:number,y:number,fromX:number,fromZ:number):boolean{
  for(const n of nodes){
    if(depleted.has(n.id)||n.kind==='bush'||Math.abs(y-n.y)>2.1)continue;
    const d=(x-n.x)**2+(z-n.z)**2;
    const previous=(fromX-n.x)**2+(fromZ-n.z)**2;
    const radius=n.radius+.28;
    // Permite sair caso um save antigo coloque o personagem dentro de uma árvore.
    if(d<radius*radius&&d<previous-1e-8)return true;
  }
  return false;
}
