export interface Ingredient {
  itemId: string;
  count: number;
}

export type BenchType = 'manual' | 'purificador' | 'churrasqueira' | 'construcao';

export type StructureKind =
  | 'fundacao'
  | 'borda_reforcada'
  | 'fundacao_metal'
  | 'piso_claro'
  | 'piso_escuro'
  | 'purificador'
  | 'churrasqueira'
  | 'cama'
  | 'rede_coleta'
  | 'vela'
  | 'ancora'
  | 'leme'
  | 'motor'
  | 'escada'
  | 'bandeira'
  | 'farol_nav'
  | 'radar'
  | 'parede'
  | 'porta'
  | 'janela'
  | 'corrimao'
  | 'piso_superior'
  | 'escada_interna'
  | 'telhado'
  | 'radio'
  | 'cobertura'
  | 'horta'
  | 'bau'
  | 'varanda'
  | 'telhado_plano'
  | 'reforco_estrutural'
  | 'estufa'
  | 'cozinha'
  | 'deposito'
  | 'plataforma_mergulho'
  | 'mesa_navegacao'
  | 'sala_maquinas';

export interface RecipeDef {
  id: string;
  name: string;
  description: string;
  bench: BenchType;
  ingredients: Ingredient[];
  outputItemId?: string;
  outputCount?: number;
  placesStructure?: StructureKind;
  structureMass?: number;
  requiresUnlock?: string;
}

export const RECIPES: RecipeDef[] = [
  {id:'build_fundacao_metal',name:'Fundação metálica',description:'Melhore uma fundação existente para 360 HP e maior capacidade de carga.',bench:'construcao',ingredients:[{itemId:'minerio_marinho',count:4},{itemId:'sucata',count:4}],placesStructure:'fundacao_metal'},
  {id:'build_piso_claro',name:'Piso de madeira clara',description:'Acabamento de madeira clara para uma fundação de madeira.',bench:'construcao',ingredients:[{itemId:'madeira',count:1}],placesStructure:'piso_claro'},
  {id:'build_piso_escuro',name:'Piso de madeira escura',description:'Acabamento escuro para uma fundação de madeira.',bench:'construcao',ingredients:[{itemId:'madeira',count:1}],placesStructure:'piso_escuro'},
  {id:'build_parede',name:'Parede de madeira',description:'Painel de cabine com colisão. R gira a peça.',bench:'construcao',ingredients:[{itemId:'madeira',count:3}],placesStructure:'parede',structureMass:12},
  {id:'build_porta',name:'Porta de cabine',description:'Abre e fecha com E/Ação. R define o lado.',bench:'construcao',ingredients:[{itemId:'madeira',count:4},{itemId:'sucata',count:1}],placesStructure:'porta',structureMass:14},
  {id:'build_janela',name:'Parede com janela',description:'Abertura para iluminação e visão.',bench:'construcao',ingredients:[{itemId:'madeira',count:3},{itemId:'plastico',count:1}],placesStructure:'janela',structureMass:12},
  {id:'build_corrimao',name:'Corrimão',description:'Proteção lateral de madeira.',bench:'construcao',ingredients:[{itemId:'madeira',count:2},{itemId:'corda',count:1}],placesStructure:'corrimao',structureMass:6},
  {id:'build_piso_superior',name:'Piso superior com pilares',description:'Plataforma a 2,4 m do convés, acessível por escada interna em célula adjacente.',bench:'construcao',ingredients:[{itemId:'madeira',count:5},{itemId:'corda',count:2}],placesStructure:'piso_superior',structureMass:24},
  {id:'build_escada_interna',name:'Escada interna',description:'Instale ao lado de piso superior; E/Ação sobe ou desce.',bench:'construcao',ingredients:[{itemId:'madeira',count:4},{itemId:'corda',count:1}],placesStructure:'escada_interna',structureMass:15},
  {id:'build_telhado',name:'Telhado inclinado',description:'Cobertura de madeira para cabines.',bench:'construcao',ingredients:[{itemId:'madeira',count:4},{itemId:'folha',count:3}],placesStructure:'telhado',structureMass:16},
  {id:'rec_combustivel',name:'Combustível artesanal',description:'Uma carga fornece até 60 segundos de motor em aceleração máxima.',bench:'manual',ingredients:[{itemId:'alga_marinha',count:3},{itemId:'plastico',count:1}],outputItemId:'combustivel',outputCount:1},
  {id:'rec_binoculo',name:'Binóculo',description:'Selecione e use para aproximar a visão (use novamente para voltar).',bench:'manual',ingredients:[{itemId:'plastico',count:3},{itemId:'sucata',count:2}],outputItemId:'binoculo',outputCount:1},
  {id:'build_motor',name:'Motor naval',description:'K/Motor para pilotar. E perto do motor ou usar combustível para abastecer. W/S e A/D.',bench:'construcao',ingredients:[{itemId:'minerio_marinho',count:6},{itemId:'sucata',count:8},{itemId:'madeira',count:4}],placesStructure:'motor',structureMass:65},
  {id:'build_escada',name:'Escada lateral',description:'Na borda, amplie o alcance de embarque. E/Ação na água.',bench:'construcao',ingredients:[{itemId:'madeira',count:3},{itemId:'corda',count:1}],placesStructure:'escada',structureMass:12},
  {id:'build_bandeira',name:'Bandeira de localização',description:'Mastro colorido para encontrar a jangada.',bench:'construcao',ingredients:[{itemId:'madeira',count:2},{itemId:'tecido',count:1}],placesStructure:'bandeira',structureMass:8},
  {id:'build_farol_nav',name:'Farol de navegação',description:'Ilumina a direção da proa. G/Farol liga ou desliga.',bench:'construcao',ingredients:[{itemId:'sucata',count:3},{itemId:'plastico',count:2},{itemId:'minerio_marinho',count:1}],placesStructure:'farol_nav',structureMass:15},
  {id:'build_radar',name:'Radar de exploração',description:'Detecta ilhas próximas mesmo sem descoberta prévia. E para ligar; consulte M.',bench:'construcao',ingredients:[{itemId:'minerio_marinho',count:4},{itemId:'sucata',count:5},{itemId:'plastico',count:3}],placesStructure:'radar',structureMass:28},
  {id:'rec_lanterna_mergulho',name:'Lanterna de mergulho',description:'Iluminação subaquática sem sombras extras.',bench:'manual',ingredients:[{itemId:'plastico',count:3},{itemId:'sucata',count:2},{itemId:'minerio_marinho',count:1}],outputItemId:'lanterna_mergulho',outputCount:1},
  {id:'rec_nadadeiras',name:'Nadadeiras',description:'Aumenta a velocidade de nado em 35%.',bench:'manual',ingredients:[{itemId:'plastico',count:4},{itemId:'alga_marinha',count:2},{itemId:'corda',count:1}],outputItemId:'nadadeiras',outputCount:1},
  {id:'rec_remo',name:'Remo de madeira',description:'Navegação manual desde o início, mesmo sem leme ou vela.',bench:'manual',ingredients:[{itemId:'madeira',count:2},{itemId:'plastico',count:1}],outputItemId:'remo',outputCount:1},
  {id:'rec_tanque_mergulho',name:'Tanque de mergulho',description:'Aumenta a capacidade de oxigênio para 90 segundos.',bench:'manual',ingredients:[{itemId:'plastico',count:5},{itemId:'sucata',count:4},{itemId:'minerio_marinho',count:2}],outputItemId:'tanque_mergulho',outputCount:1},
  {id:'rec_fibra_alga',name:'Fibra de algas',description:'Transforma algas em fibra.',bench:'manual',ingredients:[{itemId:'alga_marinha',count:2}],outputItemId:'fibra',outputCount:2},
  {
    id: 'rec_corda',
    name: 'Corda resistente',
    description: 'Trança fibras vegetais em corda firme.',
    bench: 'manual',
    ingredients: [{ itemId: 'fibra', count: 2 }],
    outputItemId: 'corda',
    outputCount: 1,
  },
  {
    id: 'rec_fibra_folha',
    name: 'Fibras de palmeira',
    description: 'Desfia folhas para obter fibras vegetais.',
    bench: 'manual',
    ingredients: [{ itemId: 'folha', count: 2 }],
    outputItemId: 'fibra',
    outputCount: 2,
  },
  {
    id: 'rec_tecido',
    name: 'Tecido trançado',
    description: 'Tecer fibras e plástico para velas e abrigo.',
    bench: 'manual',
    ingredients: [
      { itemId: 'fibra', count: 3 },
      { itemId: 'plastico', count: 1 },
    ],
    outputItemId: 'tecido',
    outputCount: 1,
  },
  {
    id: 'rec_gancho',
    name: 'Gancho de coleta',
    description: 'Ferramenta essencial para puxar recursos à deriva.',
    bench: 'manual',
    ingredients: [
      { itemId: 'madeira', count: 3 },
      { itemId: 'plastico', count: 2 },
    ],
    outputItemId: 'gancho',
    outputCount: 1,
  },
  {
    id:'rec_machado',name:'Machado de pedra',description:'Ferramenta para cortar coqueiros nas ilhas.',bench:'manual',
    ingredients:[{itemId:'madeira',count:3},{itemId:'pedra',count:2},{itemId:'corda',count:1}],
    outputItemId:'machado',outputCount:1,
  },
  {
    id: 'rec_lanca',
    name: 'Lança de madeira',
    description: 'Permite defender a jangada contra Mandíbula Branca.',
    bench: 'manual',
    ingredients: [
      { itemId: 'madeira', count: 5 },
      { itemId: 'corda', count: 2 },
    ],
    outputItemId: 'lanca',
    outputCount: 1,
  },
  {
    id: 'rec_martelo_reparo',
    name: 'Martelo de reparo',
    description: 'Conserta fundações e módulos danificados.',
    bench: 'manual',
    ingredients: [
      { itemId: 'madeira', count: 3 },
      { itemId: 'sucata', count: 1 },
      { itemId: 'corda', count: 1 },
    ],
    outputItemId: 'martelo_reparo',
    outputCount: 1,
  },
  {
    id: 'rec_vara_pesca',
    name: 'Vara de pesca',
    description: 'Pesque peixes frescos diretamente do convés.',
    bench: 'manual',
    ingredients: [
      { itemId: 'madeira', count: 3 },
      { itemId: 'corda', count: 2 },
    ],
    outputItemId: 'vara_pesca',
    outputCount: 1,
  },
  {
    id: 'rec_isca',
    name: 'Isca de peixe',
    description: 'Arremesse no mar para distrair o tubarão.',
    bench: 'manual',
    ingredients: [
      { itemId: 'peixe_cru', count: 1 },
      { itemId: 'corda', count: 1 },
    ],
    outputItemId: 'isca',
    outputCount: 1,
  },
  {
    id: 'rec_agua_pura',
    name: 'Purificar água (lote)',
    description: 'Destila água salgada em água doce potável.',
    bench: 'purificador',
    ingredients: [{ itemId: 'agua_salgada', count: 1 }],
    outputItemId: 'agua_pura',
    outputCount: 1,
  },
  {
    id: 'rec_peixe_assado',
    name: 'Assar peixe',
    description: 'Prepara peixe cru na churrasqueira.',
    bench: 'churrasqueira',
    ingredients: [{ itemId: 'peixe_cru', count: 1 }],
    outputItemId: 'peixe_assado',
    outputCount: 1,
  },
  {id:'rec_carne_assada',name:'Assar carne',description:'Prepare a carne da caça na churrasqueira.',bench:'churrasqueira',ingredients:[{itemId:'carne_crua',count:1}],outputItemId:'carne_assada',outputCount:1},
  // Construção naval na grade de 1m
  {
    id: 'build_fundacao',
    name: 'Fundação de madeira',
    description: 'Expande o convés da jangada (+100 de capacidade).',
    bench: 'construcao',
    ingredients: [
      { itemId: 'madeira', count: 2 },
      { itemId: 'plastico', count: 2 },
    ],
    placesStructure: 'fundacao',
    structureMass: 20,
  },
  {
    id: 'build_borda_reforcada',
    name: 'Reforço de borda',
    description: 'Adiciona uma moldura de aço à fundação existente: resistência de 100 para 220 HP. Não cria uma nova fundação.',
    bench: 'construcao',
    ingredients: [
      { itemId: 'madeira', count: 3 },
      { itemId: 'sucata', count: 2 },
    ],
    placesStructure: 'borda_reforcada',
    structureMass: 18,
  },
  {
    id: 'build_purificador',
    name: 'Purificador solar',
    description: 'Transforma água salgada em porções potáveis.',
    bench: 'construcao',
    ingredients: [
      { itemId: 'madeira', count: 4 },
      { itemId: 'plastico', count: 3 },
      { itemId: 'folha', count: 2 },
    ],
    placesStructure: 'purificador',
    structureMass: 25,
  },
  {
    id: 'build_churrasqueira',
    name: 'Churrasqueira',
    description: 'Assa peixes para recuperar mais fome e saúde.',
    bench: 'construcao',
    ingredients: [
      { itemId: 'madeira', count: 4 },
      { itemId: 'sucata', count: 2 },
    ],
    placesStructure: 'churrasqueira',
    structureMass: 22,
  },
  {
    id: 'build_cama',
    name: 'Cama simples',
    description: 'Permite descansar e define ponto de renascimento.',
    bench: 'construcao',
    ingredients: [
      { itemId: 'madeira', count: 5 },
      { itemId: 'tecido', count: 3 },
    ],
    placesStructure: 'cama',
    structureMass: 24,
  },
  {
    id: 'build_rede_coleta',
    name: 'Rede coletora',
    description: 'Captura automaticamente detritos que passam pela borda.',
    bench: 'construcao',
    ingredients: [
      { itemId: 'madeira', count: 4 },
      { itemId: 'corda', count: 4 },
      { itemId: 'sucata', count: 2 },
    ],
    placesStructure: 'rede_coleta',
    structureMass: 16,
  },
  {
    id: 'build_vela',
    name: 'Vela de navegação',
    description: 'Impulsiona a jangada conforme a direção do leme.',
    bench: 'construcao',
    ingredients: [
      { itemId: 'tecido', count: 8 },
      { itemId: 'madeira', count: 6 },
      { itemId: 'corda', count: 3 },
    ],
    placesStructure: 'vela',
    structureMass: 30,
  },
  {
    id: 'build_ancora',
    name: 'Âncora improvisada',
    description: 'Mantém a jangada parada. Acione com H ou botão Âncora antes de desembarcar.',
    bench: 'construcao',
    ingredients: [
      { itemId: 'sucata', count: 2 },
      { itemId: 'corda', count: 1 },
    ],
    placesStructure: 'ancora',
    structureMass: 35,
  },
  {
    id:'build_leme',name:'Leme de navegação',description:'Assuma o leme com E/Ação. Direcional ou W/S e A/D para navegar, inclusive em marcha à ré.',bench:'construcao',
    ingredients:[{itemId:'madeira',count:5},{itemId:'sucata',count:2},{itemId:'corda',count:2}],placesStructure:'leme',structureMass:22,
  },
  {
    id: 'build_radio',
    name: 'Rádio básico',
    description: 'Sintoniza frequências de emergência e a engenheira Lia.',
    bench: 'construcao',
    ingredients: [
      { itemId: 'madeira', count: 4 },
      { itemId: 'sucata', count: 2 },
      { itemId: 'bateria', count: 1 },
      { itemId: 'antena', count: 1 },
    ],
    placesStructure: 'radio',
    structureMass: 18,
  },
  {
    id: 'build_cobertura',
    name: 'Cobertura seca',
    description: 'Abrigo de palha contra chuva e calor.',
    bench: 'construcao',
    ingredients: [
      { itemId: 'madeira', count: 4 },
      { itemId: 'folha', count: 4 },
    ],
    placesStructure: 'cobertura',
    structureMass: 14,
  },
  {
    id: 'build_horta',
    name: 'Canteiro de cultivo',
    description: 'Cultive sementes salinas com água doce.',
    bench: 'construcao',
    ingredients: [
      { itemId: 'madeira', count: 4 },
      { itemId: 'plastico', count: 2 },
      { itemId: 'corda', count: 2 },
    ],
    placesStructure: 'horta',
    structureMass: 20,
  },
  {
    id: 'build_bau',
    name: 'Baú de convés',
    description: 'Armazena recursos extras da tripulação.',
    bench: 'construcao',
    ingredients: [
      { itemId: 'madeira', count: 6 },
      { itemId: 'sucata', count: 2 },
    ],
    placesStructure: 'bau',
    structureMass: 22,
  },
  {
    id: 'build_varanda',
    name: 'Varanda elevada',
    description: 'Plataforma externa com corrimão para o segundo ou terceiro andar.',
    bench: 'construcao',
    ingredients: [
      { itemId: 'madeira', count: 5 },
      { itemId: 'corda', count: 2 },
    ],
    placesStructure: 'varanda',
    structureMass: 20,
  },
  {
    id: 'build_telhado_plano',
    name: 'Telhado plano (terraço)',
    description: 'Cobertura plana transitável que permite construir um andar acima.',
    bench: 'construcao',
    ingredients: [
      { itemId: 'madeira', count: 5 },
      { itemId: 'plastico', count: 2 },
    ],
    placesStructure: 'telhado_plano',
    structureMass: 22,
  },
  {
    id: 'build_reforco_estrutural',
    name: 'Reforço estrutural',
    description: 'Pilares metálicos que aumentam a capacidade de carga (+50) e estabilidade.',
    bench: 'construcao',
    ingredients: [
      { itemId: 'minerio_marinho', count: 2 },
      { itemId: 'sucata', count: 3 },
      { itemId: 'madeira', count: 2 },
    ],
    placesStructure: 'reforco_estrutural',
    structureMass: 18,
  },
  {
    id: 'build_estufa',
    name: 'Estufa naval',
    description: 'Cultivo protegido contra tempestades com crescimento acelerado.',
    bench: 'construcao',
    ingredients: [
      { itemId: 'madeira', count: 6 },
      { itemId: 'plastico', count: 5 },
      { itemId: 'sucata', count: 2 },
    ],
    placesStructure: 'estufa',
    structureMass: 28,
  },
  {
    id: 'build_cozinha',
    name: 'Cozinha naval',
    description: 'Bancada coberta para assar carnes, peixes e preparar refeições.',
    bench: 'construcao',
    ingredients: [
      { itemId: 'madeira', count: 5 },
      { itemId: 'sucata', count: 4 },
      { itemId: 'minerio_marinho', count: 1 },
    ],
    placesStructure: 'cozinha',
    structureMass: 30,
  },
  {
    id: 'build_deposito',
    name: 'Depósito reforçado',
    description: 'Armário grande compartilhado para recursos da embarcação.',
    bench: 'construcao',
    ingredients: [
      { itemId: 'madeira', count: 8 },
      { itemId: 'sucata', count: 4 },
    ],
    placesStructure: 'deposito',
    structureMass: 32,
  },
  {
    id: 'build_plataforma_mergulho',
    name: 'Plataforma de mergulho',
    description: 'Prancha na borda da jangada que facilita entrada e retorno do mar.',
    bench: 'construcao',
    ingredients: [
      { itemId: 'madeira', count: 4 },
      { itemId: 'corda', count: 2 },
    ],
    placesStructure: 'plataforma_mergulho',
    structureMass: 14,
  },
  {
    id: 'build_mesa_navegacao',
    name: 'Mesa de navegação',
    description: 'Móvel de cabine com cartas marítimas para planejamento de rotas.',
    bench: 'construcao',
    ingredients: [
      { itemId: 'madeira', count: 5 },
      { itemId: 'tecido', count: 1 },
      { itemId: 'sucata', count: 1 },
    ],
    placesStructure: 'mesa_navegacao',
    structureMass: 16,
  },
  {
    id: 'build_sala_maquinas',
    name: 'Sala de máquinas',
    description: 'Compartimento técnico que reduz o desgaste e otimiza a propulsão.',
    bench: 'construcao',
    ingredients: [
      { itemId: 'minerio_marinho', count: 4 },
      { itemId: 'sucata', count: 6 },
      { itemId: 'madeira', count: 4 },
    ],
    placesStructure: 'sala_maquinas',
    structureMass: 45,
  },
];
