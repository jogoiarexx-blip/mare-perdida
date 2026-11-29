# Checkpoints — Maré Perdida: O Último Horizonte

| CP | Entrega | Status | Cenário / Evidência |
|---|---|---|---|
| CP00 | Bootstrap, arquitetura e catálogo de dados | APROVADO | `tsc --noEmit`, `vite build` (`base: './'`) e `recipes-and-data.test.ts` (validador DAG) aprovados |
| CP01 | Oceano e controlador (1ª/3ª pessoa, nado, colisão) | APROVADO | WebGL ativo (2560×947) em `vite preview`, sem erros de console, colisão local no convés e nado |
| CP02 | Coleta e inventário (gancho, stack, barra rápida) | APROVADO | `inventory.test.ts` (3/3) aprovado; gancho e barra rápida de 8 slots integrados |
| CP03 | Crafting, sobrevivência e HUD | APROVADO | `survival.test.ts` (2/2) aprovado; HUD verificada em runtime com vitais, purificador, churrasqueira e pesca |
| CP04 | Construção naval e flutuação | APROVADO | `structure-graph.test.ts` (3/3) aprovado; grade 1m, ghost verde/vermelho, massa/empuxo e âncora/vela |
| CP05 | Saves e recuperação (IndexedDB A/B, export/import) | APROVADO | `save-store.test.ts` (2/2) aprovado com fallback de slot A corrompido para B e export/import JSON |
| CP06 | Transporte P2P base | EM TESTE | Diagnóstico WebRTC no menu com convite/resposta manual, canal de dados e ping bidirecional. Ainda faltam sinalização por sala, reentrada por token e validação em redes distintas e com TURN. |
| CP07 | Autoridade e coop | PENDENTE | Depende do transporte e da sincronização autoritativa. |
| CP08 | Capítulo 1 (M01–M05, S001–S010, B01 Mandíbula Branca) | EM TESTE | Fluxo lógico validado em `quest-engine.test.ts` (2/2); pendente playthrough humano completo do chefe B01 em 3D |
| CP09 | Streaming e biomas | EM TESTE — etapa 6 | Setores de 128 m, ilhas determinísticas, LOD, descarregamento e solo navegável. Pendentes deltas persistentes, biomas, origem flutuante, perfil real e coop. |
| CP10 | Capítulos 2–3 | EM TESTE — etapa 1 | Fauna terrestre, combate, caça e loot persistente; missões M06–15, exploração submarina e chefes B02–03 ainda pendentes. |

## Evidências do CP06

- A base `3f9ef76` já servia o jogo pelo Pages e incluía os sistemas solo acima. A árvore desse commit ainda não tinha transporte WebRTC.
- Em Edge headless, dois contextos locais independentes (desktop e toque emulado, 390 × 844) rejeitaram um convite malformado, negociaram duas conexões reais, trocaram ping nos dois sentidos e detectaram o encerramento remoto. A segunda conexão usou um novo convite. Não houve teste entre redes, em celular físico ou via TURN.
- No mesmo teste, os dois contextos voltaram ao menu e abriram um novo mundo solo. No desktop, o diário abriu pelo teclado, o save manual foi concluído e o mundo pôde ser retomado após recarregar. Não houve playthrough de coleta, construção, colisões ou combate.
- `npm test` passou com 15 testes em 6 arquivos. `npm run build` passou com o aviso de tamanho do bundle inicial (168,08 kB gzip contra 167,17 kB na base). O código do diagnóstico carrega sob demanda (2,28 kB gzip). Esses tamanhos são do build local e não medem FPS.


### Melhoria visual — geometria procedural
- Personagem com colete, cabeça, braços e pernas animados; tubarão com silhueta curva, olhos, barbatanas e cauda animada.
- Convés com tábuas e travessas em uma malha compartilhada; vela curvada; barris, caixotes e garrafas com detalhes geométricos agrupados.
- Sem downloads novos de modelos ou texturas. Física, save, inventário e missões preservados. Testes de orçamento de triângulos adicionados; desempenho real e avaliação visual ainda pendentes de medição.


### Melhoria visual 2 — oceano e cenário marítimo
- Ondas e normais analíticas na GPU, cores e espuma procedural; atualização da CPU apenas por uniforms, sem alterar altura de onda da física. Perfis de 8.192 e 25.088 triângulos para a superfície.
- Casco com proa curva, cabine, corrimãos e boia com faixa e proteção da luz. LOD com histerese para detritos e detalhes do destroço; sombras de detritos somente até 28 m. Sem novos assets externos.
- Testes de orçamento e histerese adicionados. Compilação do shader no navegador, comparação de FPS e avaliação visual em dispositivos reais ainda pendentes.


### Melhoria visual 3 — equipamentos e ambiente
- Gancho curvo, rede com trama, purificador com tubulação, grelha, rádio com painel, cobertura com ripas e plantas com folhas. Templates de módulos compartilhados por tipo, inclusive após remoção/reconstrução; atualização de rotação e troca de tipo.
- Cardumes decorativos instanciados (12/30) visíveis abaixo da superfície e chuva em uma malha de segmentos (72/180). Sem entidades de gameplay ou novos assets. Testes de orçamento adicionados; validação visual e FPS reais pendentes.


### Melhoria de interface — ícones marítimos
- Catálogo SVG original e local para 23 itens, 12 construções, vitais, navegação, controles e diário; sem dependência de emoji para essas áreas.
- Barra rápida só reconstrói os oito botões quando inventário, durabilidade ou seleção mudam; ícones com cache, rótulos acessíveis e estilos responsivos. Testes de catálogo adicionados; inspeção visual no navegador pendente.


### Correção — retorno de fabricação/construção e sombras
- Substituído PCFSoftShadowMap removido por PCFShadowMap suportado. O aviso não era uma exceção fatal.
- Fechar painel por botão ou Esc retoma o loop e limpa entradas acumuladas; seleção de construção fecha antes de retomar, Esc prioriza painel aberto, controles touch não disparam ações através dos menus e falha de pointer lock não interrompe jogo. Reprodução manual em navegador ainda pendente.


### Correção visual — borda reforçada
- Moldura de aço aparente acima das tábuas, rebites e madeira escurecida, com geometria compartilhada e uma malha por reforço; preview de moldura no modo construção. Mantém a regra original de 100→220 HP ao reforçar uma fundação comum. Núcleo inicial preservado. Testes de geometria, visibilidade e resistência adicionados; validação visual no navegador pendente.


### Melhoria de construção — mira e feedback
- Interseção analítica com plano local do convés, respeitando inclinação, rotação e alcance de 5,5 m; preview atualizado após a câmera, revalidação no clique e mensagens específicas de bloqueio. Corrigida conversão horizontal da grade com rotação. Testes de seleção, materiais, limite e ocupação adicionados; teste manual PC/mobile pendente.


### Desempenho — lote de fundações, HUD e resolução
- Fundações e aros metálicos instanciados em dois lotes, cores por instância; matrizes só reenviadas quando muda estado visual. Prévia, módulos, saves e física preservados. HUD 10 Hz (12,5 Hz na construção), sem reescrever se conteúdo igual; menus pausados até 15 FPS; sombras 8/20 Hz; resolução adaptativa e opção baixa/alta em tempo real. Blur removido em tela touch. Testes unitários adicionados; FPS comparativo e testes reais de GPU/mobile pendentes.


### Desempenho 2 — CPU, consultas e detritos
- Sincronização estrutural completa deixa de ocorrer 20 vezes/s: construção, reparo, restauração e mordida atualizam a malha quando necessário; hortas atualizam apenas seu módulo. Busca de equipamentos e fundações próximas usa grade em bases grandes; redes numerosas consultam buckets de detritos, mantendo raio e ordem de coleta. Pool de meshes por tipo de detrito e mapa por ID evitam alocações e coleta duplicada; vetores temporários reutilizados e distâncias quadráticas. Testes de regressão adicionados. Medição real de FPS/GC e teste visual ainda pendentes.


### CP09.1 — primeira infraestrutura de mundo
- Chunks lógicos de 128 m, raios 1/2 e retenção por histerese, criação incremental e descarte de geometrias por ilha. Primeira ilha próxima (40,-67), demais por seed, margem entre setores, praia e terreno radial, coqueiros e pedras instanciados. LOD por distância, oceano acompanha jogador, colisão de altura no solo e bloqueio simples do centro da jangada em terra. Layout independente do carregamento e reconstruído com seed do save. Sem coleta terrestre, colisão de árvores/pedras, direção de navegação adicional, deltas ou origem flutuante nesta etapa. Testes de layout, 12 transições, triângulos e solo adicionados; teste manual e medição de memória/FPS pendentes.


### CP09.2 — recursos de ilhas
- 29 recursos por ilha (13 coqueiros, 10 rochas, 5 arbustos, 1 caixote), IDs determinísticos independentes da qualidade. Machado fabricável com 60 de durabilidade; coleta por E/Ação, inventário simulado antes da coleta para não perder recursos. Deltas de recursos esgotados no save, compatíveis com saves anteriores; remoção de instâncias e colisões após coleta, persistência entre streaming e troca de qualidade. Colisão horizontal por eixo com troncos, rochas e caixotes. Testes adicionados; inspeção visual, gameplay e FPS reais pendentes. Direção da jangada, formatos variados e ruínas completas ficam para a etapa seguinte.


### CP09.3 — navegação e descoberta
- Leme construível, controle direcional W/S/A/D e joystick touch, marcha à ré, âncora respeitada e rotação transportando o jogador sobre o convés. Colisão costeira testa centros das fundações, permitindo recuar de encalhes anteriores. Bússola com rumo cardinal e minimapa opcional M, 3×3 setores com neblina de descoberta e posição da jangada. Descobertas persistem em saves antigos/novos. Testes de navegação e mapa adicionados. Variedade de ilhas, ruínas, LOD de vegetação avançado e origem flutuante pendentes; validação manual e FPS pendentes.


### CP09.4 — biomas visuais e LOD de vegetação
- Quatro variantes determinísticas (tropical, rochosa, verde e arenosa), contorno irregular limitado ao raio original, perfis de relevo e paletas diferenciados. Primeira ilha mantém forma e altura originais; centros e IDs dos recursos preservados, com ajuste de altura conforme terreno. Mini mapa representa contornos e biomas. Ruínas baixas decorativas junto aos caixotes, sem interiores nem colisão própria. Vegetação tem três níveis com histerese: detalhada, geometria simplificada, oculta; materiais/geometrias compartilhados e descarte mantido. Testes de orçamento, limites e estabilidade adicionados; medição real e verificação visual pendentes. Origem flutuante e biomas com gameplay exclusivo serão etapas separadas.


### CP09.5 — geração em worker e observabilidade
- Worker opcional prepara arrays de terreno/normais/índices e dados determinísticos de recursos, transfere buffers, com até dois pedidos rastreados, descarte de respostas antigas e fallback local em erro/timeout. Setor do jogador prioritário e síncrono, fila reordenada somente ao mudar setor ou deslocar 16 m; inicialização reduzida a dois setores. Monitor opcional F3/FPS: FPS médio, p95, quadros lentos, draw calls, triângulos, contagem de geometrias/texturas, chunks, fila, ilhas, DPR e heap JS se suportado. Intervalo de quadro real para métricas e resolução, física continua com dt limitado. Testes de payload e métricas. Origem flutuante adiada; falta validar worker em browser real, memória GPU em bytes não disponível e não medida, profiling de transições e FPS em hardware real.


### CP09.6 — origem flutuante de renderização
- Origem gráfica próxima à câmera, ajustada em múltiplos de 128 m ao ultrapassar 512 m em X/Z. Simulação, saves, chunks, minimapa e recursos continuam em coordenadas globais double; transformação temporária da cena/câmera com restauração e atualização de sombras ao trocar origem. Fases das ondas e ripples reduzidas antes da GPU, partículas/cardumes/corda em buffers locais. Broadphase costeira conservadora evita testes de altura por fundação em mar aberto; perfis de altura sem alocação por consulta. F3 exibe origem e ajustes. Testes de invariância, exceção, onda e broadphase adicionados. Não é migração completa da simulação para coordenadas inteiras por setor; navegação extensa, shader e sombras em WebGL real, memória/FPS e P2P ainda precisam de validação.


### CP10.1 — fauna terrestre
- Dois caranguejos e um javali determinísticos por ilha; somente uma ilha ativa, patrulha/perseguição/preparação/recuperação/retorno, ataque com aviso e alcance, colisão básica com recursos. Lança com intervalo de 0,55 s contra fauna, corpo ocultado após 5 s e bolsa de carne persistente; mochila cheia mantém loot, save antigo compatível. Carne crua e assada, receita e interação na churrasqueira. Monitor F3 mostra fauna ativa. Testes de IA, orçamento, persistência e receita; verificação visual, FPS e campanha subsequente pendentes.


### CP10.2 — exploração submarina inicial
- Mergulho pela direção da câmera, subida por pulo, fundo procedural (~5–9 m), neblina subaquática, corais instanciados, algas/minério/destroços abertos coletáveis. Streaming de tiles de 64 m (até 9), geração incremental e descarte por distância. Tanque fabricável aumenta capacidade 45→90 s, recarga na superfície; coleta atômica e IDs persistentes nos saves. Testes adicionados. Predadores adicionais, interiores de destroços e missões pendentes; validação manual mobile e shader ainda necessária.


### Navegação acessível — remo e ancoragem
- Remo portátil fabricável (2 madeiras + 1 plástico), entregue em mundos novos; âncora inicial instalada e lançada nos mundos novos. Saves existentes não recebem itens ou módulos automaticamente, mas podem fabricar remo e âncora improvisada (2 sucatas + 1 corda). Botões Remar/Âncora/Vela, atalhos O/H/T, controle direcional, remo visual, indicação de estado e rumo/distância da jangada, retorno ao convés por E/Ação próximo à borda. Âncora impede deslocamento e rotação; salvamento existente preserva estado do módulo. Testes adicionados; gameplay desktop/mobile pendente.


### CP10.3 — naufrágios e perigos submersos
- Tubarão de recife, moreia e água-viva com IA local, ataque sinalizado, lança, LOD por distância, limite de três entidades e descarte ao sair da água. Predadores podem reaparecer ao retornar ao setor; não concedem loot para evitar duplicação. Casco procedural aberto nas extremidades, paredes laterais com colisão horizontal e baú raro persistente com relíquia Atlas; interiores simples, sem colisão vertical do teto. Lanterna com SpotLight sem sombra, ativação automática sob a água e toggle por uso; nadadeiras +35% no nado. Três contratos DIVE01–03, preservando IDs previstos do GDD; testes adicionados. Validação manual de controles, geometria/colisão dos naufrágios e FPS pendente.


### CP10.4 — navegação avançada
- Motor com combustível artesanal (60 s/carga, capacidade 180 s), pilotagem K/botão, consumo proporcional à aceleração/curva, âncora bloqueia propulsão, estado de combustível no módulo salvo. Escada lateral aumenta alcance de embarque perto da peça; bandeira visual; farol direcional sem sombras extras; binóculo com zoom alternável; radar mostra ilhas próximas e contornos no minimapa sem gravar descoberta. Novos modelos procedurais e receitas, três testes. Radar não detecta ainda destroços, bandeira sem marcador dedicado, combustível e equipamentos sujeitos a balanceamento; testes visuais e FPS pendentes.


### CP10.5a — cabines e piso elevado
- Sete peças construíveis: parede, porta interativa, janela, corrimão, piso superior com pilares, escada interna (E/Ação sobe/desce para plataforma adjacente) e telhado. Colisão horizontal de painéis orientados, piso superior a 2,61 m da origem da jangada, proteção básica contra atravessar plataforma ao pular, desmontagem da peça sem remover fundação. Modelos combinados e templates compartilhados. Mantido limite de um módulo por fundação, sem equipamentos no segundo andar; escada por interação, não subida contínua; fundação metálica e instancing de cabines ficam para CP10.5b. Corrigido teste de orçamento de copa após arte V5 (12 tris distante, 96 perto); três novos testes de arquitetura. Validação real de colisões/câmera e FPS pendente.


### CP10.5b — encaixes estruturais e materiais
- Quatro encaixes de parede por célula, uma cobertura/piso superior e um equipamento no centro. Migração automática dos módulos de saves anteriores; colisão, interação de portas, remoção por tipo/rotação e remoção de módulos após destruição da fundação ajustadas. Fundação metálica 360 HP, capacidade 160/massa 42, malha instanciada separada; acabamentos claro/escuro na madeira. Abrigo apenas sob cobertura próxima. Corrigida tipagem da textura V6. Ainda apenas dois níveis, escada por interação e sem instancing de paredes; móveis extras e iluminação interior pendentes. Testes de camadas e materiais adicionados.


### CP10.6a — campanha do Arquipélago Verde
- M06 Primeira terra (ancorar perto da primeira ilha e investigar nascente) e M07 Sementes do futuro (conversar com Bento e recuperar estoque agrícola) conforme GDD. Pontos determinísticos em terra, marcadores procedurais, direção/distância na bússola, interação E/Ação e estoque atômico. Progressos persistidos no motor de missões; reconciliação de saves anteriores que concluíram M05. Validador inclui novos capítulos e contratos. Dois testes. Bento é NPC fixo e a nascente é ponto narrativo, ainda sem sistema de abastecimento de água; M08–M10, S011–020 e chefe B02 continuam pendentes. Teste manual ainda necessário.


### MP-P2P-V6 — economia cooperativa completa
- Baús compartilhados de 16 slots (`ChestStorage.ts`) com migração automática de `storedItems` legado, preservação de durabilidade de ferramentas, depósito/retirada total ou unitária, divisão/combinação de pilhas e organização.
- Transferência direta de itens entre jogadores e troca de equipamentos no slot equipado/selecionado com validação de distância e espaço pelo anfitrião.
- Fabricação cooperativa (`craftShared`) combinando mochila + baús compartilhados e suporte a bancadas (`purificador`/`churrasqueira`) no coop.
- Protocolo autoritativo com `actionId` idempotente (`IdempotencyLedger`), controle de revisão (`revision` da mochila e `chestRevision` do baú), rejeição explícita com motivo (`reason`) e reenvio automático em `PresenceSession` após perda ou atraso de confirmação (até 3 tentativas).
- Validação em `tests/p2p-economy-v6.test.ts` (6 testes), `typecheck`, `vitest` (40 arquivos, 116 testes) e `vite build`. Teste manual em dois navegadores/redes reais e persistência cooperativa em IndexedDB (MP-P2P-V7) seguem pendentes.


### MP-P2P-V7 — salvamento cooperativo
- Schema atualizado (`SAVE_SCHEMA_VERSION = 2`) em `SaveStore.ts` com `mode: 'solo' | 'coop'`, `coopPeers` (inventário e posição individuais), `bossState` (`SharkBoss.serialize/restore`), `discoveredChunks`, `depletedIslandResources`, `depletedDiveResources` e `quests`.
- Separação completa entre slots solo (`slot_a`, `slot_b`, `checkpoint`) e cooperativos (`coop_slot_a`, `coop_slot_b`, `coop_checkpoint`), com backup rotativo A/B, checkpoint automático de missões, autosave a cada 90 s pelo anfitrião e fallback em cadeia (`coop_slot_a` -> `coop_slot_b` -> `coop_checkpoint`) contra corrupção.
- Migração automática (`migrateSaveData`) de saves antigos `schemaVersion: 1` preservando compatibilidade integral em `loadLatestValid` e `parseImportJson`.
- Menu de pausa do anfitrião em coop exibe botões para salvar manualmente e exportar JSON coop.
- Validação em `tests/p2p-save-v7.test.ts` (3 testes), `typecheck`, `vitest` e `vite build`. Teste manual de reconexão e continuação em dois navegadores reais segue pendente.


### MP-P2P-V8 — combate cooperativo
- Protocolo e autoridade de combate em `CombatProtocol.ts` e `CombatAuthority.ts` com validação de alcance, equipamento (`lanca`, `isca`, `martelo_reparo`), durabilidade e intervalo mínimo (`500 ms` via `CombatCooldownTracker`).
- Sincronização e interpolação suave de `SharkBoss`, `IslandFauna` (caranguejos/javalis + bolsas de loot sem duplicação) e `DivePredators` (tubarão de recife, moreia, água-viva) a 10 Hz em `PresenceSession.ts`.
- Escala de HP de chefe conforme número de jogadores (`1 + 0.55 * (n - 1)`), sem alterar vida atual retroativamente ao desconectar.
- Sistema de incapacitação (`hostDowned` / `guestDowned`) com janela de `60 s` e resgate cooperativo via `[E/Ação]`.
- Validação em `tests/p2p-combat-v8.test.ts` (4 testes), `typecheck`, `vitest` (42 arquivos, 123 testes) e `vite build`. Teste manual em dois navegadores reais segue pendente.


### MP-P2P-V9 — exploração cooperativa
- Protocolo e autoridade em `ExploreProtocol.ts` e `ExploreAuthority.ts` para coleta terrestre (`harvestIsland`), coleta submarina e naufrágios (`collectDive`), POIs compartilhados (`lootPoi`) e marcadores individuais (`setMarker`), com idempotência por `actionId`.
- Exploração simultânea em locais diferentes: `ChunkManager.harvestResourceById` e `DiveWorld.inspectNodeAt` resolvem nós determinísticos pelo ID mesmo quando o anfitrião está em outro setor, sincronizando `depletedIsland`, `depletedDive`, `lootedPois` e `discoveredChunks`.
- Bússola em coop exibe distância e rumo cardinal do companheiro; `minimapSvg` renderiza posição do parceiro (`#61e8ff`) e marcadores individuais (`KeyP` / `#ffd166` e `#7ef29a`).
- Missões cooperativas (`QuestEngine`) sincronizadas com o convidado, liberando a aba `Diário` (`KeyJ`) no coop.
- Validação em `tests/p2p-explore-v9.test.ts` (3 testes), `typecheck`, `vitest` (43 arquivos, 126 testes) e `vite build`. Teste manual em dois navegadores reais segue pendente.


### MP-P2P-V10 — conexão e recuperação
- Reconexão automática (`restartIce` no anfitrião quando `connectionState === 'disconnected'`) com janela de 20 s e instruções claras de recuperação manual após falha definitiva.
- Preservação do inventário: anfitrião mantém `guestInventory` + save rotativo `coop_slot_a/b`, e convidado grava backup local de sessão em `sessionStorage`.
- Indicadores de ping, jitter, perdas, instabilidade (`estavel` / `oscilando` / `instavel`) e taxa de banda (`KB/s`) na Sala P2P e na bússola/HUD.
- Reenvio automático de operações críticas (economia, combate e exploração), sincronização incremental por assinatura em `broadcastEconomy`/`broadcastExplore`, e `BandwidthLimiter` (60 KB/s por canal com prioridade para pacotes críticos).
- Suporte a servidor TURN opcional em tempo de execução (`PeerDiagnostic.ts` + `PeerLink.ts`), sem prometer conexão universal apenas com STUN; arquitetura para até 4 jogadores e sinalização por código curto documentada em `docs/ADR-002-p2p-escala-turn.md`.
- Validação em `tests/p2p-recovery-v10.test.ts` (2 testes), `typecheck`, `vitest` (44 arquivos, 128 testes) e `vite build`. Teste em redes distintas e via TURN real segue pendente.


### MP-CONSTRUÇÃO-01 — construção naval avançada
- Suporte a múltiplos andares (`level: 0 | 1 | 2` em `PlacedModule` e `moduleKey`), com equipamentos, móveis e paredes instaláveis em pisos superiores (`piso_superior`, `telhado_plano`, `varanda`), preservando compatibilidade com saves antigos.
- Subida física contínua em escadas internas (`stairRampY` em `Architecture.ts` + `Controller.ts`), colisões de paredes por nível (`wallOverlap`) e janelas com veneziana interativa (`janela`).
- Novas peças e receitas em `recipes.ts`, `RaftRenderer.ts` (templates compartilhados) e `Icons.ts`/`ItemArt.ts`: `varanda`, `telhado_plano`, `reforco_estrutural` (+50 capacidade), `estufa` (cultivo acelerado), `cozinha`, `deposito`, `plataforma_mergulho`, `mesa_navegacao` e `sala_maquinas`.
- Cálculo de centro de massa (`centerOfMass`) e estabilidade (`stabilityRatio`) em `StructureGraph.computeBuoyancy`.
- Validação em `tests/unit/advanced-construction.test.ts` (3 testes), `typecheck`, `vitest` (45 arquivos, 131 testes) e `vite build`. Inspeção visual 3D em navegador segue pendente.


### MP-OCEANO-01 — mundo marítimo vivo
- Regiões oceânicas determinísticas (`OceanRegions.ts`: `mar_calmo`, `recife`, `mar_aberto`, `zona_tempestuosa`), correntes marítimas direcionais (`oceanCurrentAt`) influenciando a deriva da jangada e dos detritos (`SectorManager`), e profundidades variáveis contínuas em `DiveLayout.seabedHeight`.
- Clima expandido (`Weather.ts`) com estado `'tempestade'` (`stormFactor = 1.0`, mar revolto, neblina densa e clarões de relâmpago sem luz extra), modulado pela região.
- Fauna marinha decorativa leve (`MarineAmbient.ts`): cardumes instanciados, golfinhos saltando, tartarugas marinhas e baleia periódica distante, mantendo orçamento reduzido de triângulos e respeitando perfil baixo.
- Novas espécies de tubarões em `DivePredators.ts` conforme profundidade (`tubarao_martelo` e `tubarao_abissal`).
- Streaming de estruturas marítimas (`MaritimeLandmarks.ts`, máximo 4 ativas com descarte automático e geometrias compartilhadas): `navio_abandonado`, `plataforma_petrolifera`, `estacao_cientifica`, `farol_abandonado` e `cidade_submersa`, exibidas na bússola quando próximas.
- Validação em `tests/unit/ocean-world.test.ts` (3 testes), `typecheck`, `vitest` (46 arquivos, 134 testes) e `vite build`. Inspeção visual 3D e FPS em hardware real seguem pendentes.
