# ADR-002 — Arquitetura P2P para até 4 jogadores, Sinalização e TURN

## 1. Topologia para até 4 jogadores
- **Modelo Estrela**: 1 jogador atua como **Anfitrião (Host)** autoritativo e até 3 **Convidados (Guests)** mantêm cada um uma `RTCPeerConnection` (`PeerLink`) dedicada com o Host.
- **Estado por Peer**: Cada convidado é identificado por um `peerId` estável por sessão/token (`Map<string, PeerConnectionContext>`), mantendo inventário individual (`Inventory`), `IdempotencyLedger`, `BandwidthLimiter` (60 KB/s por canal) e fila de operações críticas independentes.
- **Orçamento de banda no Host**: Com 3 convidados ativos a 10–15 Hz de pose/combate e 2–4 Hz de economia/exploração incremental, o tráfego estimado de saída do Host fica entre **60 e 180 KB/s** (~0,5–1,5 Mbps), viável em conexões residenciais comuns.

## 2. Sinalização por código curto
- O GitHub Pages serve apenas arquivos estáticos HTTPS e **não** hospeda WebSockets ou estado de sala.
- Sem servidor próprio, o jogo mantém a troca manual SDP/ICE (oferta/resposta) funcional offline/estaticamente.
- Para códigos curtos (ex.: `MARE-4821`), é necessário um serviço externo leve em **WebSocket (WSS)** com salas efêmeras em memória, expiração automática (ex.: 10 min) e sem persistência de dados pessoais.

## 3. Limitações de STUN e uso de TURN opcional
- **STUN não garante conexão universal**: Redes móveis (CGNAT), roteadores com NAT simétrica e firewalls corporativos frequentemente bloqueiam conexões diretas apenas com STUN.
- **TURN opcional**: `PeerLink` aceita `iceServers` adicionais e `relayOnly` configurados em tempo de execução pelo usuário (com credenciais temporárias obtidas externamente). Nunca embutir segredos permanentes de TURN no bundle JavaScript público.
