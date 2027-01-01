export type QuestStatus = 'LOCKED' | 'AVAILABLE' | 'ACTIVE' | 'COMPLETED' | 'FAILED_RETRY';

export type ObjectiveKind =
  | 'collect'
  | 'craft'
  | 'place'
  | 'foundationCount'
  | 'purifyWater'
  | 'catchFish'
  | 'harvestCrop'
  | 'radioTune'
  | 'bossResolve'
  | 'rest'
  | 'inspectBuoy'
  | 'landmark';

export interface QuestObjectiveDef {
  id: string;
  description: string;
  kind: ObjectiveKind;
  target: string;
  count: number;
  scope: 'world' | 'personal';
}

export interface QuestRewardDef {
  credits?: number;
  xp?: number;
  items?: Array<{ itemId: string; count: number }>;
  reputation?: { faction: 'docas' | 'farol' | 'frota'; delta: number };
  unlocks?: string[];
}

export interface QuestDef {
  id: string;
  chapter: number;
  type: 'main' | 'side';
  title: string;
  summary: string;
  requires: string[];
  objectives: QuestObjectiveDef[];
  rewards: QuestRewardDef;
  checkpoint?: boolean;
  failPolicy: string;
  dialogueOnStart?: {
    speaker: string;
    lines: string[];
  };
  dialogueOnComplete?: {
    speaker: string;
    lines: string[];
  };
}

export const EXPEDITIONS:QuestDef[]=[
  {id:'S011',chapter:2,type:'side',title:'A despensa de Bento',
    summary:'Corte coqueiros nas ilhas tropicais e procure cogumelos nos arbustos das ilhas verdes. As caixas também guardam provisões.',
    requires:[],objectives:[
      {id:'coco',description:'Encontrar um coco verde',kind:'collect',target:'coco',count:1,scope:'world'},
      {id:'fungo',description:'Colher cogumelos âmbar',kind:'collect',target:'cogumelo',count:2,scope:'world'}],
    rewards:{xp:70,credits:25},failPolicy:'Procure outro arquipélago.',
    dialogueOnComplete:{speaker:'Bento',lines:['Minha avó secava esses cogumelos nas redes. Se chover, guarde um punhado na cabine.']}},
  {id:'S012',chapter:3,type:'side',title:'Acima da linha da água',
    summary:'Procure a gruta no cume de uma ilha grande. Compare sua placa com a relíquia de um naufrágio submerso.',
    requires:[],objectives:[
      {id:'placa',description:'Abrir a caixa da gruta',kind:'collect',target:'registro_atlas',count:1,scope:'world'},
      {id:'reliquia',description:'Abrir o baú do casco submerso',kind:'collect',target:'reliquia_atlas',count:1,scope:'world'}],
    rewards:{xp:140,credits:60,reputation:{faction:'farol',delta:8}},failPolicy:'Há outras estações e cascos.',
    dialogueOnComplete:{speaker:'Lia • Atlas',lines:['Os dois números de série são iguais. A estação ainda transmitia quando o navio afundou.','Alguém lá em cima recebeu o pedido de socorro.']}}
];

export const CHAPTER_1_QUESTS: QuestDef[] = [
  {
    id: 'M01',
    chapter: 1,
    type: 'main',
    title: 'Sobreviver ao despertar',
    summary: 'Recolha madeira e plástico à deriva e fabrique um gancho de coleta.',
    requires: [],
    objectives: [
      { id: 'm01_wood', description: 'Recolher madeira à deriva', kind: 'collect', target: 'madeira', count: 8, scope: 'world' },
      { id: 'm01_plastic', description: 'Recolher plástico reciclável', kind: 'collect', target: 'plastico', count: 4, scope: 'world' },
      { id: 'm01_hook', description: 'Fabricar gancho de coleta', kind: 'craft', target: 'rec_gancho', count: 1, scope: 'personal' },
    ],
    rewards: { xp: 40, items: [{ itemId: 'folha', count: 3 }] },
    checkpoint: true,
    failPolicy: 'Detritos continuam derivando continuamente perto da jangada.',
    dialogueOnStart: {
      speaker: 'Diário de Bordo',
      lines: [
        'Ano 2089. As águas engoliram as costas após o colapso do Projeto Atlas.',
        'Você desperta numa pequena jangada. Recolha detritos próximos com E ou Ação. Abra a mochila e fabrique seu primeiro gancho.',
      ],
    },
  },
  {
    id: 'M02',
    chapter: 1,
    type: 'main',
    title: 'Água é vida',
    summary: 'Construa um purificador solar na jangada e produza 3 porções de água pura.',
    requires: ['M01'],
    objectives: [
      { id: 'm02_purifier', description: 'Construir purificador solar', kind: 'place', target: 'purificador', count: 1, scope: 'world' },
      { id: 'm02_water', description: 'Purificar 3 porções de água', kind: 'purifyWater', target: 'agua_pura', count: 3, scope: 'world' },
    ],
    rewards: { xp: 50, items: [{ itemId: 'corda', count: 2 }] },
    checkpoint: true,
    failPolicy: 'Água salgada pode ser coletada livremente no mar a qualquer momento.',
  },
  {
    id: 'M03',
    chapter: 1,
    type: 'main',
    title: 'O primeiro abrigo',
    summary: 'Amplie a jangada para pelo menos 9 fundações e construa uma cama.',
    requires: ['M02'],
    objectives: [
      { id: 'm03_foundations', description: 'Alcançar 9 fundações na jangada', kind: 'foundationCount', target: 'fundacao', count: 9, scope: 'world' },
      { id: 'm03_bed', description: 'Construir uma cama simples', kind: 'place', target: 'cama', count: 1, scope: 'world' },
    ],
    rewards: { xp: 60, unlocks: ['vela', 'ancora'] },
    checkpoint: true,
    failPolicy: 'Se fundações forem destruídas, podem ser reconstruídas com madeira e plástico.',
  },
  {
    id: 'M04',
    chapter: 1,
    type: 'main',
    title: 'Voz no rádio',
    summary: 'Recupere uma bateria e antena no destroço próximo, monte o rádio e sintonize Lia.',
    requires: ['M03'],
    objectives: [
      { id: 'm04_bat', description: 'Recuperar bateria nos destroços', kind: 'collect', target: 'bateria', count: 1, scope: 'world' },
      { id: 'm04_ant', description: 'Recuperar antena nos destroços', kind: 'collect', target: 'antena', count: 1, scope: 'world' },
      { id: 'm04_radio', description: 'Montar rádio básico na jangada', kind: 'place', target: 'radio', count: 1, scope: 'world' },
      { id: 'm04_tune', description: 'Sintonizar o sinal de Lia [E no rádio]', kind: 'radioTune', target: 'lia_ch1', count: 1, scope: 'world' },
    ],
    rewards: { xp: 80, reputation: { faction: 'farol', delta: 10 }, items: [{ itemId: 'sucata', count: 4 }] },
    checkpoint: true,
    failPolicy: 'Destroço com peças de rádio reaparece próximo caso o jogador se afaste.',
    dialogueOnComplete: {
      speaker: 'Lia (Rádio)',
      lines: [
        'Alô? Alguém na escuta?! Aqui é Lia, engenheira do setor de comunicações!',
        'Se você ainda flutua no Mar dos Destroços, cuidado com o predador territorial. Afaste-o e siga para o Arquipélago Verde!',
      ],
    },
  },
  {
    id: 'M05',
    chapter: 1,
    type: 'main',
    title: 'O predador',
    summary: 'Defenda a jangada contra o tubarão Mandíbula Branca usando a lança ou isca e obtenha a Carta Verde.',
    requires: ['M04'],
    objectives: [
      { id: 'm05_spear', description: 'Fabricar lança de defesa', kind: 'craft', target: 'rec_lanca', count: 1, scope: 'personal' },
      { id: 'm05_boss', description: 'Repelir Mandíbula Branca (B01)', kind: 'bossResolve', target: 'B01', count: 1, scope: 'world' },
    ],
    rewards: {
      xp: 150,
      credits: 40,
      items: [{ itemId: 'carta_verde', count: 1 }],
      unlocks: ['borda_reforcada', 'arquipelago_verde'],
    },
    checkpoint: true,
    failPolicy: 'Checkpoint antes do encontro; carta verde e núcleo da jangada nunca afundam.',
    dialogueOnComplete: {
      speaker: 'Lia (Rádio)',
      lines: [
        'Incrível! Você afastou Mandíbula Branca e garantiu a Carta do Arquipélago Verde.',
        'Capítulo 1 concluído! Continue expandindo a jangada ou explore as missões secundárias.',
      ],
    },
  },
  // Missões secundárias S001–S010 do Capítulo 1
  {
    id: 'S001',
    chapter: 1,
    type: 'side',
    title: 'Pescado do dia',
    summary: 'Fabrique uma vara de pesca e pesque 3 peixes.',
    requires: [],
    objectives: [
      { id: 's001_fish', description: 'Pescar 3 peixes', kind: 'catchFish', target: 'peixe_cru', count: 3, scope: 'personal' },
    ],
    rewards: { xp: 35, credits: 15, items: [{ itemId: 'isca', count: 2 }] },
    failPolicy: 'Pode pescar novamente a qualquer momento.',
  },
  {
    id: 'S002',
    chapter: 1,
    type: 'side',
    title: 'Rede inicial',
    summary: 'Construa uma rede coletora na borda da jangada.',
    requires: ['M01'],
    objectives: [
      { id: 's002_net', description: 'Instalar rede coletora', kind: 'place', target: 'rede_coleta', count: 1, scope: 'world' },
    ],
    rewards: { xp: 30, items: [{ itemId: 'madeira', count: 4 }] },
    failPolicy: 'Recuperável reconstruindo a rede.',
  },
  {
    id: 'S003',
    chapter: 1,
    type: 'side',
    title: 'Mesa seca',
    summary: 'Construa uma cobertura seca para proteger o convés.',
    requires: ['M01'],
    objectives: [
      { id: 's003_roof', description: 'Construir cobertura seca', kind: 'place', target: 'cobertura', count: 1, scope: 'world' },
    ],
    rewards: { xp: 30, credits: 15 },
    failPolicy: 'Reconstruível com madeira e folhas.',
  },
  {
    id: 'S004',
    chapter: 1,
    type: 'side',
    title: 'Diário perdido',
    summary: 'Recupere uma página do diário de 2089 nos caixotes flutuantes.',
    requires: [],
    objectives: [
      { id: 's004_page', description: 'Recuperar página do diário', kind: 'collect', target: 'pagina_diario', count: 1, scope: 'world' },
    ],
    rewards: { xp: 40, reputation: { faction: 'farol', delta: 5 } },
    failPolicy: 'Páginas reaparecem em caixotes à deriva se perdidas.',
  },
  {
    id: 'S005',
    chapter: 1,
    type: 'side',
    title: 'Sinal vermelho',
    summary: 'Nade até uma boia de emergência e inspecione sua caixa.',
    requires: [],
    objectives: [
      { id: 's005_buoy', description: 'Inspecionar boia de emergência', kind: 'inspectBuoy', target: 'boia_vermelha', count: 1, scope: 'world' },
    ],
    rewards: { xp: 40, items: [{ itemId: 'sucata', count: 3 }, { itemId: 'pedra', count: 3 }] },
    failPolicy: 'Boia permanece marcada na bússola até ser inspecionada.',
  },
  {
    id: 'S006',
    chapter: 1,
    type: 'side',
    title: 'Primeira horta',
    summary: 'Monte um canteiro de cultivo e colha um fruto salino.',
    requires: ['M02'],
    objectives: [
      { id: 's006_planter', description: 'Construir canteiro de cultivo', kind: 'place', target: 'horta', count: 1, scope: 'world' },
      { id: 's006_harvest', description: 'Colher fruto salino', kind: 'harvestCrop', target: 'fruta_colhida', count: 1, scope: 'world' },
    ],
    rewards: { xp: 45, items: [{ itemId: 'semente_salina', count: 3 }] },
    failPolicy: 'Sementes surgem em caixotes e frutos colhidos.',
  },
  {
    id: 'S007',
    chapter: 1,
    type: 'side',
    title: 'Nó resistente',
    summary: 'Produza 5 cordas resistentes.',
    requires: [],
    objectives: [
      { id: 's007_rope', description: 'Fabricar 5 cordas', kind: 'craft', target: 'rec_corda', count: 5, scope: 'personal' },
    ],
    rewards: { xp: 25, credits: 10 },
    failPolicy: 'Fibras derivam constantemente.',
  },
  {
    id: 'S008',
    chapter: 1,
    type: 'side',
    title: 'Baú à deriva',
    summary: 'Construa um baú de convés para organizar seus suprimentos.',
    requires: ['M01'],
    objectives: [
      { id: 's008_chest', description: 'Construir baú de convés', kind: 'place', target: 'bau', count: 1, scope: 'world' },
    ],
    rewards: { xp: 30, items: [{ itemId: 'tecido', count: 2 }] },
    failPolicy: 'Reconstruível a qualquer hora.',
  },
  {
    id: 'S009',
    chapter: 1,
    type: 'side',
    title: 'Água para Lia',
    summary: 'Prepare reservas extras de água purificada após falar com Lia.',
    requires: ['M04'],
    objectives: [
      { id: 's009_water', description: 'Purificar 3 porções adicionais', kind: 'purifyWater', target: 'agua_pura', count: 3, scope: 'world' },
    ],
    rewards: { xp: 45, reputation: { faction: 'docas', delta: 10 }, credits: 25 },
    failPolicy: 'Sem limite de tempo.',
  },
  {
    id: 'S010',
    chapter: 1,
    type: 'side',
    title: 'Noite tranquila',
    summary: 'Descanse em sua cama após construir um abrigo.',
    requires: ['M03'],
    objectives: [
      { id: 's010_rest', description: 'Descansar na cama [E]', kind: 'rest', target: 'cama', count: 1, scope: 'personal' },
    ],
    rewards: { xp: 30, items: [{ itemId: 'peixe_assado', count: 2 }] },
    failPolicy: 'Pode descansar sempre que houver uma cama no convés.',
  },
];

/** Contratos paralelos, sem ocupar IDs reservados da campanha no GDD. */
export const DIVE_QUESTS:QuestDef[]=[
 {id:'DIVE01',chapter:3,type:'side',title:'Primeira descida',summary:'Recupere algas e minério do fundo do mar.',requires:[],objectives:[{id:'d1a',description:'Coletar 2 algas',kind:'collect',target:'alga_marinha',count:2,scope:'world'},{id:'d1b',description:'Coletar 2 minérios',kind:'collect',target:'minerio_marinho',count:2,scope:'world'}],rewards:{xp:55,credits:20},failPolicy:'Recursos disponíveis em novos setores.'},
 {id:'DIVE02',chapter:3,type:'side',title:'Equipamento de mergulho',summary:'Fabrique tanque, lanterna e nadadeiras.',requires:[],objectives:[{id:'d2a',description:'Fabricar tanque',kind:'craft',target:'rec_tanque_mergulho',count:1,scope:'personal'},{id:'d2b',description:'Fabricar lanterna',kind:'craft',target:'rec_lanterna_mergulho',count:1,scope:'personal'},{id:'d2c',description:'Fabricar nadadeiras',kind:'craft',target:'rec_nadadeiras',count:1,scope:'personal'}],rewards:{xp:80,credits:30},failPolicy:'Receitas sempre disponíveis.'},
 {id:'DIVE03',chapter:3,type:'side',title:'Segredos do naufrágio',summary:'Explore um casco e recupere uma relíquia Atlas.',requires:[],objectives:[{id:'d3a',description:'Recuperar relíquia Atlas',kind:'collect',target:'reliquia_atlas',count:1,scope:'world'}],rewards:{xp:100,credits:50},failPolicy:'Procure outro naufrágio em novos setores.'}
];

/** Capítulo 2: primeiras missões do Arquipélago Verde previstas no GDD. */
export const CHAPTER_2_QUESTS:QuestDef[]=[
 {id:'M06',chapter:2,type:'main',title:'Primeira terra',summary:'Ancore perto da primeira ilha e encontre a nascente.',requires:['M05'],objectives:[
  {id:'m06_anchor',description:'Ancorar perto da ilha indicada',kind:'landmark',target:'green_anchor',count:1,scope:'world'},
  {id:'m06_spring',description:'Investigar a nascente',kind:'landmark',target:'green_spring',count:1,scope:'world'}],
  rewards:{xp:80,credits:25,unlocks:['machado']},checkpoint:true,failPolicy:'A ilha e a nascente permanecem no mesmo local; volte com a jangada e ancore.',
  dialogueOnStart:{speaker:'Lia',lines:['Há terra à vista. Ancore perto da ilha marcada na bússola.','Procure uma nascente: água doce é nossa prioridade.']}},
 {id:'M07',chapter:2,type:'main',title:'Sementes do futuro',summary:'Localize Bento e recupere o estoque agrícola.',requires:['M06'],objectives:[
  {id:'m07_bento',description:'Conversar com Bento',kind:'landmark',target:'green_bento',count:1,scope:'world'},
  {id:'m07_stock',description:'Recuperar o caixote de sementes',kind:'landmark',target:'green_stock',count:1,scope:'world'}],
  rewards:{xp:95,credits:35},checkpoint:true,failPolicy:'Bento permanece na ilha. Se a mochila estiver cheia, o caixote continuará disponível.',
  dialogueOnComplete:{speaker:'Bento',lines:['Essas sementes são o começo de uma nova colheita.','Ainda há trilhas e um farol abandonado para investigar.']}}
];

// Os alvos são identificadores estáveis de mundo. A posição depende apenas da seed e da versão das ilhas.
export const LIGHTHOUSE_QUESTS: QuestDef[] = [
  {
    id:'F01', chapter:2, type:'side', title:'A mala da faroleira', requires:[],
    summary:'Siga o losango dourado até a praia da primeira ilha. Procure a mala laranja de Iara.',
    objectives:[{id:'case',kind:'landmark',target:'farol_mala',description:'Abrir a mala na praia',count:1,scope:'world'}],
    rewards:{xp:35,credits:10,unlocks:['nado_de_corrente']}, checkpoint:true,
    failPolicy:'A mala fica na praia até ser aberta.',
    dialogueOnComplete:{speaker:'Iara · fita 1',lines:['Deixei meu guia de correntes na mala. Agora você nada 20% mais rápido.',
      'O barco virou perto daqui. Mergulhe sob o losango e recupere a segunda fita no fundo do mar.']}
  },
  {
    id:'F02', chapter:2, type:'side', title:'A voz sob as ondas', requires:['F01'],
    summary:'Mergulhe na costa da primeira ilha. A fita está no gravador submerso. Volte à superfície para respirar.',
    objectives:[{id:'tape',kind:'landmark',target:'farol_fita',description:'Recuperar a fita no fundo do mar',count:1,scope:'world'}],
    rewards:{xp:55,credits:15,unlocks:['remo_de_travessia']}, checkpoint:true,
    failPolicy:'Se o ar acabar, retorne ao marcador depois de respirar.',
    dialogueOnComplete:{speaker:'Iara · fita 2',lines:['Dê remadas mais longas entre as ondas. Você ganhou 25% de velocidade com o remo.',
      'Na ilha seguinte há uma antena quebrada. Leve 2 sucatas para refazer os contatos.']}
  },
  {
    id:'F03', chapter:2, type:'side', title:'Frequência fantasma', requires:['F02'],
    summary:'Leve 2 sucatas até a antena na próxima ilha. Procure nos caixotes ou em destroços submersos.',
    objectives:[{id:'antenna',kind:'landmark',target:'farol_antena',description:'Reparar a antena com 2 sucatas',count:1,scope:'world'}],
    rewards:{xp:70,credits:25,unlocks:['bússola_de_precisão']}, checkpoint:true,
    failPolicy:'O reparo só consome os materiais quando você tiver os dois.',
    dialogueOnComplete:{speaker:'Iara · rádio',lines:['Estou ouvindo vocês! Ajustei a bússola para mostrar o rumo exato em graus.',
      'Ainda ouço dois ecos. Faça uma leitura em cada lado da ilha marcada para localizar o farol.']}
  },
  {
    id:'F04', chapter:2, type:'side', title:'Dois ecos', requires:['F03'],
    summary:'Calibre primeiro a estação leste e depois a oeste, na mesma ilha. A dupla pode se dividir entre as estações.',
    objectives:[
      {id:'east',kind:'landmark',target:'farol_leste',description:'Medir o sinal a leste',count:1,scope:'world'},
      {id:'west',kind:'landmark',target:'farol_oeste',description:'Medir o sinal a oeste',count:1,scope:'world'}
    ],
    rewards:{xp:90,credits:35,unlocks:['radar_portátil']}, checkpoint:true,
    failPolicy:'A primeira leitura fica registrada no diário.',
    dialogueOnComplete:{speaker:'Iara · rádio',lines:['O radar portátil já mostra ilhas no minimapa, até fora da jangada.',
      'Encontrei a torre! Traga 3 pedras e 1 madeira para firmar a base e reacenda a luz.']}
  },
  {
    id:'F05', chapter:2, type:'side', title:'Uma luz para voltar', requires:['F04'],
    summary:'Reforce a base do farol com 3 pedras e 1 madeira. Com a luz acesa, as rotas de vela e motor ficam 15% mais rápidas.',
    objectives:[{id:'light',kind:'landmark',target:'farol_luz',description:'Acender o farol com 3 pedras e 1 madeira',count:1,scope:'world'}],
    rewards:{xp:125,credits:60,unlocks:['rotas_do_farol'],reputation:{faction:'farol',delta:10}}, checkpoint:true,
    failPolicy:'Reúna os materiais e volte até a torre.',
    dialogueOnComplete:{speaker:'Iara · rádio',lines:['Daqui já vejo a luz riscando o mar. Vou avisar as outras jangadas.',
      'Rota do Farol concluída. Com o leme e a vela ativa ou com o motor, você navega 15% mais rápido.']}
  }
];
