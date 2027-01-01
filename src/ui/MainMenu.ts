// Custom woodcut lettering. The same paths work offline and at every display scale.
const letters:Record<string,string>={
  M:'M0 100V0H21L33 41 45 0H66V100H47V41L34 80H32L19 41V100Z',
  A:'M0 100 18 0H46L64 100H42L40 82H23L20 100ZM25 64H38L31 21Z',
  R:'M0 100V0H47L59 12V49L48 59 63 100H40L28 63H22V100ZM22 18V45H34L38 41V22L34 18Z',
  E:'M0 100V0H55V19H22V39H48V58H22V81H56V100Z',
  P:'M0 100V0H47L59 12V55L48 66H22V100ZM22 18V48H34L38 44V22L34 18Z',
  D:'M0 100V0H44L60 15V85L45 100ZM22 18V82H32L38 76V24L32 18Z',
  I:'M0 0H27V100H0Z'
};
const row=(text:string,positions:number[])=>[...text].map((letter,i)=>
  `<path transform="translate(${positions[i]} 0)" d="${letters[letter]}"/>`).join('');

function logo(){
  let seed=2089,wear='';
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let i=0;i<830;i++){
    const x=Math.floor(random()*440),y=Math.floor(random()*270);
    const size=i%7===0?3:1;
    wear+=`M${x} ${y}l${size} -1 ${size} 1 -${size} ${size}Z`;
  }
  return `<svg class="tide-logo" viewBox="0 0 440 282" aria-hidden="true">
    <defs><mask id="tide-wear"><rect width="440" height="282" fill="white"/><path d="${wear}" opacity=".63"/></mask></defs>
    <g fill="currentColor" fill-rule="evenodd" mask="url(#tide-wear)">
      <g transform="translate(18 37) scale(1.492 1.32)">${row('MARE',[0,74,146,215])}</g>
      <path d="M364 29 383 3 420 1 385 29Z"/>
      <g transform="translate(3 179) scale(1.007 .98)">${row('PERDIDA',[0,66,129,199,267,302,369])}</g>
    </g>
  </svg>`;
}

const icons={
  play:'<path fill="currentColor" stroke="none" d="M5 3Q5 1 7 2L22 11Q23 12 22 13L7 22Q5 23 5 21Z"/>',
  add:'<circle cx="12" cy="12" r="9"/><path d="M7 12H17M12 7V17"/>',
  load:'<path d="M2 18V5a1 1 0 0 1 1-1h6l3 3h8v3M2 19h17l3-9H5z"/>',
  coop:'<circle cx="9" cy="8" r="3.4"/><path d="M2 20v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1M16 5a3.2 3.2 0 0 1 0 6M18 14q4 1 4 6"/>',
  settings:'<circle cx="12" cy="12" r="3.3"/><path d="M10 2h4l.6 2.6 2 .9 2.5-1.3L22 8l-2.1 2v4l2.1 2-2.9 3.8-2.5-1.3-2 .9L14 22h-4l-.6-2.6-2-.9-2.5 1.3L2 16l2.1-2v-4L2 8l2.9-3.8 2.5 1.3 2-.9Z"/>',
  book:'<path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14"/>',
  compass:'<circle cx="12" cy="12" r="9"/><path d="M17 7l-3 7-7 3 3-7Z"/>',
  waves:'<path d="M2 7q2.5-3 5 0t5 0 5 0 5 0M2 12q2.5-3 5 0t5 0 5 0 5 0M2 17q2.5-3 5 0t5 0 5 0 5 0"/>',
  back:'<path d="M20 12H4l7 7M4 12l7-7"/>',
  anchor:'<circle cx="12" cy="5" r="2.4"/><path d="M12 8v13M8 10h8M2 14q2 7 10 7t10-7m-20 4v-4l4 1m16 3v-4l-4 1"/>',
  next:'<path d="m9 5 7 7-7 7"/>'
};
function icon(name:keyof typeof icons){
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" aria-hidden="true">${icons[name]}</svg>`;
}

function action(id:string,glyph:keyof typeof icons,label:string,detail=''){
  return `<button type="button" class="tide-action" id="mm-${id}">${icon(glyph)}
    <span>${label}${detail?`<small>${detail}</small>`:''}</span>${icon('next')}</button>`;
}

export function createMainMenu(root:HTMLElement,hasSave:boolean,day?:number){
  root.classList.add('mare-menu-v2');
  root.innerHTML=`
  <main class="tide-shell" aria-label="Menu principal de Maré Perdida">
    <div class="tide-column">
      <header class="tide-brand">
        <h1 aria-label="Maré Perdida">${logo()}</h1>
        <div class="tide-subtitle">O último horizonte</div>
      </header>
      <nav aria-label="Menu principal" class="tide-panel" id="tide-main">
        ${hasSave?action('continue','play','Continuar',typeof day==='number'&&Number.isSafeInteger(day)?'Dia '+day:''):''}
        ${action('new',hasSave?'add':'play','Novo jogo')}
        ${action('load','load','Importar jogo')}
        ${action('p2p','coop','Multijogador')}
        ${action('options','settings','Opções')}
        ${action('help','book','Como jogar')}
      </nav>
      <section class="tide-panel" id="tide-levels" aria-label="Dificuldade" hidden>
        <h2>Escolha a dificuldade</h2>
        ${action('new-story','book','História','Explore a seu ritmo, com menos riscos.')}
        ${action('new-normal','compass','Normal','Equilibre exploração e sobrevivência.')}
        ${action('new-hard','waves','Difícil','Enfrente ameaças mais perigosas.')}
        ${action('levels-back','back','Voltar')}
      </section>
      <section class="tide-panel" id="tide-guide" aria-label="Como jogar" hidden>
        <h2>Primeiros passos</h2>
        <p>Recolha madeira e plástico à deriva. Abra a mochila para fabricar um gancho e alcançar mais destroços. Construa um purificador para obter água potável.</p>
        <div class="tide-keys">
          <span><kbd>WASD</kbd> Mover</span><span><kbd>Espaço</kbd> Pular</span>
          <span><kbd>E</kbd> Interagir</span><span><kbd>F</kbd> Usar item</span>
          <span><kbd>I</kbd> Mochila</span><span><kbd>B</kbd> Construir</span>
          <span><kbd>J</kbd> Diário</span><span><kbd>V</kbd> Câmera</span>
        </div>
        <p class="tide-touch">Use o controle à esquerda para se mover. Arraste à direita para olhar ao redor e toque em Ação para interagir.</p>
        ${action('guide-back','back','Voltar')}
      </section>
      <input type="file" id="mm-import" accept=".json,application/json" hidden/>
    </div>
    <footer class="tide-footer">
      <div class="tide-hints"><kbd>↑</kbd><kbd>↓</kbd> Navegar <kbd>Enter</kbd> Selecionar</div>
      <div class="tide-chapter">${icon('anchor')}<div><small>Capítulo 01</small>Mar dos Destroços</div></div>
    </footer>
  </main>`;
  const shell=root.querySelector<HTMLElement>('.tide-shell')!;
  const main=shell.querySelector<HTMLElement>('#tide-main')!;
  const button=(id:string)=>shell.querySelector<HTMLButtonElement>('#mm-'+id)!;
  const input=shell.querySelector<HTMLInputElement>('#mm-import')!;
  button('load').title='Importar um jogo salvo em arquivo .json';
  button('load').onclick=()=>{input.value='';input.click();};
  let back:HTMLButtonElement|null=null;
  for(const [key,opener,initial] of [['levels','new','new-normal'],['guide','help','guide-back']]){
    const panel=shell.querySelector<HTMLElement>('#tide-'+key)!;
    button(opener).setAttribute('aria-controls',panel.id);
    button(opener).onclick=()=>{
      main.hidden=true;
      panel.hidden=false;
      back=button(key+'-back');
      button(initial).focus();
    };
    button(key+'-back').onclick=()=>{
      panel.hidden=true;
      main.hidden=false;
      back=null;
      button(opener).focus();
    };
  }
  shell.onkeydown=e=>{
    if(e.key==='Escape' && back){e.preventDefault();back.click();return;}
    if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;
    e.preventDefault();
    const list=Array.from(shell.querySelectorAll<HTMLButtonElement>('.tide-panel:not([hidden]) button:enabled'));
    const active=list.indexOf(document.activeElement as HTMLButtonElement);
    list[(active+(e.key==='ArrowDown'?1:-1)+list.length)%list.length]?.focus();
  };
  main.querySelector('button')?.focus({preventScroll:true});
}
