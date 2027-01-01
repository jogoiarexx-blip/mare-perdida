import type {ExploreAction, ExploreRequest, ExploreState} from './ExploreProtocol';

type Entry={command:ExploreAction; actionId:string; seq:number; attempts:number; sentAt:number};

// Um pedido em trânsito por convidado. O número de pacote muda no reenvio,
// mas a identidade da ação permanece a mesma para o registro do anfitrião.
export class ExploreQueue {
  private serial=0;
  private readonly entries:Entry[]=[];
  constructor(private readonly sequence:()=>number,private readonly send:(packet:ExploreRequest)=>boolean){}
  get size(){return this.entries.length;}

  enqueue(command:ExploreAction,now:number):boolean{
    if(command.kind!=='station'&&this.entries.some(e=>JSON.stringify(e.command)===JSON.stringify(command)))return true;
    if(this.entries.length>=8)return false;
    this.entries.push({command,actionId:'exp_'+(++this.serial),seq:-1,attempts:0,sentAt:-Infinity});
    if(this.entries.length===1)this.transmit(now);
    return true;
  }

  private transmit(now:number){
    const entry=this.entries[0];
    const seq=this.sequence();
    entry.attempts++;
    entry.sentAt=now;
    if(this.send({v:1,type:'exploreRequest',seq,actionId:entry.actionId,command:entry.command}))entry.seq=seq;
  }

  poll(now:number,reply:ExploreState|null):string|undefined{
    const e=this.entries[0];
    if(!e)return;
    const confirmed=reply&&e.seq>=0&&(reply.actionId!==undefined?reply.actionId===e.actionId:reply.ack===e.seq);
    if(!confirmed&&now-e.sentAt<1200)return;
    if(!confirmed&&e.attempts<4){this.transmit(now);return;}
    this.entries.shift();
    if(this.entries.length)this.transmit(now);
    if(!confirmed||!reply)return 'Sem confirmação da exploração. Confira o diário e a mochila.';
    if(!reply.ok)return reply.reason??'Ação recusada pelo anfitrião.';
  }
}
