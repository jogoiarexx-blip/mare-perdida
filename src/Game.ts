import * as THREE from 'three';
import { EventBus } from './core/EventBus';
import { WorldClock } from './core/Clock';
import { GameLoop } from './core/GameLoop';
import { AdaptiveResolution } from './core/RenderBudget';
import { PerformanceMonitor } from './core/PerformanceMonitor';
import { RenderOrigin } from './world/RenderOrigin';
import { IslandFauna } from './ai/IslandFauna';
import { ITEMS } from './data/items';
import { RECIPES, type RecipeDef, type StructureKind } from './data/recipes';
import { Inventory, type InventorySlot } from './player/Inventory';
import { SurvivalSystem, type Difficulty } from './player/Survival';
import { PlayerController } from './player/Controller';
import { HeldTools } from './player/HeldTools';
import {PresenceSession} from './net/PresenceSession';
import {COOP_FOUNDATIONS,COOP_MODULES} from './net/RaftProtocol';
import {
  buildShared,
  collectShared,
  craftShared,
  executeChestAction,
  IdempotencyLedger,
  swapPartnerSlot,
  transferToPartner,
} from './net/EconomyAuthority';
import {
  CombatCooldownTracker,
  executeCombatAction,
  REVIVE_RANGE,
  REVIVE_WINDOW_SEC,
} from './net/CombatAuthority';
import type { CombatState } from './net/CombatProtocol';
import { LIGHTHOUSE_QUESTS } from './data/quests';
import { currentSite, lighthouseRoute, routeHint, visitSite, withinReach, type LighthouseSite } from './world/LighthouseRoute';
import { LighthouseView } from './world/LighthouseView';
import { executeExploreAction, type ExploreActorContext } from './net/ExploreAuthority';
import type { ExploreAction, MapMarker } from './net/ExploreProtocol';
import {
  applyChestView,
  openChestInventory,
  serializeChestView,
  type ChestView,
} from './raft/ChestStorage';
import type {EconomyAction} from './net/EconomyProtocol';
import type {PeerLink} from './net/PeerLink';
import { HookController } from './player/HookAndTools';
import { cellKey, moduleKey, RaftGrid } from './raft/Grid';
import {isArchitecture,nearbyStair,adjacentUpper,nearDoor,UPPER_Y} from './raft/Architecture';
import { StructureGraph } from './raft/StructureGraph';
import { RaftRenderer } from './raft/RaftRenderer';
import { BuildTargetPicker, evaluateBuild, type BuildTarget } from './raft/BuildTarget';
import { nearestGridEntry, FlotsamBuckets } from './raft/GridQueries';
import { Visibility } from './render/Visibility';
import { SeaSky } from './render/SeaSky';
import { OceanRenderer,getWaveHeight } from './world/Ocean';
import { oceanCurrentAt, oceanZoneAt, oceanZoneLabel } from './world/OceanRegions';
import { MaritimeLandmarkManager } from './world/MaritimeLandmarks';
import { DiveWorld } from './world/DiveWorld';
import { DivePredators } from './ai/DivePredators';
import { seabedHeight,oxygenCapacity } from './world/DiveLayout';
import { ChunkManager } from './world/ChunkManager';
import { GreenCampaign, anchoredNearGreenIsland, type GreenPointId } from './world/GreenCampaign';
import {CAST_RANGE,findSchools,SCHOOL_NAMES} from './world/Shoals';
import { biomeLabel,chunkAt,islandForChunk } from './world/ChunkLayout';
import { Discovery,helmStep,paddleStep,motorStep,radarIsland,MOTOR_CAPACITY,FUEL_SECONDS,deckDistance,bearing,cardinal,headingDegrees,minimapSvg } from './world/Navigation';
import { WeatherSystem,weatherAt } from './world/Weather';
import { WaterEffects } from './world/WaterEffects';
import { SectorManager, type FlotsamEntity } from './world/SectorManager';
import { SharkBoss } from './ai/SharkBoss';
import { MarineAmbient } from './world/MarineAmbient';
import { QuestEngine } from './quests/QuestEngine';
import { SaveStore, SAVE_SCHEMA_VERSION, type GameOptions, type WorldSaveData } from './save/Store';
import { SoundFX } from './audio/SoundFX';
import { HUD } from './ui/HUD';
import { Modals, type PanelContext, type PanelTab } from './ui/Modals';

/**
 * Orquestrador do Vertical Slice de Maré Perdida: O Último Horizonte.
 */
export class Game {
  private readonly bus = new EventBus();
  private readonly clock = new WorldClock();
  private readonly store = new SaveStore();
  private readonly sfx = new SoundFX();

  private renderer!: THREE.WebGLRenderer;
  private resolution!: AdaptiveResolution;
  private activeQuality: GameOptions['quality'] | null = null;
  private hudElapsed=1;
  private shadowElapsed=1;
  private idleElapsed=1;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private ocean!: OceanRenderer;
  private readonly visibility=new Visibility();
  private readonly skyDome=new SeaSky();
  private ambient!: MarineAmbient;
  private waterFx!: WaterEffects;
  private weather!: WeatherSystem;
  private sector!: SectorManager;
  private chunks!: ChunkManager;
  private readonly groundAt=(x:number,z:number)=>this.chunks.groundHeight(x,z);
  private readonly lastCast={host:-Infinity,guest:-Infinity};
  private readonly partnerPosition=new THREE.Vector3();
  private landmarks!: MaritimeLandmarkManager;
  private readonly fauna=new IslandFauna();
  private dive!:DiveWorld;
  private readonly predators=new DivePredators();
  private readonly navLamp=new THREE.SpotLight(0xffe3a5,40,32,.45,.55,2);
  private binocular=false;
  private radarTimer=0;
  private radarTarget:ReturnType<typeof radarIsland>=null;
  private readonly diveLamp=new THREE.SpotLight(0xbdeaff,18,18,.6,.5,2);
  private lampEnabled=true;
  private readonly diveFog=new THREE.FogExp2(0x155065,.075);
  private readonly diveSky=new THREE.Color(0x155065);
  private readonly discovery=new Discovery();
  private readonly perf=new PerformanceMonitor();
  private readonly renderOrigin=new RenderOrigin();
  private perfElapsed=1;
  private helmKey:string|null=null;
  private rowing=false;
  private readonly paddleModel=new THREE.Group();
  private raftGrid = new RaftGrid(256);
  private raftRenderer = new RaftRenderer();
  private player!: PlayerController;
  private heldTools!: HeldTools;
  private hook!: HookController;
  private shark!: SharkBoss;
  private inventory = new Inventory(20);
  private survival = new SurvivalSystem();
  private quests!: QuestEngine;
  private hud!: HUD;
  private modals!: Modals;
  private loop!: GameLoop;

  private options: GameOptions;
  private worldId = `world_${Date.now()}`;
  private seed = 2089;
  private archipelago=false;
  private epoch = 1;
  private autosaveTimer = 0;
  private saveStatus = 'Salvo';
  private started = false;
  private peerSession:PresenceSession|null=null;
  private peerSynced=false;
  private peerInventoryReady=false;
  private guestInventory:Inventory|null=null;
  private activeChestId: string | null = null;
  private useChestsForCraft = true;
  private partnerEquippedSlot: InventorySlot | null = null;
  private peerLedger = new IdempotencyLedger();
  private combatCooldowns = new CombatCooldownTracker();
  private hostDowned = false;
  private hostDownedTimer = 0;
  private guestHp = 100;
  private guestDowned = false;
  private guestDownedTimer = 0;
  private lastCombatState: CombatState | null = null;
  private mapMarkers = new Map<'host' | 'guest', MapMarker>();

  // Flags persistentes de mundo
  private wreckLooted = false;
  private buoyInspected = false;
  private sharkRepelledCount = 0;

  // Estado de construção
  private buildRecipe: RecipeDef | null = null;
  private buildRotation = 0;
  private ghostTarget: BuildTarget | null = null;
  private readonly buildPicker = new BuildTargetPicker();
  private readonly flotsamBuckets=new FlotsamBuckets<FlotsamEntity>();
  private readonly netPosition=new THREE.Vector3();
  private readonly handPosition=new THREE.Vector3();
  private readonly localQuery=new THREE.Vector2();

  // Controles de entrada
  private keys = new Set<string>();
  private yawDeltaAccum = 0;
  private pitchDeltaAccum = 0;
  private touchMoveX = 0;
  private touchMoveY = 0;
  private touchJumpQueued = false;
  private lastDragLook: { x: number; y: number } | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly uiRoot: HTMLElement
  ) {
    this.options = this.store.loadOptions();
    this.initRenderer();
    this.initScene();
    this.initUI();
    this.applyOptions(this.options);
  }

  private initRenderer(): void {
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: this.options.quality === 'alto' });
    } catch {
      this.uiRoot.innerHTML = `<div style="padding:24px;color:#fff;font-family:sans-serif;">
        <h2>WebGL indisponível</h2>
        <p>Este navegador ou dispositivo não suporta WebGL/WebGL2 necessário para renderizar o oceano 3D.</p>
      </div>`;
      throw new Error('WebGL indisponível');
    }
    this.resolution = new AdaptiveResolution(this.options.quality==='baixo',this.isMobileDevice(),window.devicePixelRatio||1);
    this.renderer.setPixelRatio(this.resolution.scale*this.options.resolutionScale);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
  }

  private readonly lighthouse=new LighthouseView();
  private route:LighthouseSite[]=[];
  private receivedQuests=false;
  private readonly greenCampaign=new GreenCampaign();

  private initScene(): void {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(this.options.fov, window.innerWidth / window.innerHeight, 0.1, 240);

    const low = this.options.quality === 'baixo';
    this.activeQuality=this.options.quality;
    this.ocean = new OceanRenderer(!this.options.waterDetail,this.skyDome.noise);
    this.scene.add(this.ocean.mesh,this.skyDome.mesh);
    this.ambient = new MarineAmbient(this.scene, false);
    this.waterFx = new WaterEffects(this.scene);

    this.weather = new WeatherSystem(this.scene, !low);
    this.chunks=new ChunkManager(this.seed,low,true,this.skyDome.noise);
    this.scene.add(this.chunks.group);
    this.landmarks = new MaritimeLandmarkManager(this.seed);
    this.scene.add(this.landmarks.group);
    this.scene.add(this.fauna.group);
    this.scene.add(this.greenCampaign.group,this.lighthouse.group);this.greenCampaign.reset(this.seed);
    this.dive=new DiveWorld(this.seed,low,this.skyDome.noise);this.scene.add(this.dive.group,this.predators.group,this.diveLamp,this.diveLamp.target);this.diveLamp.visible=false;
    this.chunks.update(0,0,2);
    this.sector = new SectorManager(this.seed);
    this.scene.add(this.sector.group);
    this.sector.seedInitialFlotsam(0, 0);

    this.scene.add(this.raftRenderer.root,this.navLamp,this.navLamp.target);this.navLamp.visible=false;
    const paddleMat=new THREE.MeshStandardMaterial({color:0xa97843,roughness:.85});
    const shaft=new THREE.Mesh(new THREE.CylinderGeometry(.035,.045,1.45,6),paddleMat);
    const blade=new THREE.Mesh(new THREE.BoxGeometry(.25,.53,.055),paddleMat);blade.position.y=-.85;
    this.paddleModel.add(shaft,blade);this.paddleModel.visible=false;this.scene.add(this.paddleModel);
    this.raftRenderer.syncWithGrid(this.raftGrid);

    this.player = new PlayerController(this.scene);
    this.heldTools = new HeldTools(this.scene);
    this.player.moveToRaftSafe(this.raftRenderer, this.raftGrid);

    this.hook = new HookController(this.scene);
    this.shark = new SharkBoss(this.scene, this.bus);

    this.quests = new QuestEngine(this.bus);
    this.bindGameEvents();
  }

  private bindGameEvents(): void {
    this.bus.on('notification', ({ text, kind }) => this.hud.pushToast(text, kind));
    this.bus.on('bossResolved', ({ bossId }) => {
      if (bossId === 'B01') {
        this.sharkRepelledCount += 1;
        this.sfx.playRadio();
        void this.saveWorld('checkpoint');
      }
    });

    this.bindQuestEvents();
  }

  private resetQuestEngine(){
    this.lastCast.host=this.lastCast.guest=-Infinity;
    this.route=lighthouseRoute(this.seed,this.archipelago);
    this.quests.dispose();
    this.quests = new QuestEngine(this.bus, undefined, this.archipelago);
    this.bindQuestEvents();
  }
  private bindQuestEvents(){
    this.quests.onReward((q) => {
      for (const item of q.rewards.items ?? []) {
        const res = this.inventory.addItem(item.itemId, item.count);
        if (res.overflow > 0) {
          this.hud.pushToast(`Mochila cheia: ${res.overflow}x ${ITEMS[item.itemId]?.name} aguardando espaço.`, 'warn');
        }
      }
      if (q.checkpoint) {
        void this.saveWorld('rotating');
      }
    });

    this.quests.onDialogue((speaker, lines) => {
      this.sfx.playRadio();
      this.hud.enqueueDialogue(speaker, lines);
    });

    this.quests.setStateSnapshotProvider(() => {
      const inventoryCounts: Record<string, number> = {};
      const slots=this.peerSession?.host&&this.guestInventory
        ? [...this.inventory.slots,...this.guestInventory.slots] : this.inventory.slots;
      for (const s of slots) {
        if (s) inventoryCounts[s.itemId] = (inventoryCounts[s.itemId] ?? 0) + s.count;
      }
      const placedModuleKinds = new Set<string>();
      for (const m of this.raftGrid.modules.values()) {
        placedModuleKinds.add(m.kind);
      }
      return {
        inventoryCounts,
        repelled:this.sharkRepelledCount>0,
        foundationCount: this.raftGrid.foundations.size,
        placedModuleKinds,
      };
    });
  }

  private initUI(): void {
    this.hud = new HUD(this.uiRoot);
    this.modals = new Modals(this.uiRoot);

    this.hud.onSelectHotbar = (i) => {
      this.inventory.selectHotbar(i);
    };
    this.hud.onOpenPanel = (tab) => this.openPanel(tab);
    this.hud.onOpenMenu = () => this.openPauseMenu();
    this.hud.onNavigation=(action)=>{
      if(!this.started||this.modals.isOpen())return;
      if(this.peerSession&&!this.peerSession.host&&action!=='ancora'){
        this.hud.pushToast('O anfitrião pilota. Você pode usar a âncora ou abastecer o motor.','info');
        return;
      }
      if(action==='row')this.toggleRowing();
      else if(action==='motor')this.toggleMotor();
      else if(action==='farol_nav')this.toggleEquipment('farol_nav');
      else this.toggleNavModule(action);
    };
    this.hud.onPerformanceChange=visible=>{this.options.showFps=visible;this.store.saveOptions(this.options);};
    this.hud.onTouchMove = (x, y) => {
      this.touchMoveX = x;
      this.touchMoveY = y;
    };
    this.hud.onTouchAction = (action) => {
      if (!this.started || this.modals.isOpen()) return;
      if(action==='rotate'&&this.buildRecipe){this.buildRotation=(this.buildRotation+1)%4;this.updateBuildGhost();return;}
      if(action==='cancel'){this.exitBuildMode();return;}
      if (action === 'jump') this.touchJumpQueued = true;
      else if (action === 'interact') {if(!this.hud.advanceDialogue())this.handleInteract();}
      else if (action === 'use') this.handlePrimaryUse();
      else if (action === 'build') this.openPanel('construcao');
    };

    this.bindInputListeners();
  }

  private bindInputListeners(): void {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    window.addEventListener('keydown', (e) => {
      if (!this.started){if(e.code==='Escape'&&!e.repeat)this.modals.closeMainSettings();return;}
      if (e.code === 'Escape') {
        if (e.repeat) return;
        if (this.modals.isOpen()) {
          this.modals.closeAll();
          this.resumeAfterMenu();
        } else if(this.helmKey||this.rowing){
          this.helmKey=null;this.rowing=false;this.resetMenuInput();
        } else if (this.buildRecipe) {
          this.exitBuildMode();
        } else {
          this.openPauseMenu();
        }
        return;
      }

      if (this.modals.isOpen()) return;
      this.keys.add(e.code);
      if(this.peerSession&&!['KeyV','F3','KeyM','KeyP','KeyJ','KeyE','KeyH','KeyB','KeyF','KeyR','KeyI',...(this.peerSession.host?['KeyX','KeyO','KeyT','KeyG','KeyK']:[])].includes(e.code)&&!/^Digit[1-8]$/.test(e.code))return;

      if(e.code==='F3'&&!e.repeat){e.preventDefault();this.hud.togglePerformance();}
      else if(e.code==='KeyO'&&!e.repeat){this.toggleRowing();}
      else if(e.code==='KeyH'&&!e.repeat){this.toggleNavModule('ancora');}
      else if(e.code==='KeyT'&&!e.repeat){this.toggleNavModule('vela');}
      else if(e.code==='KeyK'&&!e.repeat){this.toggleMotor();}
      else if(e.code==='KeyG'&&!e.repeat){this.toggleEquipment('farol_nav');}
      else if (e.code === 'KeyM'&&!e.repeat) {this.hud.toggleMinimap();}
      else if (e.code === 'KeyP' && !e.repeat) {
        const owner: 'host' | 'guest' = this.peerSession && !this.peerSession.host ? 'guest' : 'host';
        const mx = Math.round(this.player.position.x * 10) / 10;
        const mz = Math.round(this.player.position.z * 10) / 10;
        if (this.peerSession && !this.peerSession.host) {
          this.exploreAction({kind:'setMarker',x:mx,z:mz});
          return;
        } else {
          this.mapMarkers.set(owner, { owner, x: mx, z: mz });
        }
        this.hud.pushToast('Marcador fixado no mapa!', 'info');
      }
      else if (e.code === 'KeyE'&&!e.repeat) {
        if (!this.hud.advanceDialogue()) this.handleInteract();
      } else if (e.code === 'KeyF') {
        this.handlePrimaryUse();
      } else if (e.code === 'KeyR' && this.buildRecipe) {
        this.buildRotation = (this.buildRotation + 1) % 4;
      } else if (e.code === 'KeyX' && this.buildRecipe) {
        this.handleDemolishAtGhost();
      } else if (e.code === 'KeyV') {
        const third = this.player.toggleCameraMode();
        this.hud.pushToast(third ? 'Câmera: 3ª pessoa' : 'Câmera: 1ª pessoa', 'info');
      } else if (e.code === 'KeyI') {
        this.openPanel('mochila');
      } else if (e.code === 'KeyB') {
        if (this.buildRecipe) this.exitBuildMode();
        else this.openPanel('construcao');
      } else if (e.code === 'KeyJ') {
        this.openPanel('diario');
      } else if (e.code.startsWith('Digit')) {
        const num = Number(e.code.replace('Digit', ''));
        if (num >= 1 && num <= 8) this.inventory.selectHotbar(num - 1);
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.lastDragLook = null;
      this.touchMoveX = 0;
      this.touchMoveY = 0;
      this.touchJumpQueued = false;
    });

    this.canvas.addEventListener('click', (event) => {
      if (!this.started || this.modals.isOpen()) return;
      if (event instanceof PointerEvent && event.pointerType === 'touch') return;
      if (document.pointerLockElement !== this.canvas && !this.isMobileDevice()) {
        // A captura pode ser rejeitada após Esc ou quando o navegador não a permite.
        try { void Promise.resolve(this.canvas.requestPointerLock?.()).catch(() => {}); } catch { /* arrastar continua disponível */ }
      }
      this.handlePrimaryUse();
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.started || this.modals.isOpen()) return;
      const sens = 0.0022 * this.options.mouseSensitivity;
      if (document.pointerLockElement === this.canvas) {
        this.yawDeltaAccum += e.movementX * sens;
        this.pitchDeltaAccum += e.movementY * sens;
      }
    });

    // Arrastar toque/mouse para olhar quando PointerLock não está ativo (mobile / fallback)
    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch' || document.pointerLockElement !== this.canvas) {
        this.canvas.setPointerCapture(e.pointerId);
        this.lastDragLook = { x: e.clientX, y: e.clientY };
      }
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.lastDragLook || document.pointerLockElement === this.canvas || this.modals.isOpen()) return;
      const sens = 0.003 * this.options.mouseSensitivity;
      this.yawDeltaAccum += (e.clientX - this.lastDragLook.x) * sens;
      this.pitchDeltaAccum += (e.clientY - this.lastDragLook.y) * sens;
      this.lastDragLook = { x: e.clientX, y: e.clientY };
    });
    this.canvas.addEventListener('lostpointercapture',()=>{this.lastDragLook=null;});
    this.canvas.addEventListener('pointerup', () => {
      this.lastDragLook = null;
    });
    this.canvas.addEventListener('pointercancel', () => {
      this.lastDragLook = null;
    });
  }

  async boot(): Promise<void> {
    this.loop = new GameLoop({
      onFixedUpdate: (dt) => this.fixedUpdate(dt),
      onRender: (_alpha, frameDt) => this.render(frameDt),
    });
    this.loop.paused = true;
    this.hud.setTitleScreen(true);

    const saved = await this.store.loadLatestValid();
    this.modals.showMainMenu({
      hasSave: Boolean(saved),
      saveDay:saved?.data.clock.dayCount,
      getOptions:()=>this.options,
      onOptionsChanged:opts=>this.applyOptions(opts),
      onContinue: () => {
        if (saved) {
          this.restoreFromSave(saved.data);
          if (saved.recoveredFromCorruption) {
            this.hud.pushToast('Slot principal corrompido: recuperado pelo backup secundário!', 'warn');
          }
          this.startPlay();
        }
      },
      onNewWorld: (diff) => {
        this.startNewWorld(diff);
        this.startPlay();
      },
      onPeerPlay:link=>{ void this.startPeerTest(link); },
      onImportJson: (raw) => {
        const res = this.store.parseImportJson(raw);
        if (!res.ok) {
          this.hud.pushToast(res.error, 'danger');
          return;
        }
        this.restoreFromSave(res.data);
        void this.saveWorld('rotating');
        this.startPlay();
        this.hud.pushToast('Save importado com sucesso!', 'success');
      },
    });
  }

  private async startPeerTest(link:PeerLink):Promise<void>{
    if(!link.presenceReady||link.sharedSeed===null)return;
    // Sessão cooperativa usa slots dedicados (coop_slot_a/b/checkpoint), isolados dos saves solo.
    this.receivedQuests=false;
    this.peerLedger=new IdempotencyLedger();
    this.peerSession=new PresenceSession(link,this.scene);
    this.peerSynced=link.role==='host';
    this.peerInventoryReady=link.role==='host';
    if(link.role==='host'){
      const savedCoop = await this.store.loadLatestValid('coop');
      if (savedCoop) {
        this.restoreFromSave(savedCoop.data);
        this.raftGrid.maxFoundations = COOP_FOUNDATIONS;
        const guestSaved = savedCoop.data.coopPeers?.guest_1;
        this.guestInventory = guestSaved ? Inventory.deserialize(guestSaved.inventory) : new Inventory(20);
        this.saveStatus = savedCoop.recoveredFromCorruption ? 'Coop recuperado (backup)' : 'Coop carregado';
        this.hud.pushToast(
          savedCoop.recoveredFromCorruption
            ? 'Save coop corrompido recuperado do backup!'
            : 'Mundo cooperativo retomado!',
          savedCoop.recoveredFromCorruption ? 'warn' : 'success'
        );
      } else {
        this.startNewWorld('historia',link.sharedSeed);
        this.raftGrid.maxFoundations=COOP_FOUNDATIONS;
        for(const [id,count] of [['madeira',80],['plastico',40],['sucata',20],['corda',20],['tecido',20],['folha',20],['minerio_marinho',10]] as const)this.inventory.addItem(id,count);
        this.guestInventory=this.inventory.clone();
        this.saveStatus='Coop · pronto para salvar';
        void this.saveWorld('rotating');
        this.hud.pushToast('Cooperativo iniciado. Sigam o losango dourado até a mala de Iara.', 'info');
      }
    } else {
      this.startNewWorld('historia',link.sharedSeed);
      this.raftGrid.maxFoundations=COOP_FOUNDATIONS;
      this.guestInventory=null;
      this.saveStatus='Coop · gerido pelo anfitrião';
      this.hud.pushToast('Conectado ao anfitrião. O diário da dupla fica em J.', 'info');
    }
    // O anfitrião já foi posicionado pelo save ou pelo novo mundo.
    if(link.role==='guest')this.player.position.set(1.05,.65,.45);
    this.player.velocity.set(0,0,0);
    this.hostDowned = false;
    this.hostDownedTimer = 0;
    this.guestHp = 100;
    this.guestDowned = false;
    this.guestDownedTimer = 0;
    this.lastCombatState = null;
    this.shark.setPlayerCount(2);
    this.shark.mesh.visible = true;
    this.shark.warningRing.visible = false;
    this.startPlay();
  }

  private startNewWorld(difficulty: Difficulty,sharedSeed?:number): void {
    this.worldId = `world_${Date.now()}`;
    this.waterFx.reset();
    this.renderOrigin.reset();this.renderer.shadowMap.needsUpdate=true;
    this.seed = sharedSeed ?? Math.floor(Math.random() * 900000) + 100000;
    this.archipelago=true;
    this.chunks.reset(this.seed,this.options.quality==='baixo',[],this.archipelago);this.landmarks.reset(this.seed,this.archipelago);this.greenCampaign.reset(this.seed);
    this.fauna.reset();this.predators.reset();this.lampEnabled=true;this.dive.reset(this.seed,this.options.quality==='baixo',[],this.archipelago);
    this.discovery.reset();this.discovery.visit(0,0);this.helmKey=null;this.rowing=false;this.binocular=false;this.radarTimer=0;this.radarTarget=null;
    this.chunks.update(0,0,9);
    this.epoch = 1;
    this.clock.restore({ tick: 0, elapsedSeconds: 0, timeOfDay: 0.35, dayCount: 1 });
    this.raftGrid = new RaftGrid(this.options.quality === 'baixo' ? 64 : 256);
    // A jangada inicial fica à deriva; a âncora é construída com recursos pelo jogador.
    this.raftRenderer.x = 0;
    this.raftRenderer.z = 0;
    this.raftRenderer.heading = 0;
    this.raftRenderer.syncWithGrid(this.raftGrid);

    this.inventory = new Inventory(20);
    // Suprimento inicial leve para garantir primeiros passos sem travar
    this.inventory.addItem('agua_pura', 1);
    this.inventory.addItem('peixe_assado', 1);
    this.inventory.addItem('remo',1);

    this.survival = new SurvivalSystem();
    this.survival.difficulty = difficulty;
    this.wreckLooted = false;
    this.buoyInspected = false;
    this.sharkRepelledCount = 0;
    this.shark.restore(undefined,this.raftRenderer,this.groundAt);

    this.resetQuestEngine();
    this.quests.syncFoundationCount(this.raftGrid.foundations.size);

    this.player.moveToRaftSafe(this.raftRenderer, this.raftGrid);
    if(!this.peerSession)this.quests.triggerInitialDialogues();
    if(!this.peerSession)this.hud.pushToast('Jangada à deriva. Fabrique uma âncora no menu B: 2 sucatas e 1 corda.', 'info');
  }

  private restoreFromSave(data: WorldSaveData): void {
    this.renderOrigin.reset();this.renderer.shadowMap.needsUpdate=true;
    this.worldId = data.worldId;
    this.seed = data.seed;
    this.archipelago=data.islandVersion===2;
    this.epoch = data.epoch;
    this.clock.restore(data.clock);
    this.raftRenderer.x = data.raftTransform.x;
    this.raftRenderer.z = data.raftTransform.z;
    this.raftRenderer.heading = data.raftTransform.heading;
    this.raftGrid.restore(data.raft);
    this.raftRenderer.syncWithGrid(this.raftGrid);
    this.inventory = Inventory.deserialize(data.inventory);
    this.survival.restore(data.survival);
    this.resetQuestEngine();
    this.quests.restore(data.quests);this.greenCampaign.reset(this.seed);
    this.wreckLooted = data.worldFlags.wreckLooted;
    this.buoyInspected = data.worldFlags.buoyInspected;
    this.sharkRepelledCount = data.worldFlags.sharkRepelledCount;

    this.waterFx.reset();
    this.player.position.set(data.playerPosition.x, data.playerPosition.y, data.playerPosition.z);
    this.chunks.reset(this.seed,this.options.quality==='baixo',data.depletedIslandResources??[],this.archipelago);
    this.landmarks.reset(this.seed,this.archipelago);
    this.fauna.reset(data.animalDeltas??[]);this.predators.reset();this.lampEnabled=true;this.dive.reset(this.seed,this.options.quality==='baixo',data.depletedDiveResources??[],this.archipelago);
    this.discovery.reset(data.discoveredChunks??[]);this.discovery.visit(this.player.position.x,this.player.position.z);this.helmKey=null;this.rowing=false;this.binocular=false;this.radarTimer=0;this.radarTarget=null;
    this.chunks.update(this.player.position.x,this.player.position.z,2);
    this.shark.restore(data.bossState,this.raftRenderer,this.groundAt);

    for (const poi of this.sector.pois) {
      if (poi.id === 'destrocos_radio') poi.looted = this.wreckLooted;
      if (poi.id === 'boia_vermelha') poi.looted = this.buoyInspected;
    }
  }

  private startPlay(): void {
    this.started = true;
    this.hud.setTitleScreen(false);
    this.loop.start();
    this.sfx.startAmbience();
    this.loop.paused = false;
    this.modals.closeAll();
    if(!this.peerSession||this.peerSession.host)this.quests.reconcileUnlockedQuests();
  }

  private fixedUpdate(dt: number): void {
    if (!this.started) return;

    this.chunks.update(this.player.position.x,this.player.position.z);
    this.dive.update(this.player.position.x,this.player.position.z,this.player.inWater);
    this.discovery.visit(this.player.position.x,this.player.position.z);
    const m06=this.quests.states.get('M06');
    if((!this.peerSession||this.peerSession.host)&&m06?.status==='ACTIVE'&&!m06.progress.m06_anchor&&anchoredNearGreenIsland(this.seed,this.raftRenderer.x,this.raftRenderer.z,this.raftGrid.isAnchorDropped()))this.bus.emit('landmarkReached',{landmarkId:'green_anchor'});
    const finished=this.quests.states.get('F05')?.status==='COMPLETED';
    this.lighthouse.update(finished?this.route.at(-1):currentSite(this.route,this.quests),finished,
      this.player.position.x,this.player.position.z,this.clock.elapsedSeconds);
    this.greenCampaign.update(this.seed,this.player.position.x,this.player.position.z,this.greenTarget());
    const peer=this.peerSession;
    if(peer&&!peer.host){
      const snapshot=peer.takeGrid();
      if(snapshot){
        const prevChests = new Map<string, ChestView>();
        for (const m of this.raftGrid.modules.values()) {
          if (m.kind === 'bau') prevChests.set(m.id, serializeChestView(m));
        }
        this.raftGrid.restore(snapshot.grid);
        for (const cv of prevChests.values()) applyChestView(this.raftGrid, cv);
        this.raftRenderer.syncWithGrid(this.raftGrid);
      }
      const retryMsg = peer.pollEconomyRetry();
      if (retryMsg) this.hud.pushToast(retryMsg, 'warn');
      peer.pollCriticalRetries();
      const wasBusy=peer.economyBusy;
      const economy=peer.takeEconomy();if(economy){
        if(wasBusy&&!peer.economyBusy){this.hud.pushToast(economy.ok?'Ação confirmada pelo anfitrião.':(economy.reason??'Ação recusada: recurso, distância ou estoque inválido.'),economy.ok?'success':'warn');}
        let chestChanged = false;
        if (economy.chests) {
          for (const cv of economy.chests) {
            if (applyChestView(this.raftGrid, cv)) chestChanged = true;
          }
        }
        this.partnerEquippedSlot = economy.partnerSlot ?? null;
        const changed=!this.peerInventoryReady||economy.inventory.revision!==this.inventory.revision||chestChanged;
        if(changed){
          const selected=this.inventory.selectedHotbar;
          this.inventory=Inventory.deserialize(economy.inventory);
          this.inventory.selectHotbar(selected);
          this.modals.refreshIfOpen(this.buildPanelContext());
          try { sessionStorage.setItem('mare_coop_guest_inv_backup', JSON.stringify(economy.inventory)); } catch {}
        }
        this.peerInventoryReady=true;
        this.sector.applyFloatViews(economy.floats,this.clock.elapsedSeconds,this.weather.stormFactor);
      }
      const combat = peer.takeCombatState();
      if (combat) {
        this.lastCombatState = combat;
        this.hostDowned = combat.hostDowned;
        this.guestDowned = combat.guestDowned;
        this.survival.health = combat.guestHp;
        if (!combat.ok && combat.reason) {
          this.hud.pushToast(combat.reason, 'warn');
        }
      }
      if (this.lastCombatState) {
        this.shark.applyNetworkSnapshot(this.lastCombatState.shark, dt, this.clock.elapsedSeconds);
        this.fauna.applyNetworkSnapshot(this.lastCombatState.fauna, dt);
        this.predators.applyNetworkSnapshot(
          this.lastCombatState.predators,
          dt,
          this.options.quality === 'baixo'
        );
      }
      const explore = peer.takeExploreState();
      const notice=peer.takeExploreNotice();
      if(notice)this.hud.pushToast(notice,'warn');
      if (explore) {
        // O convite muda a cada conexão. O anfitrião pode ter restaurado outro mundo.
        const world=explore.world;
        if(world && (world.seed!==this.seed || (world.islandVersion===2)!==this.archipelago)){
          this.seed=world.seed;
          this.archipelago=world.islandVersion===2;
          const low=this.options.quality==='baixo';
          this.chunks.reset(this.seed,low,explore.depletedIsland,this.archipelago);
          this.dive.reset(this.seed,low,explore.depletedDive,this.archipelago);
          this.landmarks.reset(this.seed,this.archipelago);
          this.greenCampaign.reset(this.seed);
          this.radarTarget=null;this.radarTimer=0;
          this.resetQuestEngine();
        }
        this.discovery.reset(explore.discoveredChunks);
        this.chunks.applyNetworkDepleted(explore.depletedIsland);
        this.dive.applyNetworkUsed(explore.depletedDive);
        for (const poi of this.sector.pois) {
          if (explore.lootedPois.includes(poi.id)) poi.looted = true;
        }
        this.wreckLooted = explore.lootedPois.includes('destrocos_radio');
        this.buoyInspected = explore.lootedPois.includes('boia_vermelha');
        this.mapMarkers.clear();
        for (const m of explore.markers) this.mapMarkers.set(m.owner, m);
        const before=this.quests.serialize();
        this.quests.restore(explore.quests);
        if(this.receivedQuests){
          for(const q of LIGHTHOUSE_QUESTS){
            if(before.states[q.id]?.status!=='COMPLETED'&&this.quests.states.get(q.id)?.status==='COMPLETED'){
              this.hud.pushToast('Missão da dupla concluída · '+q.title,'success');
              this.sfx.playRadio();
              if(q.dialogueOnComplete)this.hud.enqueueDialogue(q.dialogueOnComplete.speaker,q.dialogueOnComplete.lines);
            }
          }
        }
        this.receivedQuests=true;
        if(JSON.stringify(before.states)!==JSON.stringify(explore.quests.states))this.modals.refreshIfOpen(this.buildPanelContext());
      }
    }
    this.clock.advance(dt);
    this.weather.setWeather(weatherAt(this.seed,this.clock.elapsedSeconds,this.raftRenderer.x,this.raftRenderer.z));
    this.weather.update(this.clock.timeOfDay, this.raftRenderer.x, this.raftRenderer.z, dt);
    this.landmarks.update(this.player.position.x, this.player.position.z, this.clock.elapsedSeconds, this.weather.stormFactor);

    // Movimento da jangada por correnteza, vela e âncora + penalidade por sobrepeso
    const prevRaftX = this.raftRenderer.x;
    const prevRaftZ = this.raftRenderer.z;
    const prevHeading=this.raftRenderer.heading;
    const pilot=this.helmKey?this.raftGrid.modules.get(this.helmKey):undefined;
    if(this.helmKey&&(!pilot||!['leme','motor'].includes(pilot.kind)||!this.isOnDeck()))this.helmKey=null;
    const motor=pilot?.kind==='motor'&&this.helmKey?pilot:undefined;
    if(this.rowing&&(!this.isOnDeck()||this.inventory.getItemCount('remo')===0))this.rowing=false;
    const steering=Boolean(this.helmKey)||this.rowing;
    const steerX=(this.keys.has('KeyD')||this.keys.has('ArrowRight')?1:0)-(this.keys.has('KeyA')||this.keys.has('ArrowLeft')?1:0)+this.touchMoveX;
    const steerY=(this.keys.has('KeyW')||this.keys.has('ArrowUp')?1:0)-(this.keys.has('KeyS')||this.keys.has('ArrowDown')?1:0)+this.touchMoveY;
    const buoyancy = StructureGraph.computeBuoyancy(this.raftGrid);
    if(peer&&!peer.host){
      const motion=peer.takeMotion();if(motion){
        this.raftRenderer.x=motion.x;this.raftRenderer.z=motion.z;this.raftRenderer.heading=prevHeading+Math.atan2(Math.sin(motion.heading-prevHeading),Math.cos(motion.heading-prevHeading));
        this.clock.restore({tick:motion.tick,elapsedSeconds:motion.elapsed,timeOfDay:motion.time,dayCount:motion.day});
        if(!this.peerSynced){this.peerSynced=true;this.raftRenderer.updateTransform(this.clock.elapsedSeconds,this.weather.stormFactor);this.player.moveToRaftSafe(this.raftRenderer,this.raftGrid);}
      }
    }else if(steering){
      const routes=this.quests.unlocks.has('rotas_do_farol');
      const rowingSpeed=buoyancy.speedMultiplier*(this.quests.unlocks.has('remo_de_travessia')?1.25:1);
      const sailingSpeed=buoyancy.speedMultiplier*(routes&&(motor||this.raftGrid.hasActiveSail())?1.15:1);
      const power=motor?motorStep(prevHeading,steerX,steerY,this.raftGrid.isAnchorDropped(),dt,sailingSpeed,motor.fuel??0):null;
      const nav=power??(this.rowing?paddleStep(prevHeading,steerX,steerY,this.raftGrid.isAnchorDropped(),dt,rowingSpeed):helmStep(prevHeading,steerX,steerY,this.raftGrid.hasActiveSail(),this.raftGrid.isAnchorDropped(),dt,sailingSpeed));
      if(power&&motor)motor.fuel=Math.max(0,(motor.fuel??0)-power.used);
      if(this.raftCanMove(prevRaftX+nav.dx,prevRaftZ+nav.dz,nav.heading,prevRaftX,prevRaftZ,prevHeading)){
        this.raftRenderer.heading=nav.heading;this.raftRenderer.x+=nav.dx;this.raftRenderer.z+=nav.dz;
      }
    } else if (!this.raftGrid.isAnchorDropped()) {
      const sailBoost = this.raftGrid.hasActiveSail() ? 1.55 : 0.32;
      const dirX = -Math.sin(this.raftRenderer.heading);
      const dirZ = -Math.cos(this.raftRenderer.heading);
      const current = oceanCurrentAt(this.seed, this.raftRenderer.x, this.raftRenderer.z, this.clock.elapsedSeconds, this.weather.stormFactor);
      const nextX=this.raftRenderer.x+(dirX*sailBoost+current.vx*0.28)*buoyancy.speedMultiplier*dt;
      const nextZ=this.raftRenderer.z+(dirZ*sailBoost+current.vz*0.28)*buoyancy.speedMultiplier*dt;
      if(this.raftCanMove(nextX,nextZ,prevHeading,prevRaftX,prevRaftZ,prevHeading)){this.raftRenderer.x=nextX;this.raftRenderer.z=nextZ;}
    }
    this.raftRenderer.updateTransform(this.clock.elapsedSeconds, this.weather.stormFactor);
    this.paddleModel.visible=this.rowing;
    if(this.rowing){const p=this.player.position,heading=this.raftRenderer.heading,t=this.clock.elapsedSeconds;this.paddleModel.position.set(p.x+Math.cos(heading)*.65,p.y+.55,p.z-Math.sin(heading)*.65);this.paddleModel.rotation.set(Math.sin(t*7)*.55*Math.min(1,Math.abs(steerY)+Math.abs(steerX)),heading,.35);}
    const raftDeltaX = this.raftRenderer.x - prevRaftX;
    const raftDeltaZ = this.raftRenderer.z - prevRaftZ;

    // Input do jogador
    const forward =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0) +
      this.touchMoveY;
    const strafe =
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0) +
      this.touchMoveX;
    const jump = this.keys.has('Space') || this.touchJumpQueued;
    this.touchJumpQueued = false;
    const sprint = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) && this.survival.stamina > 8;

    this.player.update(
      dt,
      {
        forward: steering?0:THREE.MathUtils.clamp(forward, -1, 1),
        strafe: steering?0:THREE.MathUtils.clamp(strafe, -1, 1),
        jump:steering?false:jump,
        sprint:steering?false:sprint,
        yawDelta: this.yawDeltaAccum,
        pitchDelta: this.pitchDeltaAccum,
      },
      this.raftGrid,
      this.raftRenderer,
      this.clock.elapsedSeconds,
      this.weather.stormFactor,
      this.survival.stamina > 8,
      raftDeltaX,
      raftDeltaZ,
      (x,z)=>this.chunks.groundHeight(x,z),
      (x,z,y,fromX,fromZ)=>this.chunks.blocksMovement(x,z,y,fromX,fromZ)||this.dive.blocksMovement(x,z,y,fromX,fromZ)||this.landmarks.blocksMovement(x,z,0.35),
      this.raftRenderer.heading-prevHeading,
      (x,z)=>seabedHeight(x,z,this.seed),
      (this.inventory.getItemCount('nadadeiras')>0?1.35:1)*(this.quests.unlocks.has('nado_de_corrente')?1.2:1)
    );
    const pfx=this.player.position;
    const lowFx=this.options.quality!=='alto';
    if(this.options.particles)this.waterFx.tick(dt,this.clock.elapsedSeconds,this.weather.stormFactor,lowFx,pfx.x,pfx.y,pfx.z,this.player.inWater,this.player.underwater,Math.hypot(this.player.velocity.x,this.player.velocity.z),this.raftRenderer.x,this.raftRenderer.z,raftDeltaX/dt,raftDeltaZ/dt,Math.max(1,Math.sqrt(this.raftGrid.foundations.size)*.52));
    this.yawDeltaAccum = 0;
    this.pitchDeltaAccum = 0;

    // V4: a estrutura e o movimento da embarcação pertencem ao anfitrião.
    if(peer){
      if(peer.host){
        if(peer.consumeAnchor()){
          const remote=peer.remotePose;
          if(remote&&!remote.wet){const local=this.raftRenderer.worldToLocalXZ(remote.x,remote.z,this.localQuery);
            if(this.raftGrid.getFoundation(Math.round(local.x),Math.round(local.y))&&Math.abs(remote.y-this.raftRenderer.root.position.y-.21)<1){
              const modules=[...this.raftGrid.modules.values()].filter(m=>m.kind==='ancora');
              const active=!modules.some(m=>m.active);for(const mod of modules){mod.active=active;this.raftRenderer.syncDynamicModule(mod);}
            }
          }
        }
        this.sector.update(dt,this.raftRenderer.x,this.raftRenderer.z,this.clock.elapsedSeconds,this.weather.stormFactor,this.player.position.x,this.player.position.z);
        const guest=this.guestInventory;
        if(guest){for(const request of peer.takeRequests()){
          const cached = request.actionId ? this.peerLedger.get(request.actionId) : undefined;
          if (cached) {
            peer.acknowledge(request.seq, cached.ok, cached.reason, request.actionId);
            continue;
          }
          const remote=peer.remotePose,c=request.command;
          let ok=false;
          let reason: string | undefined;
          let hostChanged = false;
          if(!remote){
            reason = 'Posição do jogador indisponível.';
          } else if(request.revision!==guest.revision){
            reason = 'Inventário desatualizado. Sincronizando...';
          } else {
            if(c.action==='collect'&&remote.y>-1.5&&remote.y<3){
              const float=this.sector.flotsam.find(f=>f.id===c.id);
              ok=collectShared(this.sector,guest,c.id,remote.x,remote.z);
              if(ok&&float)this.buildExploreWorld().onLootCollected(float.loot,'flotsam');
              if(!ok) reason='Detrito já coletado ou mochila cheia.';
            } else if(c.action==='build'&&!remote.wet){
              const local=this.raftRenderer.worldToLocalXZ(remote.x,remote.z,this.localQuery);
              if(Math.abs(remote.y-this.raftRenderer.root.position.y)<4)ok=buildShared(this.raftGrid,guest,c,local.x,local.y);
              if(ok){
                this.raftRenderer.syncWithGrid(this.raftGrid);
                const kind=RECIPES.find(r=>r.id===c.recipe)?.placesStructure;
                this.quests.syncFoundationCount(this.raftGrid.foundations.size);
                if(kind)this.bus.emit('structurePlaced',{kind,gx:c.gx,gz:c.gz});
              }
              else reason='Construção inválida ou recursos insuficientes.';
            } else if(c.action==='craft'){
              ok=craftShared(guest,c.recipe,this.raftGrid,Boolean(c.useChests));
              if(ok)this.recordSharedCraft(c.recipe);
              if(!ok) reason='Recursos, bancada ou espaço insuficientes.';
            } else if(c.action==='move'){
              ok=guest.moveSlot(c.from,c.to);
            } else if(c.action==='split'){
              ok=guest.splitSlot(c.index);
            } else if(c.action==='sort'){
              guest.organizeBackpack();ok=true;
            } else if(c.action==='chestDeposit'||c.action==='chestWithdraw'||c.action==='chestMove'||c.action==='chestSplit'||c.action==='chestSort'){
              const local=this.raftRenderer.worldToLocalXZ(remote.x,remote.z,this.localQuery);
              const res=executeChestAction(this.raftGrid,guest,c,local.x,local.y);
              ok=res.ok;reason=res.reason;
              if(ok) hostChanged=true;
            } else if(c.action==='givePartner'){
              const dist=Math.hypot(remote.x-this.player.position.x,remote.z-this.player.position.z);
              const res=transferToPartner(guest,this.inventory,c.fromSlot,c.amount,dist);
              ok=res.ok;reason=res.reason;
              if(ok){hostChanged=true;this.hud.pushToast('Parceiro enviou um item para sua mochila.','info');}
            } else if(c.action==='swapEquipment'){
              const dist=Math.hypot(remote.x-this.player.position.x,remote.z-this.player.position.z);
              const res=swapPartnerSlot(guest,c.mySlot,this.inventory,c.partnerSlot,dist);
              ok=res.ok;reason=res.reason;
              if(ok){hostChanged=true;this.hud.pushToast('Equipamento trocado com o parceiro.','info');}
            }
          }
          if (request.actionId) this.peerLedger.record(request.actionId, { ok, reason });
          if (hostChanged) {
            this.modals.refreshIfOpen(this.buildPanelContext());
            this.updateHud();
          }
          peer.acknowledge(request.seq,ok,reason,request.actionId);
        }
        const chestViews: ChestView[] = [];
        for (const m of this.raftGrid.modules.values()) {
          if (m.kind === 'bau') chestViews.push(serializeChestView(m));
        }
        peer.broadcastEconomy(dt,guest,this.sector.floatViews(),chestViews,this.inventory.getSelectedSlot());}
        peer.broadcast(dt,this.raftGrid,this.raftRenderer,this.clock);
        this.runCoopCombatHost(dt, peer);
        this.runCoopExploreHost(dt, peer);
        this.autosaveTimer += dt;
        if (this.autosaveTimer >= 90) {
          this.autosaveTimer = 0;
          void this.saveWorld('rotating');
        }
      }
      return;
    }
    // Sobrevivência
    const shelterCell=this.raftRenderer.worldToLocalGrid(this.player.position.x,this.player.position.z);
    const sheltered=!this.player.inWater&&this.player.position.y<this.raftRenderer.root.position.y+2.2&&this.raftGrid.modulesAt(shelterCell.gx,shelterCell.gz).some(m=>['cobertura','telhado','piso_superior'].includes(m.kind));
    this.survival.setOxygenCapacity(oxygenCapacity(this.inventory.getItemCount('tanque_mergulho')>0));
    this.dive.update(this.player.position.x,this.player.position.z,this.player.inWater);
    this.predators.update(dt,this.player.position,this.player.underwater&&!this.survival.dead,this.seed,this.options.quality==='baixo',(damage,name)=>{this.survival.applyDamage(damage*(this.survival.difficulty==='dificil'?1.3:this.survival.difficulty==='historia'?.55:1));this.hud.pushToast(name+' atacou!','danger');},(x,z)=>this.chunks.groundHeight(x,z));
    this.survival.update(dt, {
      sprinting: !steering && sprint && (Math.abs(forward) > 0.1 || Math.abs(strafe) > 0.1),
      underwater: this.player.underwater,
      sheltered,
    });
    const land=this.chunks.groundHeight(this.player.position.x,this.player.position.z);
    this.fauna.update(dt,this.chunks.nearestIsland(this.player.position.x,this.player.position.z),this.player.position,land!==null&&land>.45&&!this.player.inWater&&!this.survival.dead,(damage,name)=>{
      this.survival.applyDamage(damage*(this.survival.difficulty==='dificil'?1.3:this.survival.difficulty==='historia'?.55:1));
      this.hud.pushToast(name+' atacou!','danger');
    },(x,z,y,fx,fz)=>this.chunks.blocksMovement(x,z,y,fx,fz));
    if (this.survival.dead) {
      this.handlePlayerDeath();
    }

    // Atualizar setor e redes coletoras
    this.sector.update(dt, this.raftRenderer.x, this.raftRenderer.z, this.clock.elapsedSeconds, this.weather.stormFactor, this.player.position.x, this.player.position.z);
    this.updateCollectorNets();
    this.updateModulesTick(dt);

    // Auto-coleta ao nadar próximo (acessibilidade)
    if (this.options.autoCollectNear && this.player.inWater) {
      this.tryPickupNearbyFlotsam(2.4);
    }

    // Gancho
    const handPos = this.handPosition.copy(this.player.position);
    handPos.y+=1.25;
    this.hook.update(dt, handPos, this.sector, this.clock.elapsedSeconds, this.weather.stormFactor, (loot) => {
      this.collectLoot(loot, 'hook');
    });

    // Chefe B01 Mandíbula Branca
    const previousSharkState=this.shark.state;
    this.shark.update(
      dt,
      this.raftGrid,
      this.raftRenderer,
      this.player.position,
      this.player.inWater,
      this.clock.elapsedSeconds,
      this.weather.stormFactor,
      (dmg) => {
        this.survival.applyDamage(dmg);
        this.sfx.playSharkAlert();
        this.hud.pushToast('Mordida do tubarão! Suba na jangada!', 'danger');
      },
      () => this.sfx.playSharkAlert(),this.groundAt
    );
    // O dano estrutural só é aplicado na entrada em BITING; demais alterações
    // já sincronizam nas ações de construção, reparo, restauração e colheita.
    if(previousSharkState!=='BITING'&&this.shark.state==='BITING'&&!this.shark.targetingSwimmer){
      this.raftRenderer.syncWithGrid(this.raftGrid);
      this.quests.syncFoundationCount(this.raftGrid.foundations.size);
    }

    // Autosave a cada 90s quando seguro
    this.autosaveTimer += dt;
    if (this.autosaveTimer >= 90 && !this.survival.dead && this.shark.state === 'PATROL') {
      this.autosaveTimer = 0;
      void this.saveWorld('rotating');
    }
  }

  private render(frameDt: number): void {
    if(!this.started)return; // The opaque title screen covers the entire 3D scene.
    const idle=this.loop.paused;
    this.sfx.updateAmbience(this.weather.stormFactor,this.player.underwater,idle);
    const safeDt=Math.min(.1,frameDt);
    this.hudElapsed+=safeDt;
    this.shadowElapsed+=safeDt;
    this.perfElapsed+=safeDt;
    if(idle){
      this.resolution.reset();this.perf.reset();
      this.idleElapsed+=safeDt;
      if(this.idleElapsed<1/15)return;
      this.idleElapsed=0;
    }else{
      this.idleElapsed=1;
      this.perf.add(frameDt);
      const ratio=this.resolution.sample(frameDt);
      if(ratio!==null)this.renderer.setPixelRatio(ratio*this.options.resolutionScale);
    }
    const low=this.options.quality==='baixo';
    if(!idle&&this.shadowElapsed>=(low?.125:.05)){
      this.renderer.shadowMap.needsUpdate=true;this.shadowElapsed=0;
    }

    this.player.applyToCamera(this.camera, this.clock.elapsedSeconds, this.options.cameraBob);
    this.peerSession?.update(safeDt,this.player,idle);
    const held=this.inventory.getSelectedSlot()?.itemId;
    this.heldTools.update(held,this.player.thirdPerson,this.player.toolHand,this.camera,idle?0:safeDt,this.clock.elapsedSeconds,Math.hypot(this.player.velocity.x,this.player.velocity.z)>.4,!this.started||this.modals.isOpen()||this.rowing||Boolean(this.helmKey)||Boolean(this.buildRecipe)||this.binocular||this.survival.dead||(held==='gancho'&&this.hook.state.active));
    const fov=this.binocular&&this.inventory.getItemCount('binoculo')?Math.max(18,this.options.fov*.33):this.options.fov;
    if(this.camera.fov!==fov){this.camera.fov=fov;this.camera.updateProjectionMatrix();}
    let lamp;
    for(const mod of this.raftGrid.modules.values()){
      if(mod.kind==='farol_nav'&&mod.active){lamp=mod;break;}
    }
    this.navLamp.visible=Boolean(lamp);
    if(lamp){this.raftRenderer.localToWorld(lamp.gx,1.35,lamp.gz,this.navLamp.position);this.navLamp.target.position.copy(this.navLamp.position).add(this.handPosition.set(-Math.sin(this.raftRenderer.heading)*25,-1,-Math.cos(this.raftRenderer.heading)*25));}
    if (this.started && !this.modals.isOpen()) this.updateBuildGhost();
    else this.raftRenderer.hideGhost();
    if(this.renderOrigin.update(this.camera.position.x,this.camera.position.z))this.renderer.shadowMap.needsUpdate=true;
    const waterLine=getWaveHeight(this.camera.position.x,this.camera.position.z,this.clock.elapsedSeconds,this.weather.stormFactor);
    const submerged=this.camera.position.y<waterLine-.04;
    this.diveLamp.visible=submerged&&this.lampEnabled&&this.inventory.getItemCount('lanterna_mergulho')>0;
    if(this.diveLamp.visible){this.diveLamp.position.copy(this.camera.position);this.camera.getWorldDirection(this.handPosition);this.diveLamp.target.position.copy(this.camera.position).addScaledVector(this.handPosition,10);}
    const fog=this.scene.fog,sky=this.scene.background;
    const eye=this.camera.position;
    const horizon=this.weather.horizon;
    const view=this.visibility;
    view.begin(this.camera,submerged?this.diveFog.density:fog instanceof THREE.FogExp2?fog.density:0,this.canvas.height,low);
    view.setShadowLight(this.weather.sunLight,low);
    const island=this.chunks.prepareView(view,eye,this.options.shadows);
    if(!submerged&&island)view.addIsland(island);
    this.dive.prepareView(view,eye.y<waterLine+.2,this.clock.elapsedSeconds);
    this.sector.prepareView(view,this.options.shadows);
    this.landmarks.prepareView(view,this.options.shadows);
    this.ambient.update(eye.x,eye.z,eye.y,this.clock.elapsedSeconds,this.weather.stormFactor,this.options.quality!=='alto',view,this.options.particles,
      this.seed,this.groundAt,this.player.position,this.shark.getPosition());
    this.skyDome.update(eye,this.clock.elapsedSeconds,this.weather.sunLight,horizon,
      this.weather.daylight,this.weather.stormFactor,this.weather.weather==='neblina',submerged);
    this.ocean.update(eye.x,eye.z,this.clock.elapsedSeconds,this.weather.stormFactor,
      horizon,island,this.weather.sunLight);
    if(submerged){this.scene.fog=this.diveFog;this.scene.background=this.diveSky;}
    try{this.renderOrigin.render(this.scene,this.camera,()=>this.renderer.render(this.scene,this.camera));}finally{this.scene.fog=fog;this.scene.background=sky;}
    if(this.hud.isPerformanceVisible()&&this.perfElapsed>=.5){
      this.perfElapsed=0;
      const s=this.perf.snapshot(),info=this.renderer.info;
      const heap=(performance as Performance&{memory?:{usedJSHeapSize:number}}).memory?.usedJSHeapSize;
      this.hud.updatePerformance([idle?'Pausado':s.fps+' FPS · p95 '+s.p95ms.toFixed(1)+' ms', 'Draw calls '+info.render.calls+' · '+info.render.triangles.toLocaleString('pt-BR')+' tris', 'Fora da vista '+view.outside+' · pequenos '+view.small+' · sombras '+view.shadowSkips, 'Oclusão '+view.occluded+' · Hi-Z '+view.depthSkips+' · portais '+view.portalSkips, 'Geometrias '+info.memory.geometries+' · texturas '+info.memory.textures, 'Chunks '+this.chunks.loadedCount+' · fila '+this.chunks.pendingCount+' · ilhas visíveis '+this.chunks.visibleIslandCount, 'Worker '+(this.chunks.workerActive?'ativo':'local')+' · DPR '+this.renderer.getPixelRatio().toFixed(2), 'Origem '+this.renderOrigin.x+','+this.renderOrigin.z+' · '+this.renderOrigin.shifts+' ajustes', 'Fauna ativa '+this.fauna.activeCount+' · predadores '+this.predators.activeCount+' · tiles '+this.dive.loadedCount, 'Quadros >33 ms: '+s.longFrames+(heap!==undefined?' · Heap JS '+Math.round(heap/1048576)+' MB':'')]);
    }

    if (this.started && this.hudElapsed >= (this.buildRecipe ? .08 : .10)) {
      this.hudElapsed=0;
      this.updateHud();
    }
  }

  /** Testa os centros das fundações, permitindo sair de uma posição antiga encalhada. */
  private raftCanMove(x:number,z:number,heading:number,oldX:number,oldZ:number,oldHeading:number):boolean{
    if(x===oldX&&z===oldZ&&heading===oldHeading)return true;
    let radiusSq=0;for(const f of this.raftGrid.foundations.values())radiusSq=Math.max(radiusSq,f.gx*f.gx+f.gz*f.gz);
    if(!this.chunks.hasLandNear(x,z,Math.sqrt(radiusSq)+1))return true;
    const c=Math.cos(heading),s=Math.sin(heading),oc=Math.cos(oldHeading),os=Math.sin(oldHeading);
    for(const f of this.raftGrid.foundations.values()){
      const wx=x+f.gx*c+f.gz*s,wz=z-f.gx*s+f.gz*c;
      const height=this.chunks.groundHeight(wx,wz);
      if(height!==null&&height>.35){
        const previous=this.chunks.groundHeight(oldX+f.gx*oc+f.gz*os,oldZ-f.gx*os+f.gz*oc);
        if(previous===null||previous<=.35||height>previous+.00001)return false;
      }
    }
    return true;
  }

  private updateCollectorNets(): void {
    // Bases pequenas mantêm o caminho direto; bases grandes usam grade espacial.
    const nets=[];
    for(const mod of this.raftGrid.modules.values())if(mod.kind==='rede_coleta')nets.push(mod);
    if(nets.length===0||this.sector.flotsam.length===0)return;
    const useBuckets=nets.length>=6&&this.sector.flotsam.length>=12;
    if(useBuckets)this.flotsamBuckets.rebuild(this.sector.flotsam);
    for(const mod of nets){
      const wp=this.raftRenderer.getCellWorldPosition(mod.gx,mod.gz,this.netPosition);
      if(useBuckets){
        for(const f of this.flotsamBuckets.query(wp.x,wp.z,1.35)){
          const removed=this.sector.removeFlotsam(f.id);
          if(removed)this.collectLoot(removed.loot,'net');
        }
      }else{
        for(let i=this.sector.flotsam.length-1;i>=0;i--){
          const f=this.sector.flotsam[i],dx=f.x-wp.x,dz=f.z-wp.z;
          if(dx*dx+dz*dz<1.35*1.35){
            const removed=this.sector.removeFlotsam(f.id);
            if(removed)this.collectLoot(removed.loot,'net');
          }
        }
      }
    }
  }

  private updateModulesTick(dt: number): void {
    for (const mod of this.raftGrid.modules.values()) {
      if ((mod.kind === 'horta' || mod.kind === 'estufa') && mod.planted && mod.watered && mod.readyCount === 0) {
        mod.progress += dt / (mod.kind === 'estufa' ? 18 : 35);
        if (mod.progress >= 1) {
          mod.progress = 1;
          mod.readyCount = mod.kind === 'estufa' ? 3 : 2;
          this.hud.pushToast('Fruto salino cresceu na horta! Pressione [E] para colher.', 'success');
        }
        this.raftRenderer.syncDynamicModule(mod);
      }
    }
  }

  private updateBuildGhost(): void {
    const recipe=this.buildRecipe;
    if (!recipe?.placesStructure) {
      this.raftRenderer.hideGhost();
      this.ghostTarget = null;
      return;
    }
    const cell = this.buildPicker.pick(this.camera,this.raftRenderer.root,this.player.position);
    if(!cell) {
      this.ghostTarget=null;
      this.raftRenderer.hideGhost();
      return;
    }
    const target=evaluateBuild(this.raftGrid,recipe.placesStructure,cell.gx,cell.gz,this.inventory.hasItems(recipe.ingredients),this.buildRotation,cell.level);
    this.ghostTarget=target;
    this.raftRenderer.showGhost(target.gx,target.gz,recipe.placesStructure,target.valid,this.buildRotation,cell.level);
  }

  private handlePrimaryUse(): void {
    if(this.rowing){this.toggleRowing();return;}
    if(this.helmKey)return;
    if (this.buildRecipe) {
      this.updateBuildGhost();
      if (this.ghostTarget) this.placeBuildAtGhost();
      else this.hud.pushToast('Aponte para o convés ou para uma borda próxima.', 'warn');
      return;
    }

    if (this.peerSession) {
      const downed = this.peerSession.host ? this.hostDowned : this.guestDowned;
      if (downed) {
        this.hud.pushToast('Você está incapacitado. Aguarde resgate!', 'warn');
        return;
      }
      const slot = this.inventory.getSelectedSlot();
      const itemId = slot?.itemId;
      this.heldTools.trigger(itemId);
      if (itemId === 'remo') { this.toggleRowing(); return; }
      if(itemId==='vara_pesca')return this.exploreAction({kind:'fish'});
      if (itemId === 'combustivel') {
        if(this.peerSession.host)this.refuelMotor();
        else this.exploreAction({kind:'station',station:'motor'});
        return;
      }
      if (itemId === 'isca') {
        const dir = new THREE.Vector3();
        this.camera.getWorldDirection(dir);
        const dropPos = this.player.position.clone().addScaledVector(dir, 6);
        if (!this.peerSession.host) {
          this.peerSession.requestCombat({ kind: 'bait', x: dropPos.x, y: dropPos.y, z: dropPos.z });
          return;
        }
        const res = executeCombatAction(this.buildCombatWorld(), this.hostCombatActor(), { kind: 'bait', x: dropPos.x, y: dropPos.y, z: dropPos.z });
        if (!res.ok && res.reason) this.hud.pushToast(res.reason, 'warn');
        else this.sfx.playSplash();
        return;
      }
      if (itemId === 'lanca') {
        const target: 'predator' | 'fauna' | 'shark' =
          this.player.underwater && this.predators.warning(this.player.position)
            ? 'predator'
            : this.fauna.nearestThreat(this.player.position, 3.2)
              ? 'fauna'
              : 'shark';
        if (!this.peerSession.host) {
          this.peerSession.requestCombat({ kind: 'strike', target });
          return;
        }
        const res = executeCombatAction(this.buildCombatWorld(), this.hostCombatActor(), { kind: 'strike', target });
        if (!res.ok && res.reason) this.hud.pushToast(res.reason, 'info');
        else {
          this.sfx.playBuild();
          if (target === 'shark') this.hud.pushToast(`Mandíbula Branca: ${this.shark.hp}/${this.shark.maxHp} HP`, 'info');
        }
        return;
      }
      if (itemId === 'martelo_reparo') {
        const cell = this.findNearestDamagedFoundation(3.5);
        if (!cell) { this.hud.pushToast('Nenhuma fundação danificada ao alcance.', 'info'); return; }
        if (!this.peerSession.host) {
          this.peerSession.requestCombat({ kind: 'repair', gx: cell.gx, gz: cell.gz });
          return;
        }
        const res = executeCombatAction(this.buildCombatWorld(), this.hostCombatActor(), { kind: 'repair', gx: cell.gx, gz: cell.gz });
        if (res.ok) {
          this.raftRenderer.syncWithGrid(this.raftGrid);
          this.sfx.playBuild();
          this.hud.pushToast('Fundação reparada!', 'success');
        } else if (res.reason) {
          this.hud.pushToast(res.reason, 'warn');
        }
        return;
      }
      return;
    }
    const slot = this.inventory.getSelectedSlot();
    const itemId = slot?.itemId;
    this.heldTools.trigger(itemId);
    if(itemId==='remo'){this.toggleRowing();return;}
    if(itemId==='binoculo'){this.binocular=!this.binocular;return;}
    if(itemId==='combustivel'){this.refuelMotor();return;}
    if(itemId==='lanterna_mergulho'){this.lampEnabled=!this.lampEnabled;this.hud.pushToast(this.lampEnabled?'Lanterna ligada.':'Lanterna desligada.','info');return;}

    // Consumíveis na barra rápida
    if (itemId && (ITEMS[itemId]?.hungerRestore !== undefined || ITEMS[itemId]?.thirstRestore !== undefined)) {
      if (this.survival.consumeItem(itemId)) {
        this.inventory.consumeItems([{ itemId, count: 1 }]);
        this.sfx.playPickup();
        return;
      }
    }

    // Isca contra tubarão
    if (itemId === 'isca') {
      if(this.shark.state==='REPELLED'){this.hud.pushToast('O tubarão já recuou.','info');return;}
      const dir = new THREE.Vector3();
      this.camera.getWorldDirection(dir);
      const dropPos = this.player.position.clone().addScaledVector(dir, 6);
      this.inventory.consumeItems([{ itemId: 'isca', count: 1 }]);
      this.shark.throwBait(dropPos);
      this.sfx.playSplash();
      return;
    }

    // Lança contra Mandíbula Branca
    if (itemId === 'lanca') {
      const marine=this.player.underwater?this.predators.strike(this.player.position):null;
      if(marine){if(marine.hit){this.inventory.damageSlot(this.inventory.selectedHotbar,1);this.sfx.playBuild();this.hud.pushToast(marine.name+' · '+marine.hp+' HP','info');}return;}
      const animal=this.fauna.strike(this.player.position);
      if(animal){
        if(animal.hit){this.inventory.damageSlot(this.inventory.selectedHotbar,1);this.sfx.playBuild();this.hud.pushToast(animal.killed?animal.name+' abatido. Recolha a bolsa após 5 segundos.':animal.name+' · '+animal.hp+' HP','info');}
        return;
      }
      const dist = this.player.position.distanceTo(this.shark.getPosition());
      if (dist <= 5.5) {
        this.shark.takeDamage(25);
        this.inventory.damageSlot(this.inventory.selectedHotbar, 2);
        this.sfx.playBuild();
        this.hud.pushToast(`Acertou Mandíbula Branca! HP: ${this.shark.hp}/${this.shark.maxHp}`, 'info');
      } else {
        this.hud.pushToast('Aproxime-se da borda onde o tubarão ataca para usar a lança.', 'info');
      }
      return;
    }

    // Martelo de reparo
    if (itemId === 'martelo_reparo') {
      const cell = this.findNearestDamagedFoundation(3.2);
      if (cell) {
        cell.hp = cell.maxHp;
        this.inventory.damageSlot(this.inventory.selectedHotbar, 2);
        this.raftRenderer.syncWithGrid(this.raftGrid);
        this.sfx.playBuild();
        this.bus.emit('structureRepaired', { gx: cell.gx, gz: cell.gz });
        this.hud.pushToast('Fundação reparada!', 'success');
      } else {
        this.hud.pushToast('Nenhuma fundação danificada ao alcance.', 'info');
      }
      return;
    }

    if(itemId==='vara_pesca')return this.exploreAction({kind:'fish'});

    // Gancho de coleta (ou coleta manual próxima se ainda não tiver gancho)
    if (itemId === 'gancho') {
      const dir = new THREE.Vector3();
      this.camera.getWorldDirection(dir);
      const origin = this.camera.position.clone();
      if (this.hook.throwHook(origin, dir)) {
        this.inventory.damageSlot(this.inventory.selectedHotbar, 1);
        this.sfx.playSplash();
      }
      return;
    }

    // Fallback sem gancho: pega detrito bem próximo ao alcance das mãos
    if (!this.tryPickupNearbyFlotsam(3.4)) {
      this.hud.pushToast('Aproxime-se de detritos [E] ou fabrique o Gancho em [I].', 'info');
    }
  }

  private greenTarget():GreenPointId|null{
    const m6=this.quests.states.get('M06'),m7=this.quests.states.get('M07');
    if(m6?.status==='ACTIVE'&&m6.progress.m06_anchor&&!m6.progress.m06_spring)return 'green_spring';
    if(m7?.status==='ACTIVE')return !m7.progress.m07_bento?'green_bento':!m7.progress.m07_stock?'green_stock':null;
    return null;
  }
  private interactGreen():boolean{
    if(this.player.inWater)return false;
    const point=this.greenCampaign.nearby(this.greenTarget(),this.player.position);if(!point)return false;
    if(point.id==='green_stock'){
      const loot=[{itemId:'semente_salina',count:3},{itemId:'fruta_colhida',count:2}];
      const trial=this.inventory.clone();for(const l of loot)if(trial.addItem(l.itemId,l.count).overflow){this.hud.pushToast('Mochila cheia. Estoque preservado.','warn');return true;}
      this.collectLoot(loot,'bento');
    }
    if(point.id==='green_spring')this.hud.enqueueDialogue('Diário de Bordo',['Encontrei uma nascente de água doce. Há sinais de alguém vivendo nesta ilha.']);
    if(point.id==='green_bento')this.hud.enqueueDialogue('Bento',['Você veio do mar? Sou Bento. Salvei algumas sementes antes das águas subirem.','O caixote está perto daqui. Leve as sementes para a jangada.']);
    this.bus.emit('landmarkReached',{landmarkId:point.id});
    return true;
  }
  private nearbySite(){
    const point=currentSite(this.route,this.quests);
    return point&&withinReach(point,this.player.position)?point:undefined;
  }

  private exploreAction(command:ExploreAction){
    const peer=this.peerSession;
    if(peer&&!peer.host){
      if(!peer.requestExplore(command))this.hud.pushToast('Conexão indisponível ou fila cheia. Tente novamente.','warn');
      return;
    }
    const result=executeExploreAction(this.buildExploreWorld(),{
      owner:'host',position:this.player.position,inventory:this.inventory
    },command);
    if(result.ok)this.sfx.playPickup();
    else if(result.reason)this.hud.pushToast(result.reason,'warn');
  }

  private buildExploreWorld() {
    return {
      chunks: this.chunks,
      dive: this.dive,
      sector: this.sector,
      markers: this.mapMarkers,
      fishing:{
        seed:this.seed,time:this.clock.elapsedSeconds,lastCast:this.lastCast,
        caught:(owner:'host'|'guest',count:number,name?:string)=>{
          this.bus.emit('fishCaught',{count});
          if(owner==='host'){
            this.sfx.playSplash();
            this.hud.pushToast((name??'Pesca')+' · +'+count+(count===1?' peixe':' peixes'),'success');
          }
        }
      },
      interact:(actor:ExploreActorContext,command:Extract<ExploreAction,{kind:'green'|'station'}>)=>{
        const {position:p,inventory}=actor;
        if(command.kind==='green'){
          const point=this.greenCampaign.target(this.greenTarget());
          if(!point||point.id!==command.point||Math.hypot(p.x-point.x,p.z-point.z)>2.8||Math.abs(p.y-point.y)>2)
            return {ok:false,reason:'Aproxime-se da etapa atual da ilha.'};
          if(point.id==='green_stock'){
            const loot=[{itemId:'semente_salina',count:3},{itemId:'fruta_colhida',count:2}];
            const trial=inventory.clone();
            if(loot.some(l=>trial.addItem(l.itemId,l.count).overflow>0))return {ok:false,reason:'Mochila cheia. Estoque preservado.'};
            for(const item of loot){
              inventory.addItem(item.itemId,item.count);
              this.bus.emit('itemCollected',{...item,source:'bento'});
            }
          }
          this.bus.emit('landmarkReached',{landmarkId:point.id});
          return {ok:true};
        }
        const local=this.raftRenderer.worldToLocalXZ(p.x,p.z,this.localQuery);
        const mod=nearestGridEntry(this.raftGrid.modules,local.x,local.y,2.9,m=>m.kind===command.station);
        if(!mod||Math.abs(p.y-this.raftRenderer.root.position.y-.21)>1||
          !this.raftGrid.getFoundation(Math.round(local.x),Math.round(local.y)))
          return {ok:false,reason:'Aproxime-se da estação no convés.'};
        if(command.station==='motor'){
          if((mod.fuel??0)>MOTOR_CAPACITY-FUEL_SECONDS)return {ok:false,reason:'Tanque quase cheio.'};
          if(!inventory.consumeItems([{itemId:'combustivel',count:1}]))return {ok:false,reason:'Fabrique combustível artesanal na mochila.'};
          mod.fuel=(mod.fuel??0)+FUEL_SECONDS;
          this.hud.pushToast('Motor abastecido · '+Math.ceil(mod.fuel)+' s','success');
        }else if(command.station==='purificador'){
          if(inventory.addItem('agua_pura',1).overflow)return {ok:false,reason:'Mochila cheia.'};
          this.bus.emit('waterPurified',{count:1});
        }else if(command.station==='radio'){
          mod.active=true;
          this.bus.emit('radioTuned',{frequency:'lia_ch1'});
        }else this.bus.emit('playerRested',{source:'cama'});
        return {ok:true};
      },
      visitLighthouse:(actor:ExploreActorContext,id:string)=>visitSite(
        currentSite(this.route,this.quests),id,actor.position,actor.inventory,
        landmarkId=>this.bus.emit('landmarkReached',{landmarkId})
      ),
      onPoiLooted: (poiId: 'destrocos_radio' | 'boia_vermelha') => {
        if (poiId === 'destrocos_radio') this.wreckLooted = true;
        if (poiId === 'boia_vermelha') {
          this.buoyInspected = true;
          this.bus.emit('wreckLooted', { wreckId: 'boia_vermelha', itemId: 'sucata' });
        }
      },
      onLootCollected: (items: ReadonlyArray<{ itemId: string; count: number }>, source: string) => {
        for (const item of items) {
          this.bus.emit('itemCollected', { itemId: item.itemId, count: item.count, source });
        }
      },
    };
  }

  private runCoopExploreHost(dt: number, peer: PresenceSession): void {
    const remote = peer.remotePose;
    if (remote) {
      this.discovery.visit(remote.x, remote.z);
    }
    const guest = this.guestInventory;
    if (guest) {
      for (const req of peer.takeExploreRequests()) {
        const cached = this.peerLedger.get(req.actionId);
        if (cached) {
          peer.acknowledgeExplore(req.seq, cached.ok, cached.reason, req.actionId);
          continue;
        }
        if (!remote || this.guestDowned) {
          peer.acknowledgeExplore(req.seq, false, 'Posição do jogador indisponível.', req.actionId);
          continue;
        }
        const res = executeExploreAction(
          this.buildExploreWorld(),
          { owner: 'guest', position: { x: remote.x, y: remote.y, z: remote.z }, inventory: guest },
          req.command
        );
        this.peerLedger.record(req.actionId, { ok: res.ok, reason: res.reason });
        peer.acknowledgeExplore(req.seq, res.ok, res.reason, req.actionId);
      }
    }
    const lootedPois = this.sector.pois.filter((p) => p.looted).map((p) => p.id);
    peer.broadcastExplore(
      dt,
      this.discovery.serialize(),
      this.chunks.serializeResources(),
      this.dive.serialize(),
      lootedPois,
      [...this.mapMarkers.values()],
      this.quests.serialize(),{seed:this.seed,islandVersion:this.archipelago?2:1}
    );
  }

  private interactCoop(peer:PresenceSession){
    if(peer.host?this.hostDowned:this.guestDowned)return;
    if(this.rowing||this.helmKey){this.rowing=false;this.helmKey=null;this.resetMenuInput();return;}
    const p=this.player.position, partner=peer.remotePose;
    const downed=peer.host?this.guestDowned:this.hostDowned;
    if(downed&&partner&&Math.hypot(partner.x-p.x,partner.z-p.z)<=REVIVE_RANGE){
      if(!peer.host){peer.requestCombat({kind:'revive'});return;}
      const res=executeCombatAction(this.buildCombatWorld(),this.hostCombatActor(),{kind:'revive'},partner,true);
      if(res.revivedPartner){this.guestDowned=false;this.guestHp=45;this.hud.pushToast('Você resgatou o parceiro!','success');}
      return;
    }
    const site=this.nearbySite();
    if(site)return this.exploreAction({kind:'lighthouse',siteId:site.id});
    const point=this.greenCampaign.nearby(this.greenTarget(),p);
    if(point)return this.exploreAction({kind:'green',point:point.id});
    if(this.tryBoardRaft()||this.useStair())return;
    if(this.player.underwater){
      const node=this.dive.nearest(p.x,p.y,p.z);
      if(node)return this.exploreAction({kind:'collectDive',nodeId:node.id});
    }
    for(const poi of this.sector.pois){
      if(!poi.looted&&Math.hypot(poi.x-p.x,poi.z-p.z)<=5.2)return this.exploreAction({kind:'lootPoi',poiId:poi.id});
    }
    const resource=this.chunks.nearestResource(p.x,p.z,p.y);
    if(resource)return this.exploreAction({kind:'harvestIsland',resourceId:resource.id});
    const loot=this.fauna.nearestLoot(p);
    if(loot){
      if(!peer.host){peer.requestCombat({kind:'claimLoot',lootId:loot.id});return;}
      const res=executeCombatAction(this.buildCombatWorld(),this.hostCombatActor(),{kind:'claimLoot',lootId:loot.id});
      if(!res.ok&&res.reason)this.hud.pushToast(res.reason,'warn');
      else{this.sfx.playPickup();this.hud.pushToast('Coletado +'+loot.count+' Carne crua','success');}
      return;
    }
    if(peer.host){
      const door=this.getNearbyDoor();
      if(door){door.active=!door.active;this.raftRenderer.syncDynamicModule(door);return;}
    }
    const mod=this.findNearestModule(2.6);
    if(mod?.kind==='bau'){
      if(!this.peerInventoryReady){this.hud.pushToast('Aguarde a sincronização da economia.','info');return;}
      this.activeChestId=mod.id;
      this.openPanel('bau');
      return;
    }
    if(mod&&(mod.kind==='purificador'||mod.kind==='radio'||mod.kind==='cama'||mod.kind==='motor')&&this.isOnDeck()){
      return this.exploreAction({kind:'station',station:mod.kind});
    }
    this.collectPeerNearby();
  }

  private handleInteract(): void {
    if(this.peerSession)return this.interactCoop(this.peerSession);
    if(this.helmKey||this.rowing){this.helmKey=null;this.rowing=false;this.resetMenuInput();this.hud.pushToast('Navegação liberada.','info');return;}
    if(this.tryBoardRaft())return;
    const door=this.getNearbyDoor();if(door){door.active=!door.active;this.raftRenderer.syncDynamicModule(door);this.hud.pushToast(door.active?'Porta aberta.':'Porta fechada.','info');return;}
    if(this.useStair())return;
    const site=this.nearbySite();
    if(site){this.exploreAction({kind:'lighthouse',siteId:site.id});return;}
    if(this.interactGreen())return;
    if(this.player.underwater){
      const p=this.player.position,node=this.dive.nearest(p.x,p.y,p.z);
      if(node){const trial=this.inventory.clone();for(const l of node.loot)if(trial.addItem(l.itemId,l.count).overflow){this.hud.pushToast('Mochila cheia. Recursos preservados.','warn');return;}
        if(this.dive.collect(node.id))this.collectLoot(node.loot,'dive');return;}
    }
    // 1. Verificar POIs próximos (destroço do rádio / boia vermelha)
    for (const poi of this.sector.pois) {
      const d = Math.hypot(poi.x - this.player.position.x, poi.z - this.player.position.z);
      if (d <= 5.2) {
        if (poi.id === 'destrocos_radio' && !poi.looted) {
          poi.looted = true;
          this.wreckLooted = true;
          this.collectLoot(
            [
              { itemId: 'bateria', count: 1 },
              { itemId: 'antena', count: 1 },
              { itemId: 'sucata', count: 3 },
            ],
            'wreck'
          );
          this.hud.pushToast('Peças do rádio recuperadas: Bateria e Antena!', 'success');
          return;
        }
        if (poi.id === 'boia_vermelha' && !poi.looted) {
          poi.looted = true;
          this.buoyInspected = true;
          this.bus.emit('wreckLooted', { wreckId: 'boia_vermelha', itemId: 'sucata' });
          this.collectLoot(
            [
              { itemId: 'sucata', count: 2 },
              { itemId: 'pedra', count: 2 },
            ],
            'buoy'
          );
          this.hud.pushToast('Boia de emergência inspecionada!', 'success');
          return;
        }
      }
    }

    const loot=this.fauna.nearestLoot(this.player.position);
    if(loot){
      if(this.inventory.clone().addItem('carne_crua',loot.count).overflow){this.hud.pushToast('Mochila cheia. A bolsa permanece na ilha.','warn');return;}
      if(this.fauna.claim(loot.id))this.collectLoot([{itemId:'carne_crua',count:loot.count}],'hunting');return;
    }
    if(this.harvestIslandResource())return;

    // 2. Verificar módulos da jangada ao alcance
    const nearestMod = this.findNearestModule(2.6);
    if (nearestMod) {
      switch (nearestMod.kind) {
        case 'purificador': {
          if (this.inventory.getItemCount('agua_salgada') >= 1) {
            this.inventory.consumeItems([{ itemId: 'agua_salgada', count: 1 }]);
            this.inventory.addItem('agua_pura', 1);
            this.bus.emit('waterPurified', { count: 1 });
            this.sfx.playPickup();
            this.hud.pushToast('Água purificada (+1 Água pura)!', 'success');
          } else {
            // Coleta água salgada e já purifica se estiver na borda
            this.inventory.addItem('agua_pura', 1);
            this.bus.emit('waterPurified', { count: 1 });
            this.sfx.playPickup();
            this.hud.pushToast('Água do mar destilada no purificador (+1 Água pura)!', 'success');
          }
          return;
        }
        case 'churrasqueira':
        case 'cozinha': {
          if(this.inventory.getItemCount('carne_crua')>=1){
            const result=this.inventory.craft(RECIPES.find(r=>r.id==='rec_carne_assada')!);
            this.hud.pushToast(result.ok?'Carne assada pronta!':result.reason??'Não foi possível cozinhar.',result.ok?'success':'warn');return;
          }
          if (this.inventory.getItemCount('peixe_cru') >= 1) {
            this.inventory.consumeItems([{ itemId: 'peixe_cru', count: 1 }]);
            this.inventory.addItem('peixe_assado', 1);
            this.sfx.playPickup();
            this.hud.pushToast('Peixe assado pronto!', 'success');
          } else {
            this.hud.pushToast('Precisa de Peixe cru para assar.', 'info');
          }
          return;
        }
        case 'cama': {
          this.survival.rest();
          this.bus.emit('playerRested', { source: 'cama' });
          this.sfx.playPickup();
          this.hud.pushToast('Você descansou na cama. Energia restaurada!', 'success');
          return;
        }
        case 'radio': {
          nearestMod.active = true;
          this.bus.emit('radioTuned', { frequency: 'lia_ch1' });
          this.sfx.playRadio();
          return;
        }
        case 'leme': {
          if(!this.isOnDeck()){this.hud.pushToast('Suba na jangada para assumir o leme.','warn');return;}
          this.exitBuildMode();this.resetMenuInput();this.helmKey=cellKey(nearestMod.gx,nearestMod.gz);
          this.hud.pushToast('Leme: W/S avançar e recuar, A/D virar. E para sair. No celular use o direcional.','info');return;
        }
        case 'vela': {
          this.toggleNavModule('vela');
          return;
        }
        case 'porta':
        case 'janela': {nearestMod.active=!nearestMod.active;this.raftRenderer.syncDynamicModule(nearestMod);this.hud.pushToast(nearestMod.kind==='janela'?(nearestMod.active?'Veneziana aberta.':'Veneziana fechada.'):(nearestMod.active?'Porta aberta.':'Porta fechada.'),'info');return;}
        case 'mesa_navegacao': {
          this.hud.pushToast(`Rumo: ${Math.round(headingDegrees(this.raftRenderer.heading))}° · Posição (${Math.round(this.raftRenderer.x)}, ${Math.round(this.raftRenderer.z)})`, 'info');
          return;
        }
        case 'motor': {this.refuelMotor();return;}
        case 'farol_nav': {this.toggleEquipment('farol_nav');return;}
        case 'radar': {this.toggleEquipment('radar');return;}
        case 'ancora': {
          this.toggleNavModule('ancora');
          return;
        }
        case 'bau':
        case 'deposito': {
          if (this.peerSession && !this.peerInventoryReady) {
            this.hud.pushToast('Aguarde a sincronização da economia.', 'info');
            return;
          }
          this.activeChestId = nearestMod.id;
          this.openPanel('bau');
          return;
        }
        case 'horta':
        case 'estufa': {
          if (nearestMod.readyCount > 0) {
            const count = nearestMod.readyCount;
            nearestMod.readyCount = 0;
            nearestMod.planted = false;
            nearestMod.watered = false;
            nearestMod.progress = 0;
            this.collectLoot(
              [
                { itemId: 'fruta_colhida', count },
                { itemId: 'semente_salina', count: 1 },
              ],
              'crop'
            );
            this.bus.emit('cropHarvested', { cropId: 'fruta_colhida', count });
            this.raftRenderer.syncWithGrid(this.raftGrid);
          } else if (!nearestMod.planted) {
            if (this.inventory.consumeItems([{ itemId: 'semente_salina', count: 1 }])) {
              nearestMod.planted = true;
              nearestMod.watered = true;
              nearestMod.progress = 0.05;
              this.raftRenderer.syncWithGrid(this.raftGrid);
              this.hud.pushToast('Semente plantada e regada!', 'success');
            } else {
              this.hud.pushToast('Precisa de 1 Semente salina (ache em caixotes).', 'info');
            }
          } else {
            this.hud.pushToast(`Cultivo crescendo (${Math.round(nearestMod.progress * 100)}%).`, 'info');
          }
          return;
        }
      }
    }

    // 3. Coletar detrito ao alcance ou água salgada se estiver na água/borda
    if (this.tryPickupNearbyFlotsam(3.4)) return;

    if (this.player.inWater) {
      this.inventory.addItem('agua_salgada', 1);
      this.sfx.playSplash();
      this.hud.pushToast('Coletou Água salgada (use no Purificador).', 'info');
    }
  }

  private requestPeerEconomy(command:EconomyAction):void{
    if(!this.peerSession||!this.peerInventoryReady||!this.peerSession.requestEconomy(command,this.inventory.revision)){
      this.hud.pushToast('Aguarde a sincronização da mochila.','info');return;
    }
    this.hud.pushToast('Solicitação enviada ao anfitrião.','info');
  }
  private collectPeerNearby():void{
    const peer=this.peerSession,p=this.player.position;
    if(!peer||p.y< -1.5||p.y>3)return;
    let best:FlotsamEntity|undefined,d=3.2;
    for(const f of this.sector.flotsam){const dist=Math.hypot(f.x-p.x,f.z-p.z);if(dist<d){d=dist;best=f;}}
    if(!best){this.hud.pushToast('Nenhum detrito ao alcance.','info');return;}
    if(!peer.host){this.requestPeerEconomy({action:'collect',id:best.id});return;}
    if(collectShared(this.sector,this.inventory,best.id,p.x,p.z)){this.buildExploreWorld().onLootCollected(best.loot,'flotsam');this.sfx.playPickup();this.hud.pushToast('Recurso recolhido.','success');this.updateHud();}
    else this.hud.pushToast('Mochila cheia ou recurso indisponível.','warn');
  }

  private tryPickupNearbyFlotsam(radius: number): boolean {
    let bestId: string | null = null;
    let bestDist = radius*radius;
    for (const f of this.sector.flotsam) {
      const dx=f.x-this.player.position.x,dz=f.z-this.player.position.z;
      const d=dx*dx+dz*dz;
      if (d < bestDist) {
        bestDist = d;
        bestId = f.id;
      }
    }
    if (!bestId) return false;
    const removed = this.sector.removeFlotsam(bestId);
    if (!removed) return false;
    this.collectLoot(removed.loot, 'hand');
    return true;
  }

  private harvestIslandResource():boolean{
    const p=this.player.position;
    const node=this.chunks.nearestResource(p.x,p.z,p.y);
    if(!node)return false;
    if(node.kind==='palm'&&this.inventory.getSelectedSlot()?.itemId!=='machado'){
      this.hud.pushToast('Fabrique e selecione um machado para cortar o coqueiro.','warn');return true;
    }
    // Simular toda a coleta primeiro; mochila cheia não remove o recurso.
    const trial=this.inventory.clone();
    for(const item of node.loot)if(trial.addItem(item.itemId,item.count).overflow){
      this.hud.pushToast('Mochila sem espaço. O recurso permanece na ilha.','warn');return true;
    }
    if(!this.chunks.harvest(node.id))return true;
    if(node.kind==='palm'){this.heldTools.trigger('machado');this.inventory.damageSlot(this.inventory.selectedHotbar,1);}
    this.collectLoot(node.loot,'island');
    return true;
  }

  private collectLoot(loot: Array<{ itemId: string; count: number }>, source: string): void {
    for (const entry of loot) {
      if (entry.count <= 0) continue;
      const res = this.inventory.addItem(entry.itemId, entry.count);
      if (res.added > 0) {
        this.bus.emit('itemCollected', { itemId: entry.itemId, count: res.added, source });
        const def = ITEMS[entry.itemId];
        this.hud.pushToast(`+${res.added} ${def?.name ?? entry.itemId}`, 'info');
      }
      if (res.overflow > 0) {
        this.hud.pushToast('Mochila cheia! Esvazie ou construa um Baú.', 'warn');
      }
    }
    this.sfx.playPickup();
  }

  private placeBuildAtGhost(): void {
    const recipe = this.buildRecipe;
    const target = this.ghostTarget;
    if (!recipe || !target || !recipe.placesStructure) return;
    if(this.peerSession&&(Math.abs(target.gx)>64||Math.abs(target.gz)>64)){this.hud.pushToast('Posição indisponível no teste P2P.','warn');return;}
    if(this.peerSession&&this.raftGrid.modules.size>=COOP_MODULES&&!['fundacao','borda_reforcada','fundacao_metal','piso_claro','piso_escuro'].includes(recipe.placesStructure)){this.hud.pushToast('Limite de equipamentos no teste P2P.','warn');return;}
    const checked = evaluateBuild(this.raftGrid,recipe.placesStructure,target.gx,target.gz,this.inventory.hasItems(recipe.ingredients),this.buildRotation, target.level ?? 0);
    if (!checked.valid) {
      this.hud.pushToast(checked.reason, 'warn');
      return;
    }

    if(this.peerSession&&!this.peerSession.host){this.requestPeerEconomy({action:'build',recipe:recipe.id,gx:target.gx,gz:target.gz,rotation:this.buildRotation});return;}
    const kind = recipe.placesStructure;
    let placedOk = false;

    if (kind === 'fundacao') {
      const res = this.raftGrid.addFoundation(target.gx, target.gz);
      placedOk = res.ok;
    } else if (kind === 'borda_reforcada') {
      const res = this.raftGrid.reinforceFoundation(target.gx, target.gz);
      placedOk = res.ok;
    } else if(kind==='fundacao_metal'){
      placedOk=this.raftGrid.upgradeMetal(target.gx,target.gz).ok;
    } else if(kind==='piso_claro'||kind==='piso_escuro'){
      placedOk=this.raftGrid.setFinish(target.gx,target.gz,kind==='piso_claro'?'light':'dark').ok;
    } else {
      const res = this.raftGrid.placeModule(kind, target.gx, target.gz, this.buildRotation, recipe.structureMass ?? 20, target.level ?? 0);
      placedOk = res.ok;
    }

    if (placedOk) {
      this.inventory.consumeItems(recipe.ingredients);
      this.raftRenderer.syncWithGrid(this.raftGrid);
      this.quests.syncFoundationCount(this.raftGrid.foundations.size);
      this.bus.emit('structurePlaced', { kind, gx: target.gx, gz: target.gz });
      this.sfx.playBuild();
      if (kind === 'borda_reforcada') this.hud.pushToast('Borda reforçada instalada: 220/220 HP.', 'success');
      else if(kind==='ancora')this.hud.pushToast('Âncora instalada! Pressione H ou toque em Âncora para lançá-la.', 'success');
      else this.hud.pushToast(recipe.name + ' instalada.', 'success');
      this.updateBuildGhost();
      if (kind !== 'fundacao' && kind !== 'borda_reforcada') {
        this.exitBuildMode();
      }
    }
  }

  private handleDemolishAtGhost(): void {
    this.updateBuildGhost();
    if (!this.ghostTarget) return;
    const { gx, gz } = this.ghostTarget;
    const kind=this.buildRecipe?.placesStructure;
    const mod=kind?this.raftGrid.modulesAt(gx,gz).find(m=>m.kind===kind&&(m.level??0)===(this.ghostTarget?.level??0)&&(!['parede','porta','janela','corrimao'].includes(kind)||m.rotation===this.buildRotation)):undefined;
    if(mod){
      if(mod.storedItems&&Object.values(mod.storedItems).some(v=>v>0)){this.hud.pushToast('Esvazie o baú antes de desmontar.','warn');return;}
      this.raftGrid.modules.delete(moduleKey(mod.kind,gx,gz,mod.rotation,mod.level??0));
      const recipe=this.buildRecipe!;
      for(const ingredient of recipe.ingredients){const count=Math.floor(ingredient.count/2);if(count>0)this.inventory.addItem(ingredient.itemId,count);}
      this.raftRenderer.syncWithGrid(this.raftGrid);this.updateBuildGhost();this.hud.pushToast('Módulo desmontado.','info');return;
    }
    if(kind&&kind!=='fundacao'&&kind!=='borda_reforcada'){this.hud.pushToast('Selecione a peça correspondente para desmontar.','warn');return;}
    if(this.raftGrid.modulesAt(gx,gz).length){this.hud.pushToast('Desmonte os módulos antes de remover a fundação.','warn');return;}
    const res = StructureGraph.removeFoundation(this.raftGrid, gx, gz, false);
    if (!res.ok) {
      this.hud.pushToast(res.reason ?? 'Não foi possível desmontar.', 'warn');
      return;
    }
    // Reembolso de 50% (1 madeira + 1 plástico)
    this.inventory.addItem('madeira', 1);
    this.inventory.addItem('plastico', 1);
    this.raftRenderer.syncWithGrid(this.raftGrid);
    this.quests.syncFoundationCount(this.raftGrid.foundations.size);
    this.updateBuildGhost();
    this.hud.pushToast('Fundação desmontada (50% de reembolso).', 'info');
  }

  private exitBuildMode(): void {
    this.buildRecipe = null;
    this.ghostTarget = null;
    this.raftRenderer.hideGhost();
  }

  private handlePlayerDeath(): void {
    this.helmKey=null;this.rowing=false;
    const lost = this.survival.difficulty === 'historia' ? [] : this.inventory.applyNormalDeathPenalty();
    this.survival.respawn();
    if (this.raftGrid.foundations.size === 0) {
      this.raftGrid.createStarterRaft();
      this.raftRenderer.syncWithGrid(this.raftGrid);
    }
    this.player.moveToRaftSafe(this.raftRenderer, this.raftGrid);
    const msg =
      lost.length > 0
        ? 'Você desmaiou no mar e renasceu na jangada (20% dos materiais comuns perdidos).'
        : 'Você renasceu na jangada com segurança!';
    this.hud.pushToast(msg, 'warn');
  }

  private getNearbyDoor(){if(this.player.inWater)return null;const p=this.player.position,l=this.raftRenderer.worldToLocalXZ(p.x,p.z,this.localQuery);return nearDoor(this.raftGrid,l.x,l.y,p.y-this.raftRenderer.root.position.y);}
  private useStair():boolean{
    if(this.player.inWater)return false;
    const p=this.player.position,local=this.raftRenderer.worldToLocalXZ(p.x,p.z,this.localQuery);
    const stair=nearbyStair(this.raftGrid,local.x,local.y);if(!stair)return false;
    const rel=p.y-this.raftRenderer.root.position.y;
    if(rel>UPPER_Y+.65||rel<-.2)return false;
    const upper=adjacentUpper(this.raftGrid,stair.gx,stair.gz);if(!upper)return false;
    const down=rel>UPPER_Y-.5;
    this.raftRenderer.localToWorld(down?stair.gx:upper.gx,down?.26:UPPER_Y+.04,down?stair.gz:upper.gz,p);
    this.player.velocity.set(0,0,0);this.hud.pushToast(down?'Você desceu ao convés.':'Você subiu ao segundo andar.','info');return true;
  }

  private isOnDeck():boolean{
    const p=this.player.position,local=this.raftRenderer.worldToLocalXZ(p.x,p.z,this.localQuery);
    const f=this.raftGrid.getFoundation(Math.round(local.x),Math.round(local.y));
    return Boolean(f)&&Math.abs(p.y-(this.raftRenderer.root.position.y+.21))<.65&&!this.player.inWater;
  }

  private toggleRowing():void{
    if(this.peerSession&&!this.peerSession.host){
      this.hud.pushToast('O anfitrião controla o remo. Use H para pedir a âncora.','info');return;
    }
    if(this.rowing){this.rowing=false;this.resetMenuInput();this.hud.pushToast('Remo guardado.','info');return;}
    if(!this.isOnDeck()){this.hud.pushToast('Suba na jangada antes de remar.','warn');return;}
    if(!this.inventory.getItemCount('remo')){this.hud.pushToast('Fabrique um remo na mochila: 2 madeiras + 1 plástico.','warn');return;}
    this.exitBuildMode();this.helmKey=null;this.resetMenuInput();this.rowing=true;
    this.hud.pushToast(this.raftGrid.isAnchorDropped()?'Remo pronto. Recolha a âncora [H].':'Remo: W/S avançar e recuar, A/D virar. [O/E] sair.','info');
  }

  private toggleMotor():void{
    if(this.helmKey&&this.raftGrid.modules.get(this.helmKey)?.kind==='motor'){this.helmKey=null;this.resetMenuInput();return;}
    if(!this.isOnDeck()){this.hud.pushToast('Suba na jangada para pilotar.','warn');return;}
    const m=[...this.raftGrid.modules.entries()].find(([,v])=>v.kind==='motor'&&(v.fuel??0)>0);
    if(!m){this.hud.pushToast('Instale um motor e abasteça com combustível artesanal.','warn');return;}
    this.exitBuildMode();this.rowing=false;this.resetMenuInput();this.helmKey=m[0];
    this.hud.pushToast('Motor: W/S acelerar e recuar, A/D virar; H âncora.','info');
  }
  private refuelMotor():void{
    if(!this.isOnDeck())return;
    const m=[...this.raftGrid.modules.values()].find(v=>v.kind==='motor'&&(v.fuel??0)<=MOTOR_CAPACITY-FUEL_SECONDS);
    if(!m){this.hud.pushToast('Motor ausente ou tanque quase cheio.','warn');return;}
    if(!this.inventory.consumeItems([{itemId:'combustivel',count:1}])){this.hud.pushToast('Fabrique combustível artesanal na mochila.','warn');return;}
    m.fuel=(m.fuel??0)+FUEL_SECONDS;this.hud.pushToast('Motor abastecido: '+Math.floor(m.fuel)+' s.','success');
  }
  private toggleEquipment(kind:'farol_nav'|'radar'):void{
    if(!this.isOnDeck())return;
    const modules=[...this.raftGrid.modules.values()].filter(m=>m.kind===kind);
    if(!modules.length){this.hud.pushToast('Construa o equipamento no menu B.','warn');return;}
    const active=!modules.some(m=>m.active);for(const m of modules){m.active=active;this.raftRenderer.syncDynamicModule(m);}
    this.radarTimer=0;this.hud.pushToast((kind==='radar'?'Radar':'Farol')+(active?' ligado.':' desligado.'),'info');
  }
  private toggleNavModule(kind:'ancora'|'vela'):void{
    if(this.peerSession&&!this.peerSession.host){if(kind==='ancora'&&this.isOnDeck()&&this.raftGrid.hasModuleKind('ancora')){if(this.peerSession.requestAnchor())this.hud.pushToast('Solicitação de âncora enviada.','info');}else this.hud.pushToast('A navegação é controlada pelo anfitrião.','info');return;}
    if(!this.isOnDeck()){this.hud.pushToast('Suba na jangada para controlar a '+(kind==='ancora'?'âncora.':'vela.'),'warn');return;}
    const modules=[...this.raftGrid.modules.values()].filter(m=>m.kind===kind);
    if(!modules.length){this.hud.pushToast(kind==='ancora'?'Construa uma âncora improvisada no menu B.':'Construa uma vela no menu B.','warn');return;}
    const active=!modules.some(m=>m.active);
    for(const m of modules){m.active=active;this.raftRenderer.syncDynamicModule(m);}
    this.hud.pushToast(kind==='ancora'?(active?'Âncora lançada: jangada parada.':'Âncora recolhida: navegação livre.'):(active?'Vela aberta.':'Vela recolhida.'),'info');
  }

  private canBoardRaft():boolean{
    if(!this.player.inWater||this.player.underwater)return false;
    const p=this.player.position,local=this.raftRenderer.worldToLocalXZ(p.x,p.z,this.localQuery);
    const ladder=[...this.raftGrid.modules.values()].some(m=>(m.kind==='escada'||m.kind==='plataforma_mergulho')&&Math.hypot(local.x-m.gx,local.y-m.gz)<=3);
    return deckDistance(local.x,local.y,this.raftGrid.foundations.values())<=(ladder?2.5:1.5)&&p.y>=this.raftRenderer.root.position.y-(ladder?2.4:1.6);
  }
  private tryBoardRaft():boolean{
    if(!this.canBoardRaft())return false;
    const p=this.player.position,local=this.raftRenderer.worldToLocalXZ(p.x,p.z,this.localQuery);
    let best=Infinity,target:{gx:number;gz:number}|null=null;
    for(const f of this.raftGrid.foundations.values()){const d=(f.gx-local.x)**2+(f.gz-local.y)**2;if(d<best){best=d;target=f;}}
    if(!target)return false;
    this.player.position.copy(this.raftRenderer.getCellWorldPosition(target.gx,target.gz));this.player.velocity.set(0,0,0);
    this.player.inWater=false;this.player.underwater=false;
    this.hud.pushToast('Você voltou à jangada.','success');return true;
  }

  private findNearestModule(maxDist: number) {
    const p=this.raftRenderer.worldToLocalXZ(this.player.position.x,this.player.position.z,this.localQuery);
    return nearestGridEntry(this.raftGrid.modules,p.x,p.y,maxDist,m=>!isArchitecture(m.kind));
  }

  private findNearestDamagedFoundation(maxDist: number) {
    const p=this.raftRenderer.worldToLocalXZ(this.player.position.x,this.player.position.z,this.localQuery);
    return nearestGridEntry(this.raftGrid.foundations,p.x,p.y,maxDist,f=>f.hp<f.maxHp);
  }

  private getActiveChestView(): ChestView | null {
    if (!this.activeChestId) return null;
    for (const m of this.raftGrid.modules.values()) {
      if (m.id === this.activeChestId && m.kind === 'bau') {
        return serializeChestView(m);
      }
    }
    return null;
  }

  private getChestItemCounts(): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const m of this.raftGrid.modules.values()) {
      if (m.kind !== 'bau') continue;
      const inv = openChestInventory(m);
      for (const s of inv.slots) {
        if (s) counts[s.itemId] = (counts[s.itemId] ?? 0) + s.count;
      }
    }
    return counts;
  }

  private getChestRevision(chestId: string): number {
    for (const m of this.raftGrid.modules.values()) {
      if (m.id === chestId && m.kind === 'bau') return Math.max(1, m.chestRevision ?? 1);
    }
    return 1;
  }

  private recordSharedCraft(id:string){
    const recipe=RECIPES.find(r=>r.id===id);
    if(!recipe?.outputItemId)return;
    const count=recipe.outputCount??1;
    this.bus.emit('crafted',{recipeId:id,itemId:recipe.outputItemId,count});
    if(recipe.outputItemId==='agua_pura')this.bus.emit('waterPurified',{count});
  }

  private buildPanelContext(): PanelContext {
    const peer = this.peerSession;
    const activeChest = this.getActiveChestView();
    const chestCounts = this.getChestItemCounts();
    const partnerSlot = peer
      ? peer.host
        ? (this.guestInventory?.getSelectedSlot() ?? null)
        : this.partnerEquippedSlot
      : null;

    return {
      onClose: () => {
        this.activeChestId = null;
        this.resumeAfterMenu();
      },
      peerBuildOnly: Boolean(peer),
      peerOnline: Boolean(peer?.online),
      partnerSlot,
      activeChest,
      chestCounts,
      useChestsForCraft: this.useChestsForCraft,
      onToggleUseChestsForCraft: (use) => {
        this.useChestsForCraft = use;
        this.modals.refreshIfOpen(this.buildPanelContext());
      },
      inventory: this.inventory,
      quests: this.quests,
      options: this.options,
      hasPurifier: this.raftGrid.hasModuleKind('purificador'),
      hasGrill: this.raftGrid.hasModuleKind('churrasqueira'),
      onCraft: (recipe) => {
        if (peer) {
          if (!peer.host) {
            this.requestPeerEconomy({ action: 'craft', recipe: recipe.id, useChests: this.useChestsForCraft });
            return;
          }
          if (craftShared(this.inventory, recipe.id, this.raftGrid, this.useChestsForCraft)) {
            this.recordSharedCraft(recipe.id);
            this.sfx.playBuild();
            this.modals.refreshIfOpen(this.buildPanelContext());
            this.updateHud();
            this.hud.pushToast(`Fabricado: ${recipe.name}`, 'success');
          } else {
            this.hud.pushToast('Recursos, bancada ou espaço insuficientes.', 'warn');
          }
          return;
        }
        if (this.useChestsForCraft) {
          if (craftShared(this.inventory, recipe.id, this.raftGrid, true)) {
            this.bus.emit('crafted', {
              recipeId: recipe.id,
              itemId: recipe.outputItemId ?? '',
              count: recipe.outputCount ?? 1,
            });
            this.sfx.playBuild();
            this.hud.pushToast(`Fabricado: ${recipe.name}`, 'success');
            this.modals.refreshIfOpen(this.buildPanelContext());
            return;
          }
        }
        const res = this.inventory.craft(recipe);
        if (!res.ok) {
          this.hud.pushToast(res.reason ?? 'Não foi possível fabricar.', 'warn');
          return;
        }
        this.bus.emit('crafted', {
          recipeId: recipe.id,
          itemId: recipe.outputItemId ?? '',
          count: recipe.outputCount ?? 1,
        });
        this.sfx.playBuild();
        this.hud.pushToast(`Fabricado: ${recipe.name}`, 'success');
        this.modals.refreshIfOpen(this.buildPanelContext());
      },
      onGivePartner: (idx, amount) => {
        if (!peer) return;
        if (!peer.host) {
          this.requestPeerEconomy({ action: 'givePartner', fromSlot: idx, amount });
          return;
        }
        const guest = this.guestInventory;
        const remote = peer.remotePose;
        if (!guest || !remote) {
          this.hud.pushToast('Parceiro indisponível.', 'warn');
          return;
        }
        const dist = Math.hypot(remote.x - this.player.position.x, remote.z - this.player.position.z);
        const res = transferToPartner(this.inventory, guest, idx, amount, dist);
        if (!res.ok) {
          this.hud.pushToast(res.reason ?? 'Não foi possível transferir.', 'warn');
          return;
        }
        this.sfx.playPickup();
        this.hud.pushToast('Item enviado para o parceiro.', 'success');
        this.modals.refreshIfOpen(this.buildPanelContext());
        this.updateHud();
      },
      onSwapPartnerEquipment: (idx) => {
        if (!peer) return;
        if (!peer.host) {
          const partnerIdx = this.guestInventory?.selectedHotbar ?? 0;
          this.requestPeerEconomy({ action: 'swapEquipment', mySlot: idx, partnerSlot: partnerIdx });
          return;
        }
        const guest = this.guestInventory;
        const remote = peer.remotePose;
        if (!guest || !remote) {
          this.hud.pushToast('Parceiro indisponível.', 'warn');
          return;
        }
        const dist = Math.hypot(remote.x - this.player.position.x, remote.z - this.player.position.z);
        const res = swapPartnerSlot(this.inventory, idx, guest, guest.selectedHotbar, dist);
        if (!res.ok) {
          this.hud.pushToast(res.reason ?? 'Não foi possível trocar.', 'warn');
          return;
        }
        this.sfx.playPickup();
        this.hud.pushToast('Equipamento trocado com o parceiro!', 'success');
        this.modals.refreshIfOpen(this.buildPanelContext());
        this.updateHud();
      },
      onChestDeposit: (chestId, fromSlot, amount) => {
        const rev = this.getChestRevision(chestId);
        if (peer && !peer.host) {
          this.requestPeerEconomy({ action: 'chestDeposit', chestId, chestRevision: rev, fromSlot, amount });
          return;
        }
        const local = this.raftRenderer.worldToLocalXZ(this.player.position.x, this.player.position.z, this.localQuery);
        const res = executeChestAction(this.raftGrid, this.inventory, { action: 'chestDeposit', chestId, chestRevision: rev, fromSlot, amount }, local.x, local.y);
        if (!res.ok) this.hud.pushToast(res.reason ?? 'Falha ao depositar.', 'warn');
        else this.sfx.playPickup();
        this.modals.refreshIfOpen(this.buildPanelContext());
        this.updateHud();
      },
      onChestWithdraw: (chestId, fromSlot, amount) => {
        const rev = this.getChestRevision(chestId);
        if (peer && !peer.host) {
          this.requestPeerEconomy({ action: 'chestWithdraw', chestId, chestRevision: rev, fromSlot, amount });
          return;
        }
        const local = this.raftRenderer.worldToLocalXZ(this.player.position.x, this.player.position.z, this.localQuery);
        const res = executeChestAction(this.raftGrid, this.inventory, { action: 'chestWithdraw', chestId, chestRevision: rev, fromSlot, amount }, local.x, local.y);
        if (!res.ok) this.hud.pushToast(res.reason ?? 'Falha ao retirar.', 'warn');
        else this.sfx.playPickup();
        this.modals.refreshIfOpen(this.buildPanelContext());
        this.updateHud();
      },
      onChestMove: (chestId, from, to) => {
        const rev = this.getChestRevision(chestId);
        if (peer && !peer.host) {
          this.requestPeerEconomy({ action: 'chestMove', chestId, chestRevision: rev, from, to });
          return;
        }
        const local = this.raftRenderer.worldToLocalXZ(this.player.position.x, this.player.position.z, this.localQuery);
        const res = executeChestAction(this.raftGrid, this.inventory, { action: 'chestMove', chestId, chestRevision: rev, from, to }, local.x, local.y);
        if (!res.ok) this.hud.pushToast(res.reason ?? 'Falha ao mover no baú.', 'warn');
        this.modals.refreshIfOpen(this.buildPanelContext());
      },
      onChestSplit: (chestId, index) => {
        const rev = this.getChestRevision(chestId);
        if (peer && !peer.host) {
          this.requestPeerEconomy({ action: 'chestSplit', chestId, chestRevision: rev, index });
          return;
        }
        const local = this.raftRenderer.worldToLocalXZ(this.player.position.x, this.player.position.z, this.localQuery);
        const res = executeChestAction(this.raftGrid, this.inventory, { action: 'chestSplit', chestId, chestRevision: rev, index }, local.x, local.y);
        if (!res.ok) this.hud.pushToast(res.reason ?? 'Falha ao dividir no baú.', 'warn');
        this.modals.refreshIfOpen(this.buildPanelContext());
      },
      onChestSort: (chestId) => {
        const rev = this.getChestRevision(chestId);
        if (peer && !peer.host) {
          this.requestPeerEconomy({ action: 'chestSort', chestId, chestRevision: rev });
          return;
        }
        const local = this.raftRenderer.worldToLocalXZ(this.player.position.x, this.player.position.z, this.localQuery);
        const res = executeChestAction(this.raftGrid, this.inventory, { action: 'chestSort', chestId, chestRevision: rev }, local.x, local.y);
        if (!res.ok) this.hud.pushToast(res.reason ?? 'Falha ao organizar baú.', 'warn');
        this.modals.refreshIfOpen(this.buildPanelContext());
      },
      onSelectBuild: (_kind: StructureKind, recipe: RecipeDef) => {
        this.buildRecipe = recipe;
        this.buildRotation = 0;
        this.resumeAfterMenu();
        this.hud.pushToast('Construção · '+recipe.name+' · '+(this.hud.touchActive?'Toque em Usar para montar':'Clique para montar'), 'info');
      },
      onUseInventorySlot: (idx) => {
        if(this.peerSession){this.hud.pushToast('Consumo será ativado com sobrevivência cooperativa.','info');return;}
        const slot = this.inventory.slots[idx];
        if (!slot) return;
        if (this.survival.consumeItem(slot.itemId)) {
          this.inventory.consumeSlot(idx);
          this.sfx.playPickup();
          this.modals.refreshIfOpen(this.buildPanelContext());
        }
      },
      onMoveToHotbar: (idx) => {
        if (idx >= 8) {
          if(this.peerSession&&!this.peerSession.host){this.requestPeerEconomy({action:'move',from:idx,to:this.inventory.selectedHotbar});return;}
          this.inventory.swapSlots(idx, this.inventory.selectedHotbar);
          this.modals.refreshIfOpen(this.buildPanelContext());
        } else {
          this.inventory.selectHotbar(idx);
          this.modals.refreshIfOpen(this.buildPanelContext());
        }
        this.updateHud();
      },
      onSwapSlots: (from, to) => {
        if(this.peerSession&&!this.peerSession.host){this.requestPeerEconomy({action:'move',from,to});return;}
        if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 ||
            from >= this.inventory.capacity || to >= this.inventory.capacity || from === to || !this.inventory.slots[from]) return;
        this.inventory.moveSlot(from, to);
        this.modals.refreshIfOpen(this.buildPanelContext());
        this.updateHud();
      },
      onOrganizeInventory: () => {
        if(this.peerSession&&!this.peerSession.host){this.requestPeerEconomy({action:'sort'});return;}
        this.inventory.organizeBackpack();
        this.modals.refreshIfOpen(this.buildPanelContext());
        this.updateHud();
      },
      onSplitSlot: (idx) => {
        if(this.peerSession&&!this.peerSession.host){this.requestPeerEconomy({action:'split',index:idx});return;}
        if (this.inventory.splitSlot(idx)) {
          this.modals.refreshIfOpen(this.buildPanelContext());
        }
      },
      onOptionsChanged: (opts) => {
        this.applyOptions(opts);
      },
      onManualSave: () => {
        void this.saveWorld('rotating');
      },
      onExportSave: () => this.exportSaveFile(),
      onImportSave: (raw) => {
        const res = this.store.parseImportJson(raw);
        if (!res.ok) {
          this.hud.pushToast(res.error, 'danger');
          return;
        }
        this.restoreFromSave(res.data);
        this.modals.closeAll();
        this.resumeAfterMenu();
        this.hud.pushToast('Mundo importado!', 'success');
      },
    };
  }

  private resetMenuInput(): void {
    this.keys.clear();
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.touchJumpQueued = false;
    this.yawDeltaAccum = 0;
    this.pitchDeltaAccum = 0;
    this.lastDragLook = null;
  }

  private resumeAfterMenu(): void {
    this.resetMenuInput();
    if (this.started) this.loop.paused = false;
  }

  private openPanel(tab: PanelTab): void {
    if(this.peerSession&&(!['mochila','construcao','bau','diario'].includes(tab)||!this.peerInventoryReady)){this.hud.pushToast('Aguarde a sincronização da mochila. Saves ficam no menu Esc.','info');return;}
    this.helmKey=null;this.rowing=false;this.binocular=false;
    if (!this.started) return;
    this.resetMenuInput();
    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock?.();
    }
    this.loop.paused = !this.peerSession&&(this.survival.difficulty === 'historia' || this.shark.state === 'PATROL');
    this.modals.openPanel(tab, this.buildPanelContext());
  }

  private openPauseMenu(): void {
    if (!this.started) return;
    this.resetMenuInput();
    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock?.();
    }
    if(this.peerSession){this.rowing=false;this.helmKey=null;}
    this.loop.paused = !this.peerSession;
    this.modals.showPauseMenu({
      onResume: () => this.resumeAfterMenu(),
      onSave: () => {
        void this.saveWorld('rotating');
      },
      onExport: () => this.exportSaveFile(),
      onOpenOptions: () => this.openPanel('opcoes'),
      onLeavePeer:this.peerSession?()=>{this.peerSession?.close();window.location.reload();}:undefined,
      canSaveCoop: Boolean(this.peerSession?.host),
    });
  }

  private applyOptions(opts: GameOptions): void {
    const changeWater=this.options.waterDetail!==opts.waterDetail;
    this.options = opts;
    if(changeWater){
      this.scene.remove(this.ocean.mesh);this.ocean.dispose();
      this.ocean=new OceanRenderer(!opts.waterDetail,this.skyDome.noise);this.scene.add(this.ocean.mesh);
    }
    this.chunks.viewDistance=opts.viewDistance;
    this.chunks.canopyDistance=opts.canopyDistance;
    if(this.hud.isPerformanceVisible()!==opts.showFps)this.hud.togglePerformance();
    if(!opts.particles)this.waterFx.reset();
    this.store.saveOptions(opts);
    if(this.activeQuality!==opts.quality){
      const low=opts.quality==='baixo';
      this.chunks.setQuality(low);this.dive.setQuality(low);
      this.chunks.update(this.player.position.x,this.player.position.z,2);

      this.resolution=new AdaptiveResolution(low,this.isMobileDevice(),window.devicePixelRatio||1);
      this.renderer.setPixelRatio(this.resolution.scale*this.options.resolutionScale);
      this.weather.sunLight.shadow.map?.dispose();this.weather.sunLight.shadow.map=null;
      this.weather.sunLight.shadow.mapSize.set(low?512:1024,low?512:1024);
      this.renderer.shadowMap.needsUpdate=true;
      this.activeQuality=opts.quality;
    }
    const pixelRatio=this.resolution.scale*opts.resolutionScale;
    if(pixelRatio!==this.renderer.getPixelRatio())this.renderer.setPixelRatio(pixelRatio);
    document.documentElement.style.setProperty('--hud-scale', String(opts.hudScale));
    document.body.classList.toggle('high-contrast', opts.highContrast);
    this.camera.fov = opts.fov;
    this.camera.updateProjectionMatrix();
    this.renderer.shadowMap.enabled=opts.shadows;this.renderer.shadowMap.needsUpdate=true;
    this.sfx.setVolume(opts.masterVolume);
    this.sfx.setMix(opts.effectsVolume,opts.ambienceVolume);
    if(this.started&&opts.masterVolume>0)this.sfx.startAmbience();

    const showTouch =
      opts.touchControls === 'on' || (opts.touchControls === 'auto' && this.isMobileDevice());
    this.hud.setTouchVisible(showTouch);
  }

  private isMobileDevice(): boolean {
    return typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0);
  }

  private buildSaveData(): WorldSaveData {
    const remote = this.peerSession?.remotePose;
    const coopPeers =
      this.peerSession?.host && this.guestInventory
        ? {
            guest_1: {
              inventory: this.guestInventory.serialize(),
              position: remote
                ? { x: remote.x, y: remote.y, z: remote.z }
                : { x: this.raftRenderer.x + 1, y: 0.65, z: this.raftRenderer.z },
            },
          }
        : undefined;

    return {
      schemaVersion: SAVE_SCHEMA_VERSION,
      mode: this.peerSession ? 'coop' : 'solo',
      worldId: this.worldId,
      seed: this.seed,
      islandVersion:this.archipelago?2:1,
      epoch: this.epoch,
      savedAtIso: new Date().toISOString(),
      clock: this.clock.serialize(),
      raftTransform: {
        x: this.raftRenderer.x,
        z: this.raftRenderer.z,
        heading: this.raftRenderer.heading,
      },
      playerPosition: {
        x: this.player.position.x,
        y: this.player.position.y,
        z: this.player.position.z,
      },
      inventory: this.inventory.serialize(),
      survival: this.survival.serialize(),
      raft: this.raftGrid.serialize(),
      quests: this.quests.serialize(),
      depletedIslandResources:this.chunks.serializeResources(),
      discoveredChunks:this.discovery.serialize(),
      animalDeltas:this.fauna.serialize(),
      depletedDiveResources:this.dive.serialize(),
      bossState: this.shark.serialize(),
      ...(coopPeers ? { coopPeers } : {}),
      worldFlags: {
        wreckLooted: this.wreckLooted,
        buoyInspected: this.buoyInspected,
        sharkRepelledCount: this.sharkRepelledCount,
      },
    };
  }

  private async saveWorld(mode: 'rotating' | 'checkpoint'): Promise<void> {
    if(this.peerSession && !this.peerSession.host)return;
    const scope = this.peerSession ? 'coop' : 'solo';
    try {
      this.saveStatus = 'Salvando...';
      const data = this.buildSaveData();
      if (mode === 'checkpoint') {
        await this.store.writeSlot(scope === 'coop' ? 'coop_checkpoint' : 'checkpoint', data);
      } else {
        await this.store.saveRotating(data, scope);
      }
      this.saveStatus = `${scope === 'coop' ? 'Coop salvo' : 'Salvo'} ${this.clock.getFormattedTime()}`;
    } catch {
      this.saveStatus = 'Erro ao salvar';
    }
  }

  private exportSaveFile(): void {
    if(this.peerSession && !this.peerSession.host)return;
    const json = this.store.exportJson(this.buildSaveData());
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mare-perdida-${this.worldId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  private buildCombatWorld() {
    return {
      shark: this.shark,
      fauna: this.fauna,
      predators: this.predators,
      grid: this.raftGrid,
      raftToLocal: (wx: number, wz: number) => {
        const l = this.raftRenderer.worldToLocalXZ(wx, wz, this.localQuery);
        return { gx: Math.round(l.x), gz: Math.round(l.y) };
      },
      cooldowns: this.combatCooldowns,
      nowMs: performance.now(),
    };
  }

  private hostCombatActor() {
    return {
      actorId: 'host',
      position: { x: this.player.position.x, y: this.player.position.y, z: this.player.position.z },
      downed: this.hostDowned,
      inventory: this.inventory,
    };
  }

  private applyGuestDamage(dmg: number): void {
    if (this.guestDowned) return;
    this.guestHp = Math.max(0, this.guestHp - dmg);
    if (this.guestHp <= 0) {
      this.guestDowned = true;
      this.guestDownedTimer = REVIVE_WINDOW_SEC;
      this.hud.pushToast('Parceiro incapacitado! Aproxime-se e use [E/Ação] para resgatar.', 'danger');
    }
  }

  private applyHostDamage(dmg: number): void {
    if (this.hostDowned) return;
    this.survival.applyDamage(dmg);
    if (this.survival.health <= 0) {
      this.hostDowned = true;
      this.hostDownedTimer = REVIVE_WINDOW_SEC;
      this.survival.dead = false;
      this.hud.pushToast('Você caiu! Aguarde o parceiro resgatar com [E/Ação].', 'danger');
    }
  }

  private runCoopCombatHost(dt: number, peer: PresenceSession): void {
    const remote = peer.remotePose;
    const playerCount = peer.online ? 2 : 1;
    this.shark.setPlayerCount(playerCount);

    const guestPos=remote&&!this.guestDowned?this.partnerPosition.set(remote.x,remote.y,remote.z):null;
    const hostWet=this.player.inWater&&!this.hostDowned;
    const guestWet=!!(remote?.wet&&guestPos);
    const jaw=this.shark.getPosition();
    const targetPos=guestPos&&guestWet&&(!hostWet||guestPos.distanceToSquared(jaw)<this.player.position.distanceToSquared(jaw))
      ?guestPos:this.player.position;
    const targetWet=targetPos===this.player.position?hostWet:guestWet;

    const prevState = this.shark.state;
    this.shark.update(
      dt,
      this.raftGrid,
      this.raftRenderer,
      targetPos,
      targetWet,
      this.clock.elapsedSeconds,
      this.weather.stormFactor,
      (dmg) => {
        if (targetPos === this.player.position) this.applyHostDamage(dmg);
        else this.applyGuestDamage(dmg);
      },
      () => this.sfx.playSharkAlert(),this.groundAt
    );
    if (prevState !== 'BITING' && this.shark.state === 'BITING'&&!this.shark.targetingSwimmer) {
      this.raftRenderer.syncWithGrid(this.raftGrid);
    }

    // Uma ilha e uma zona de mergulho ativas. Cada animal escolhe o jogador
    // vivo mais próximo naquele ambiente, inclusive se o anfitrião ficou a bordo.
    const hostPos=this.player.position;
    const hostOnLand=!this.hostDowned&&!this.player.inWater&&(this.groundAt(hostPos.x,hostPos.z)??0)>.45;
    const guestOnLand=guestPos&&!remote?.wet&&(this.groundAt(guestPos.x,guestPos.z)??0)>.45;
    const hurtHost=(dmg:number,name:string)=>{this.applyHostDamage(dmg);this.hud.pushToast(name+' atacou!','danger');};
    const hurtGuest=(dmg:number)=>this.applyGuestDamage(dmg);
    const guestLand=guestPos&&guestOnLand&&!hostOnLand;
    const walker=guestLand&&guestPos?guestPos:hostPos;
    const {cx,cz}=chunkAt(walker.x,walker.z);
    const island=guestLand?islandForChunk(this.seed,cx,cz,this.archipelago):this.chunks.nearestIsland(walker.x,walker.z);
    this.fauna.update(dt,island,walker,hostOnLand||!!guestLand,guestLand?hurtGuest:hurtHost,
      (x,z,y,fx,fz)=>this.chunks.blocksMovement(x,z,y,fx,fz),
      guestPos&&guestOnLand&&hostOnLand?{position:guestPos,damage:hurtGuest}:undefined);
    const hostDive=this.player.underwater&&!this.hostDowned;
    const guestDive=guestPos&&guestWet&&guestPos.y+1.58<getWaveHeight(guestPos.x,guestPos.z,this.clock.elapsedSeconds,this.weather.stormFactor)+.05;
    const leadGuest=guestDive&&!hostDive;
    this.predators.update(dt,guestPos&&leadGuest?guestPos:hostPos,hostDive||!!guestDive,this.seed,
      this.options.quality==='baixo',leadGuest?hurtGuest:hurtHost,this.groundAt,
      guestPos&&guestDive&&hostDive?{position:guestPos,damage:hurtGuest}:undefined);

    // Processar requisições de combate do convidado
    const guest = this.guestInventory;
    if (guest) {
      for (const req of peer.takeCombatRequests()) {
        const cached = this.peerLedger.get(req.actionId);
        if (cached) {
          peer.acknowledgeCombat(req.seq, cached.ok, cached.reason, req.actionId);
          continue;
        }
        if (!remote) {
          peer.acknowledgeCombat(req.seq, false, 'Posição do jogador indisponível.', req.actionId);
          continue;
        }
        const res = executeCombatAction(
          this.buildCombatWorld(),
          {
            actorId: 'guest',
            position: { x: remote.x, y: remote.y, z: remote.z },
            downed: this.guestDowned,
            inventory: guest,
          },
          req.command,
          { x: this.player.position.x, y: this.player.position.y, z: this.player.position.z },
          this.hostDowned
        );
        if (res.revivedPartner) {
          this.hostDowned = false;
          this.hostDownedTimer = 0;
          this.survival.health = 45;
          this.hud.pushToast('Parceiro resgatou você!', 'success');
        }
        if (res.repairedCell) {
          this.raftRenderer.syncWithGrid(this.raftGrid);
        }
        this.peerLedger.record(req.actionId, { ok: res.ok, reason: res.reason });
        peer.acknowledgeCombat(req.seq, res.ok, res.reason, req.actionId);
      }
    }

    // Temporizadores de incapacitação / respawn seguro
    if (this.hostDowned) {
      this.hostDownedTimer -= dt;
      if (this.hostDownedTimer <= 0 || this.guestDowned) {
        this.hostDowned = false;
        this.survival.health = 50;
        this.player.moveToRaftSafe(this.raftRenderer, this.raftGrid);
        this.hud.pushToast('Você foi levado de volta à jangada.', 'warn');
      }
    }
    if (this.guestDowned) {
      this.guestDownedTimer -= dt;
      if (this.guestDownedTimer <= 0 || this.hostDowned) {
        this.guestDowned = false;
        this.guestHp = 50;
      }
    }

    peer.broadcastCombat(
      dt,
      this.shark.getNetworkSnapshot(),
      this.fauna.getNetworkSnapshot(),
      this.predators.getNetworkSnapshot(),
      this.hostDowned,
      this.guestDowned,
      Math.round(this.guestHp)
    );
  }

  private updateHud(): void {
    const buoyancy = StructureGraph.computeBuoyancy(this.raftGrid);
    const prompt = this.computePromptText();
    const sharkWarning =
      this.shark.targetingSwimmer
        ? this.shark.state==='TELEGRAPH'?'Mordida na água! Saia do círculo ou use a lança.':'Mandíbula Branca · bote na água'
        : this.shark.state === 'TELEGRAPH'
        ? `Mordida iminente! Use Lança (${this.shark.hp}/${this.shark.maxHp} HP)`
        : this.shark.state === 'BITING'
          ? 'Tubarão atacando a jangada!'
          : null;

    // Bússola indicando região marítima, estrutura próxima e pontos narrativos
    let compassText = oceanZoneLabel(oceanZoneAt(this.seed, this.player.position.x, this.player.position.z));
    const lm = this.landmarks.nearest(this.player.position.x, this.player.position.z, 110);
    if (lm) {
      const lDist = Math.round(Math.hypot(lm.x - this.player.position.x, lm.z - this.player.position.z));
      compassText += ` · ${lm.label} (${lDist} m ${cardinal(bearing(lm.x - this.player.position.x, lm.z - this.player.position.z))})`;
    }
    const nextPoi = this.sector.pois.find((p) => !p.looted);
    if (nextPoi) {
      const dist = Math.round(Math.hypot(nextPoi.x - this.player.position.x, nextPoi.z - this.player.position.z));
      compassText = `${nextPoi.id === 'destrocos_radio' ? 'Destroços Rádio' : 'Boia Vermelha'} (${dist} m)`;
    }

    const radar=this.quests.unlocks.has('radar_portátil')||this.isOnDeck()&&[...this.raftGrid.modules.values()].some(m=>m.kind==='radar'&&m.active);
    if(radar&&this.clock.elapsedSeconds>=this.radarTimer){this.radarTarget=radarIsland(this.seed,this.player.position.x,this.player.position.z,320,this.archipelago);this.radarTimer=this.clock.elapsedSeconds+1;}
    const island=(radar?this.radarTarget:null)??this.chunks.nearestIsland(this.player.position.x,this.player.position.z);
    if(island){
      const distance=Math.max(0,Math.round(Math.hypot(island.x-this.player.position.x,island.z-this.player.position.z)-island.radius));
      if(distance<130||radar)compassText+=' · '+biomeLabel(island)+(distance?' '+distance+' m '+cardinal(bearing(island.x-this.player.position.x,island.z-this.player.position.z)):'');
    }
    const green=this.greenCampaign.target(this.greenTarget());
    if(green)compassText+=' · '+green.label+' '+Math.round(Math.hypot(green.x-this.player.position.x,green.z-this.player.position.z))+' m '+cardinal(bearing(green.x-this.player.position.x,green.z-this.player.position.z));
    else if(this.quests.states.get('M06')?.status==='ACTIVE')compassText+=' · Primeira ilha '+Math.round(Math.hypot(40-this.player.position.x,-67-this.player.position.z))+' m '+cardinal(bearing(40-this.player.position.x,-67-this.player.position.z));
    if(this.player.inWater)compassText+=' · Prof. '+Math.max(0,-this.player.position.y).toFixed(1)+' m';
    const raftDist=Math.round(Math.hypot(this.raftRenderer.x-this.player.position.x,this.raftRenderer.z-this.player.position.z));
    if(!this.isOnDeck())compassText+=' · Jangada '+raftDist+' m '+cardinal(bearing(this.raftRenderer.x-this.player.position.x,this.raftRenderer.z-this.player.position.z));
    else compassText+=' · '+(this.raftGrid.isAnchorDropped()?'Ancorada':this.rowing?'Remando':this.raftGrid.hasActiveSail()?'À vela':'À deriva');
    const engine=this.helmKey?this.raftGrid.modules.get(this.helmKey):undefined;
    const fuel=[...this.raftGrid.modules.values()].find(m=>m.kind==='motor')?.fuel;
    if(fuel!==undefined)compassText+=' · Motor '+Math.ceil(fuel)+' s';
    if(radar)compassText+=' · Radar ativo';
    this.hud.setNavigationState(this.rowing,this.raftGrid.isAnchorDropped(),this.raftGrid.hasActiveSail(),engine?.kind==='motor',[...this.raftGrid.modules.values()].some(m=>m.kind==='farol_nav'&&m.active));
    const hd=headingDegrees(this.raftRenderer.heading);
    compassText+=' · Proa '+cardinal(hd)+' '+Math.round(hd)+'°';

    let peerCompass = this.peerSession ? this.peerSession.status : compassText;
    if(this.peerSession){
      if(this.isOnDeck()){
        peerCompass+=' · Proa '+cardinal(hd)+' '+Math.round(hd)+'°';
        if(fuel!==undefined)peerCompass+=' · Motor '+Math.ceil(fuel)+' s';
        if(this.raftGrid.isAnchorDropped())peerCompass+=' · Ancorada';
      }
      const target=this.greenCampaign.target(this.greenTarget());
      if(target)peerCompass+=' · '+target.label+' '+Math.round(Math.hypot(target.x-this.player.position.x,target.z-this.player.position.z))+' m '+cardinal(bearing(target.x-this.player.position.x,target.z-this.player.position.z));
      else if(this.quests.states.get('M06')?.status==='ACTIVE')peerCompass+=' · Ancore na primeira ilha';
    }
    if (this.peerSession?.remotePose) {
      const rp = this.peerSession.remotePose;
      const pDist = Math.round(Math.hypot(rp.x - this.player.position.x, rp.z - this.player.position.z));
      const pDir = cardinal(bearing(rp.x - this.player.position.x, rp.z - this.player.position.z));
      peerCompass += ` · Parceiro ${pDist} m ${pDir}`;
    }
    const site=currentSite(this.route,this.quests);
    this.hud.update({
      routeHint:site?routeHint(site,this.player.position,this.quests.unlocks.has('bússola_de_precisão')):undefined,
      survival: this.survival,
      inventory: this.inventory,
      quests: this.quests,
      buoyancy,
      clockText: this.clock.getFormattedTime(),
      dayCount: this.clock.dayCount,
      weather: this.weather.weather,
      compassText: peerCompass,
      minimap:this.hud.isMinimapVisible()?minimapSvg(this.seed,this.discovery,this.player.position.x,this.player.position.z,this.raftRenderer.x,this.raftRenderer.z,this.player.yaw,radar,this.peerSession?.remotePose??null,[...this.mapMarkers.values()],this.archipelago,site):'',
      promptText: prompt,
      buildModeLabel: this.buildRecipe ? this.buildRecipe.name : null,
      saveStatus: this.saveStatus,
      sharkWarning: sharkWarning ?? this.predators.warning(this.player.position) ?? this.fauna.warning(this.player.position),
    });
  }

  private fishingHint(){
    const p=this.player.position;
    const school=findSchools(this.seed,p.x,p.z,this.clock.elapsedSeconds,this.groundAt)[0];
    if(!school)return '[F/Usar] Pescar · procure cardumes no mar';
    const dir=cardinal(bearing(school.x-p.x,school.z-p.z));
    return '[F/Usar] Pescar · '+SCHOOL_NAMES[school.kind]+
      (school.distance<=CAST_RANGE?' · pesca dupla':' · '+Math.ceil(school.distance)+' m '+dir);
  }

  private computePromptText(): string {
    if(this.peerSession&&!this.buildRecipe){
      const myDowned = this.peerSession.host ? this.hostDowned : this.guestDowned;
      if (myDowned) return 'Incapacitado — aguarde o parceiro resgatar com [E/Ação]!';
      const partnerDowned = this.peerSession.host ? this.guestDowned : this.hostDowned;
      const partnerPos = this.peerSession.remotePose;
      if (partnerDowned && partnerPos && Math.hypot(partnerPos.x - this.player.position.x, partnerPos.z - this.player.position.z) <= REVIVE_RANGE) {
        return '[E/Ação] Resgatar parceiro';
      }
      if(this.rowing||this.helmKey)return 'W/S avançar e recuar · A/D virar · [E/Ação] sair';
      const point=this.nearbySite();
      if(point)return '[E/Ação] '+point.action;
      const green=this.greenCampaign.nearby(this.greenTarget(),this.player.position);
      if(green)return '[E/Ação] '+green.label;
      if(this.canBoardRaft())return '[E/Ação] Subir na jangada';
      if(this.inventory.getSelectedSlot()?.itemId==='vara_pesca')return this.fishingHint();
      if(this.player.underwater){const p=this.player.position,dn=this.dive.nearest(p.x,p.y,p.z);if(dn)return '[E/Ação] '+dn.label;}
      const poi=this.sector.pois.find(p=>!p.looted&&Math.hypot(p.x-this.player.position.x,p.z-this.player.position.z)<=5.2);
      if(poi)return poi.id==='boia_vermelha'?'[E/Ação] Inspecionar boia':'[E/Ação] Recuperar peças do rádio';
      const rNode=this.chunks.nearestResource(this.player.position.x,this.player.position.z,this.player.position.y);
      if(rNode)return '[E/Ação] '+rNode.label;
      if(this.fauna.nearestLoot(this.player.position))return '[E/Ação] Recolher carne da caça';
      const nearby=this.findNearestModule(2.6);
      if(nearby?.kind==='bau')return '[E/Ação] Abrir baú compartilhado';
      if(this.isOnDeck()){
        if(nearby?.kind==='motor')return this.peerSession.host?'[E/Ação] Abastecer · [K/Motor] Pilotar':'[E/Ação] Abastecer motor';
        if(nearby?.kind==='purificador')return '[E/Ação] Purificar água';
        if(nearby?.kind==='radio')return '[E/Ação] Sintonizar rádio';
        if(nearby?.kind==='cama')return '[E/Ação] Descansar';
      }
      return '[E/Ação] Coletar · [J] Diário · [I] Mochila · [B] Construir';
    }
    if(this.rowing||this.helmKey)return this.raftGrid.isAnchorDropped()?'Âncora baixada — [H] recolher · [E/Ação] sair':(this.rowing?'Remo':this.raftGrid.modules.get(this.helmKey??'')?.kind==='motor'?'Motor':'Leme')+' · W/S avançar/recuar · A/D virar · [E/Ação] sair';
    if(this.canBoardRaft())return '[E/Ação] Subir na jangada';
    const door=this.getNearbyDoor();if(door)return door.active?'[E/Ação] Fechar porta':'[E/Ação] Abrir porta';
    if(!this.player.inWater){const p=this.player.position,local=this.raftRenderer.worldToLocalXZ(p.x,p.z,this.localQuery);if(nearbyStair(this.raftGrid,local.x,local.y))return p.y-this.raftRenderer.root.position.y>UPPER_Y-.5?'[E/Ação] Descer ao convés':'[E/Ação] Subir ao segundo andar';}
    const site=this.nearbySite();
    if(site)return '[E/Ação] '+site.action;
    if(!this.buildRecipe&&this.inventory.getSelectedSlot()?.itemId==='vara_pesca')return this.fishingHint();
    const green=!this.player.inWater?this.greenCampaign.nearby(this.greenTarget(),this.player.position):null;if(green)return '[E/Ação] '+green.label;
    if (this.buildRecipe && !this.ghostTarget) return 'Aponte para o convés ou uma borda próxima (até 5,5 m).';
    if (this.buildRecipe && this.ghostTarget && !this.ghostTarget.valid) return this.ghostTarget.reason;
    if (this.buildRecipe?.placesStructure === 'borda_reforcada') {
      const t = this.ghostTarget;
      const f = t ? this.raftGrid.getFoundation(t.gx,t.gz) : undefined;
      if (!f) return 'Aponte para uma fundação de madeira existente.';
      if (f.reinforced) return 'Borda já reforçada — ' + Math.ceil(f.hp) + '/' + f.maxHp + ' HP';
      return '[Click / F] Reforçar madeira: ' + Math.ceil(f.hp) + '/' + f.maxHp + ' → 220 HP';
    }
    if(this.buildRecipe)return this.hud.touchActive?'Usar para montar · Girar para ajustar':'[F] Colocar peça · [R] Girar · [X] Desmontar';
    if(this.player.inWater){const p=this.player.position,node=this.player.underwater?this.dive.nearest(p.x,p.y,p.z):null;if(node)return '[E/Ação] '+node.label;if(this.player.underwater)return 'Mergulho: olhe e avance · Espaço/Pular sobe';}

    for (const poi of this.sector.pois) {
      if (!poi.looted && Math.hypot(poi.x - this.player.position.x, poi.z - this.player.position.z) <= 5.2) {
        return `[E] Vasculhar ${poi.label}`;
      }
    }

    if(this.fauna.nearestLoot(this.player.position))return '[E/Ação] Recolher carne da caça';
    const resource=this.chunks.nearestResource(this.player.position.x,this.player.position.z,this.player.position.y);
    if(resource)return '[E] '+resource.label;
    const mod = this.findNearestModule(2.6);
    if (mod) {
      const labels: Record<string, string> = {
        purificador: '[E] Purificar água',
        churrasqueira: '[E] Assar peixe',
        cama: '[E] Descansar',
        radio: '[E] Sintonizar Rádio (Lia)',
        leme:'[E] Assumir leme',
        porta:mod.active?'[E/Ação] Fechar porta':'[E/Ação] Abrir porta',
        motor:'[E] Abastecer motor · [K] Pilotar',farol_nav:'[E] Ligar/desligar farol',radar:'[E] Ligar/desligar radar',
        vela: mod.active ? '[E] Recolher vela' : '[E] Abrir vela',
        ancora: mod.active ? '[E] Subir âncora' : '[E] Lançar âncora',
        bau: '[E/Ação] Abrir baú',
        horta: mod.readyCount > 0 ? '[E] Colher fruto salino' : '[E] Plantar semente',
      };
      if (labels[mod.kind]) return labels[mod.kind];
    }

    for (const f of this.sector.flotsam) {
      if (Math.hypot(f.x - this.player.position.x, f.z - this.player.position.z) < 3.4) {
        return '[E] Recolher detrito';
      }
    }

    const sel = this.inventory.getSelectedSlot();
    if(sel?.itemId==='remo')return '[O / Click] Remar · [H] Âncora';
    if (sel?.itemId === 'gancho') return '[Click / F] Lançar gancho';
    if (sel?.itemId === 'lanca') return '[Click / F] Atacar com lança';

    if (sel?.itemId === 'martelo_reparo'){
      const cell=this.findNearestDamagedFoundation(3.2);
      return cell?'Reparar · '+Math.ceil(cell.hp)+'/'+cell.maxHp+' HP · '+(this.hud.touchActive?'Usar':'F'):'Nenhum dano ao alcance';
    }
    return '';
  }
}

export { cellKey };
