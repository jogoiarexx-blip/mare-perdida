import { PeerLink, type PeerHealth } from '../net/PeerLink';

export function openPeerDiagnostic(onBack: () => void,onPlay?:(link:PeerLink)=>void): void {
  const dialog = document.createElement('dialog');
  dialog.className = 'modal-card p2p-dialog';
  dialog.setAttribute('aria-labelledby', 'p2p-title');
  dialog.innerHTML = `
    <h2 id="p2p-title">Sala P2P — Maré Perdida</h2>
    <p><b>1 · Anfitrião</b> Gere o convite e envie a alguém de confiança.<br>
    <b>2 · Convidado</b> Cole o convite, gere a resposta e envie de volta.<br>
    <b>3 · Anfitrião</b> Cole e aplique a resposta. Quando conectar, os dois podem entrar.</p>
    <p style="color:#ffda95;font-size:.9em">◆ Rota do Farol · Os dois podem seguir as pistas. O anfitrião guarda o progresso da dupla.</p>
    <p style="font-size:0.85em;color:var(--muted);">Conexão P2P direta (STUN) sem servidor próprio; redes móveis ou NAT restritiva podem exigir um servidor TURN opcional.</p>
    <details style="margin:6px 0;font-size:0.85em;">
      <summary style="cursor:pointer;">TURN opcional (para redes restritivas)</summary>
      <div style="display:grid;gap:4px;margin-top:6px;">
        <input id="p2p-turn-url" placeholder="turn:seu-servidor.com:3478" aria-label="URL TURN">
        <div style="display:flex;gap:6px;">
          <input id="p2p-turn-user" placeholder="Usuário temporário" aria-label="Usuário TURN" style="flex:1">
          <input id="p2p-turn-cred" type="password" placeholder="Credencial" aria-label="Credencial TURN" style="flex:1">
        </div>
        <label style="display:flex;align-items:center;gap:6px;"><input type="checkbox" id="p2p-relay-only"> Forçar relay TURN</label>
      </div>
    </details>
    <label for="p2p-input">Código recebido</label>
    <textarea id="p2p-input" rows="2" maxlength="16384" spellcheck="false"></textarea>
    <div class="p2p-actions">
      <button class="btn" id="p2p-offer">Gerar convite</button>
      <button class="btn" id="p2p-answer">Gerar resposta</button>
      <button class="btn" id="p2p-accept">Aplicar resposta</button>
    </div>
    <label for="p2p-output">Código para enviar</label>
    <textarea id="p2p-output" rows="2" readonly></textarea>
    <div class="p2p-actions">
      <button class="btn" id="p2p-copy">Copiar código</button><button class="btn" id="p2p-paste">Colar código</button><button class="btn" id="p2p-ping" disabled>Medir latência</button>
      <button class="btn" id="p2p-disconnect">Desconectar</button>
      <button class="btn primary" id="p2p-play" disabled>Entrar na partida em dupla</button><button class="btn" id="p2p-back">Voltar ao menu</button>
    </div>
    <p id="p2p-status" role="status">Aguardando convite.</p>
    <div id="p2p-health" style="padding:10px;border:1px solid #427383;border-radius:6px;font-size:.85em;line-height:1.6" aria-live="polite">Desconectado</div>
    <h3>Chat da sala</h3>
    <div id="p2p-chat-log" role="log" style="height:100px;overflow:auto;background:#102733;padding:8px;border-radius:4px"></div>
    <div style="display:flex;gap:6px"><input id="p2p-chat" maxlength="240" placeholder="Mensagem..." aria-label="Mensagem" style="min-width:0;flex:1" disabled><button class="btn primary" id="p2p-send" disabled>Enviar</button></div>
  `;
  document.body.appendChild(dialog);
  const input = dialog.querySelector<HTMLTextAreaElement>('#p2p-input')!;
  const output = dialog.querySelector<HTMLTextAreaElement>('#p2p-output')!;
  const status = dialog.querySelector<HTMLElement>('#p2p-status')!;
  const button = (id: string) => dialog.querySelector<HTMLButtonElement>(`#p2p-${id}`)!;
  const actions = ['offer', 'answer', 'accept'].map(button);
  const chat=dialog.querySelector<HTMLInputElement>('#p2p-chat')!;
  const log=dialog.querySelector<HTMLElement>('#p2p-chat-log')!;
  const health=dialog.querySelector<HTMLElement>('#p2p-health')!;
  const append=(who:string,message:string)=>{
    const row=document.createElement('div');row.textContent=who+': '+message;log.append(row);
    while(log.children.length>40)log.firstElementChild?.remove();
    log.scrollTop=log.scrollHeight;
  };
  const metrics=(h:PeerHealth)=>{
    const names={waiting:'Aguardando',connected:'Conectado',interrupted:'Reconectando',closed:'Desconectado',failed:'Falhou'};
    const qual=h.instability==='instavel'?'instável':h.instability==='oscilando'?'oscilando':'estável';
    health.textContent=`${names[h.state]} (${qual}) · RTT: ${h.rtt===null?'—':h.rtt+' ms'} · Variação: ${h.jitter===null?'—':h.jitter+' ms'} · Respondidos: ${h.received}/${h.sent} · Perdas: ${h.timeouts}`;
    chat.disabled=button('send').disabled=button('ping').disabled=h.state!=='connected';
    button('play').disabled=!onPlay||!link?.presenceReady;
  };
  const report = (message: string) => { status.textContent = message; };
  let link: PeerLink | undefined;
  let operation = 0;
  let generation=0;
  let transferred=false;

  function disconnect(): void {
    operation += 1;
    generation+=1;
    metrics({state:'closed',rtt:null,jitter:null,sent:0,received:0,timeouts:0});
    link?.close();
    link = undefined;
    input.value = '';
    output.value = '';
    actions.forEach((action) => { action.disabled = false; });
    report('Conexão encerrada. Gere um novo convite para reconectar.');
  }

  async function negotiate(kind: 'offer' | 'answer' | 'accept'): Promise<void> {
    const current = ++operation;
    actions.forEach((action) => { action.disabled = true; });
    report('Preparando conexão…');
    try {
      if (kind === 'accept') {
        if (!link) throw new Error('Gere um convite antes de aplicar a resposta.');
        await link.accept(input.value);
        if (current === operation && status.textContent === 'Preparando conexão…') {
          report('Aguardando conexão com o outro navegador.');
        }
      } else {
        const token=++generation;
        link?.close();
        metrics({state:'waiting',rtt:null,jitter:null,sent:0,received:0,timeouts:0});
        output.value = '';
        log.replaceChildren();
        const turnUrl = dialog.querySelector<HTMLInputElement>('#p2p-turn-url')?.value.trim();
        const turnUser = dialog.querySelector<HTMLInputElement>('#p2p-turn-user')?.value.trim();
        const turnCred = dialog.querySelector<HTMLInputElement>('#p2p-turn-cred')?.value.trim();
        const relayOnly = Boolean(dialog.querySelector<HTMLInputElement>('#p2p-relay-only')?.checked);
        if(relayOnly&&!turnUrl)throw new Error('Informe o endereço TURN ou desmarque a opção de forçar relay.');
        const iceServers: RTCIceServer[] = turnUrl
          ? [{ urls: turnUrl, ...(turnUser ? { username: turnUser } : {}), ...(turnCred ? { credential: turnCred } : {}) }]
          : [];
        link = new PeerLink(
          message=>{if(token===generation)report(message);},
          h=>{if(token===generation)metrics(h);},
          message=>{if(token===generation)append('Parceiro',message);},
          { iceServers, relayOnly }
        );
        const code = kind === 'offer' ? await link.offer() : await link.answer(input.value);
        if (current !== operation) return;
        output.value = code;
        if(chat.disabled){
          const sdp=JSON.parse(code).sdp as string;
          const hint=sdp.includes(' typ relay')?' · TURN disponível':
            sdp.includes(' typ srflx')?' · Rota externa detectada':' · Apenas rede local detectada. Para outra rede, tente TURN.';
          report((kind==='offer'?'Envie o convite e aguarde a resposta.':'Envie a resposta ao anfitrião.')+hint);
        }
      }
    } catch (error) {
      if (current !== operation) return;
      if (kind !== 'accept') {
        link?.close();
        link = undefined;
      }
      report(error instanceof Error ? error.message : 'Falha ao preparar a conexão.');
    } finally {
      if (current === operation) actions.forEach((action) => { action.disabled = false; });
    }
  }

  button('copy').onclick=async()=>{
    if(!output.value){report('Gere um código primeiro.');return;}
    try{await navigator.clipboard.writeText(output.value);report('Código copiado.');}
    catch{output.focus();output.select();report('Seleção pronta. Copie manualmente.');}
  };
  button('paste').onclick=async()=>{try{input.value=await navigator.clipboard.readText();report('Código colado.');}catch{input.focus();report('Cole o código manualmente.');}};
  const send=()=>{if(link?.sendChat(chat.value)){append('Você',chat.value.trim());chat.value='';}else if(chat.value.trim())report('Mensagem não enviada. Verifique a conexão.');};
  button('send').onclick=send;
  chat.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();send();}});
  button('offer').onclick = () => void negotiate('offer');
  button('answer').onclick = () => void negotiate('answer');
  button('accept').onclick = () => void negotiate('accept');
  button('ping').onclick = () => link ? link.ping() : report('Conecte os dois navegadores antes de medir.');
  button('disconnect').onclick = disconnect;
  button('play').onclick=()=>{
    if(!link?.presenceReady||!onPlay)return;
    transferred=true;onPlay(link);dialog.close();
  };
  button('back').onclick = () => dialog.close();
  dialog.addEventListener('close', () => {
    if(!transferred)disconnect();
    dialog.remove();
    onBack();
  });
  dialog.showModal();
}
