import {seabedHeight} from './DiveLayout';
export type OceanGround=(x:number,z:number)=>number|null;
export interface School{x:number;y:number;z:number;kind:number;phase:number;distance:number}
export const SCHOOL_NAMES=['Sardinhas','Peixes-palhaço','Cirurgiões-azuis'];
export const CAST_RANGE=5.5;

// Cada cardume tem uma área fixa no mundo. Qualidade gráfica não afeta a pesca.
export function findSchools(seed:number,x:number,z:number,t:number,ground:OceanGround){
  const schools:School[]=[];
  const cx=Math.floor(x/11),cz=Math.floor(z/11);
  for(let i=cx-1;i<=cx+1;i++)for(let j=cz-1;j<=cz+1;j++){
    const id=(Math.imul(i,73856093)^Math.imul(j,19349663)^Math.imul(seed,83492791))>>>0;
    const phase=(id%628)*.01,kind=(id>>>7)%3,a=phase+t*(.24+kind*.032);
    const sx=(i+.5)*11+2.15*Math.cos(a),sz=(j+.5)*11+2.15*Math.sin(a);
    const distance=Math.hypot(sx-x,sz-z);
    if(distance>15||(ground(sx,sz)??-20)>-2)continue;
    const bed=seabedHeight(sx,sz,seed);
    const y=Math.max(bed+1.25,-1.35-kind*1.34+.21*Math.sin(a*3));
    schools.push({x:sx,y,z:sz,phase:a,kind,distance});
  }
  return schools.sort((a,b)=>a.distance-b.distance).slice(0,3);
}
