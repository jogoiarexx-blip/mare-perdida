import type {PeerLink} from '../net/PeerLink';
import { ITEMS } from '../data/items';
import { gameIcon } from './Icons';
import {renderSettings} from './SettingsView';
import { RECIPES, type RecipeDef, type StructureKind } from '../data/recipes';
import type { Inventory, InventorySlot } from '../player/Inventory';
import type { ChestView } from '../raft/ChestStorage';
import type { QuestEngine } from '../quests/QuestEngine';
import type { GameOptions } from '../save/Store';

export type PanelTab = 'mochila' | 'construcao' | 'bau' | 'diario' | 'opcoes';

export interface PanelContext {
  peerBuildOnly?:boolean;
  peerOnline?: boolean;
  partnerSlot?: InventorySlot | null;
  activeChest?: ChestView | null;
  chestCounts?: Record<string, number>;
  useChestsForCraft?: boolean;
  onToggleUseChestsForCraft?: (use: boolean) => void;
  onClose: () => void;
  inventory: Inventory;
  quests: QuestEngine;
  options: GameOptions;
  hasPurifier: boolean;
  hasGrill: boolean;
  onCraft: (recipe: RecipeDef) => void;
  onSelectBuild: (kind: StructureKind, recipe: RecipeDef) => void;
  onUseInventorySlot: (index: number) => void;
  onMoveToHotbar: (index: number) => void;
  onSwapSlots: (from: number, to: number) => void;
  onSplitSlot: (index: number) => void;
  onOrganizeInventory: () => void;
  onGivePartner?: (index: number, amount?: number) => void;
  onSwapPartnerEquipment?: (index: number) => void;
  onChestDeposit?: (chestId: string, fromSlot: number, amount?: number) => void;
  onChestWithdraw?: (chestId: string, fromSlot: number, amount?: number) => void;
  onChestMove?: (chestId: string, from: number, to: number) => void;
  onChestSplit?: (chestId: string, index: number) => void;
  onChestSort?: (chestId: string) => void;
  onOptionsChanged: (opts: GameOptions) => void;
  onManualSave: () => void;
  onExportSave: () => void;
  onImportSave: (text: string) => void;
}

/**
 * Painel modal em abas (Mochila/Fabricação, Construção, Diário e Opções) + Menus inicial e pausa.
 */
export class Modals {
  private readonly modalBackdrop: HTMLElement;
  private readonly menuBackdrop: HTMLElement;
  private currentTab: PanelTab | null = null;
  private mainSettingsOpen=false;
  closeMainSettings():boolean{
    if(!this.mainSettingsOpen)return false;
    this.mainSettingsOpen=false;this.modalBackdrop.classList.add('hidden');this.menuBackdrop.classList.remove('hidden');
    this.menuBackdrop.querySelector<HTMLButtonElement>('#mm-options')?.focus();return true;
  }
  private lastCtx: PanelContext | null = null;

  constructor(container: HTMLElement) {
    this.modalBackdrop = document.createElement('div');
    this.modalBackdrop.className = 'modal-backdrop hidden';
    container.appendChild(this.modalBackdrop);

    this.menuBackdrop = document.createElement('div');
    this.menuBackdrop.className = 'modal-backdrop hidden';
    container.appendChild(this.menuBackdrop);
  }

  isOpen(): boolean {
    return !this.modalBackdrop.classList.contains('hidden') || !this.menuBackdrop.classList.contains('hidden');
  }

  closeAll(): void {
    this.mainSettingsOpen=false;
    this.currentTab = null;
    this.lastCtx = null;
    this.modalBackdrop.classList.add('hidden');
    this.menuBackdrop.classList.add('hidden');
  }

  showMainMenu(params: {
    hasSave: boolean;
    getOptions:()=>GameOptions;
    onOptionsChanged:(options:GameOptions)=>void;
    onContinue: () => void;
    onNewWorld: (difficulty: 'historia' | 'normal' | 'dificil') => void;
    onImportJson: (raw: string) => void;
    onPeerPlay?: (link:PeerLink)=>void;
  }): void {
    this.menuBackdrop.classList.remove('hidden');
    this.menuBackdrop.innerHTML = `
      <div class="modal-card" style="max-width:520px;text-align:center;">
        <h1 style="margin:0;color:var(--accent);">MARÉ PERDIDA</h1>
        <div style="color:var(--muted);margin-bottom:8px;">O Último Horizonte — Capítulo 1: Mar dos Destroços</div>
        <p style="font-size:0.9em;line-height:1.45;text-align:left;margin:4px 0 10px;">
          Ano 2089. Construa sua jangada, colete destroços com o gancho, purifique água,
          sintonize o sinal de Lia no rádio e enfrente Mandíbula Branca.
        </p>
        ${params.hasSave ? '<button class="btn primary" id="mm-continue">Continuar Mundo Salvo</button>' : ''}
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
          <button class="btn ${params.hasSave ? '' : 'primary'}" id="mm-new-normal">Novo Mundo (Normal)</button>
          <button class="btn" id="mm-new-story">Novo Mundo (História)</button>
          <button class="btn" id="mm-new-hard">Novo Mundo (Difícil)</button>
        </div>
        <div style="display:flex;gap:8px;justify-content:center;margin-top:6px;">
          <label class="btn" style="cursor:pointer;">
            Importar Save (.json)
            <input type="file" id="mm-import" accept=".json,application/json" style="display:none;" />
          </label>
        </div>
        <button class="btn" id="mm-p2p">Sala P2P</button>
        <button class="btn" id="mm-options">Opções</button>
        <div style="font-size:0.8em;color:var(--muted);margin-top:8px;">
          Controles: WASD andar · Espaço pular/nadar · Click/F usar ferramenta · E interagir · B construir · I mochila · J diário · V 1ª/3ª pessoa
        </div>
      </div>
    `;
    this.menuBackdrop.querySelector('#mm-options')?.addEventListener('click',()=>{
      this.mainSettingsOpen=true;this.menuBackdrop.classList.add('hidden');this.modalBackdrop.classList.remove('hidden');
      this.modalBackdrop.innerHTML=`<div class="modal-card settings-card"><header class="settings-header"><div><small>MARÉ PERDIDA</small><h2>Opções</h2></div><button type="button" class="btn" id="mm-options-back">${gameIcon('close')} Voltar [Esc]</button></header><div id="main-settings-body"></div></div>`;
      renderSettings(this.modalBackdrop.querySelector('#main-settings-body')!,params.getOptions(),params.onOptionsChanged);
      this.modalBackdrop.querySelector('#mm-options-back')?.addEventListener('click',()=>this.closeMainSettings());
      this.modalBackdrop.querySelector<HTMLButtonElement>('#mm-options-back')?.focus();
    });
    const p2p = this.menuBackdrop.querySelector<HTMLButtonElement>('#mm-p2p');
    p2p?.addEventListener('click', async () => {
      p2p.disabled = true;
      try {
        const { openPeerDiagnostic } = await import('./PeerDiagnostic');
        openPeerDiagnostic(() => {
          p2p.disabled = false;
          if(!this.menuBackdrop.classList.contains('hidden'))p2p.focus();
        },params.onPeerPlay);
      } catch {
        p2p.disabled = false;
        p2p.textContent = 'Falha ao abrir. Tentar conexão P2P novamente';
      }
    });
    this.menuBackdrop.querySelector('#mm-continue')?.addEventListener('click', () => {
      this.closeAll();
      params.onContinue();
    });
    this.menuBackdrop.querySelector('#mm-new-normal')?.addEventListener('click', () => {
      this.closeAll();
      params.onNewWorld('normal');
    });
    this.menuBackdrop.querySelector('#mm-new-story')?.addEventListener('click', () => {
      this.closeAll();
      params.onNewWorld('historia');
    });
    this.menuBackdrop.querySelector('#mm-new-hard')?.addEventListener('click', () => {
      this.closeAll();
      params.onNewWorld('dificil');
    });
    this.menuBackdrop.querySelector('#mm-import')?.addEventListener('change', async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      const text = await file.text();
      params.onImportJson(text);
    });
  }

  showPauseMenu(params: {
    onResume: () => void;
    onSave: () => void;
    onExport: () => void;
    onOpenOptions: () => void;
    onLeavePeer?:()=>void;
    canSaveCoop?: boolean;
  }): void {
    this.menuBackdrop.classList.remove('hidden');
    const saveButtons = !params.onLeavePeer
      ? '<button class="btn" id="pm-save">Salvar Agora (Slot A/B)</button><button class="btn" id="pm-export">Exportar Save (.json)</button><button class="btn" id="pm-opts">Opções e Acessibilidade</button>'
      : params.canSaveCoop
        ? '<button class="btn" id="pm-save">Salvar Mundo Coop (A/B)</button><button class="btn" id="pm-export">Exportar Save Coop (.json)</button>'
        : '';
    this.menuBackdrop.innerHTML = `
      <div class="modal-card" style="max-width:400px;text-align:center;">
        <h2 style="margin:0;">Jogo Pausado</h2>
        <button class="btn primary" id="pm-resume">Retomar</button>
        ${saveButtons}
        ${params.onLeavePeer?'<button class="btn" id="pm-peer-leave">Encerrar sessão P2P e voltar ao menu</button>':''}
      </div>
    `;
    this.menuBackdrop.querySelector('#pm-resume')?.addEventListener('click', () => {
      this.closeAll();
      params.onResume();
    });
    this.menuBackdrop.querySelector('#pm-peer-leave')?.addEventListener('click',()=>params.onLeavePeer?.());
    this.menuBackdrop.querySelector('#pm-save')?.addEventListener('click', params.onSave);
    this.menuBackdrop.querySelector('#pm-export')?.addEventListener('click', params.onExport);
    this.menuBackdrop.querySelector('#pm-opts')?.addEventListener('click', () => {
      this.menuBackdrop.classList.add('hidden');
      params.onOpenOptions();
    });
  }

  openPanel(tab: PanelTab, ctx: PanelContext): void {
    this.currentTab = tab;
    this.lastCtx = ctx;
    this.modalBackdrop.classList.remove('hidden');
    this.renderPanel();
  }

  refreshIfOpen(ctx: PanelContext): void {
    if (this.currentTab) {
      this.lastCtx = ctx;
      this.renderPanel();
    }
  }

  private renderPanel(): void {
    const ctx = this.lastCtx;
    const tab = this.currentTab;
    if (!ctx || !tab) return;

    this.modalBackdrop.innerHTML = `
      <div class="modal-card">
        <div class="modal-tabs">
          <button class="tab-btn ${tab === 'mochila' ? 'active' : ''}" data-t="mochila">${gameIcon('mochila')} Mochila & Fabricação</button>
          <button class="tab-btn ${tab === 'construcao' ? 'active' : ''}" data-t="construcao">${gameIcon('construcao')} Construção Naval</button>
          ${ctx.activeChest ? `<button class="tab-btn ${tab === 'bau' ? 'active' : ''}" data-t="bau">${gameIcon('bau')} Baú</button>` : ''}
          <button class="tab-btn ${tab === 'diario' ? 'active' : ''}" data-t="diario">${gameIcon('diario')} Diário</button>
          <button class="tab-btn ${tab === 'opcoes' ? 'active' : ''}" data-t="opcoes">${gameIcon('opcoes')} Opções & Saves</button>
          <button class="btn" id="panel-close" style="margin-left:auto;">${gameIcon('close')} Fechar [Esc]</button>
        </div>
        <div class="modal-body" id="panel-body"></div>
      </div>
    `;

    if(ctx.peerBuildOnly)for(const el of this.modalBackdrop.querySelectorAll('[data-t]:not([data-t="construcao"]):not([data-t="mochila"]):not([data-t="bau"]):not([data-t="diario"])'))el.remove();
    this.modalBackdrop.querySelectorAll('[data-t]').forEach((el) => {
      el.addEventListener('click', () => {
        this.currentTab = el.getAttribute('data-t') as PanelTab;
        this.renderPanel();
      });
    });
    this.modalBackdrop.querySelector('#panel-close')?.addEventListener('click', () => {
      this.closeAll();
      ctx.onClose();
    });

    const body = this.modalBackdrop.querySelector('#panel-body')!;
    if (tab === 'mochila') this.renderBackpackAndCraft(body, ctx);
    else if (tab === 'construcao') this.renderBuildTab(body, ctx);
    else if (tab === 'bau') this.renderChestTab(body, ctx);
    else if (tab === 'diario') this.renderJournalTab(body, ctx);
    else this.renderOptionsTab(body, ctx);
  }

  private renderBackpackAndCraft(body: Element, ctx: PanelContext): void {
    const slotsHtml = ctx.inventory.slots
      .map((s, idx) => {
        const def = s ? ITEMS[s.itemId] : null;
        const durability=s?.durability!==undefined&&def?.maxDurability?Math.round(100*s.durability/def.maxDurability):null;
        return `
          <div class="slot-btn mare-inv-tile ${idx<8?'mare-hot-slot':''} ${idx===ctx.inventory.selectedHotbar?'mare-equipped':''}" data-category="${def?.category??'empty'}" data-slot="${idx}" title="${def ? `${def.name}: ${def.description}` : 'Vazio'}">
            <span class="slot-key">${idx < 8 ? `Barra ${idx + 1}` : idx + 1}</span>
            <span class="slot-art">${def ? gameIcon(def.id,'item') : ''}</span>
            <span class="slot-count">${s ? (s.durability !== undefined ? `${s.durability}` : s.count) : ''}</span>
            <span class="mare-item-name">${def?.name??'Vazio'}</span>
            ${durability!==null?`<span class="mare-item-condition"><i style="width:${Math.max(0,Math.min(100,durability))}%"></i></span>`:''}
          </div>`;
      });

    const craftRecipes = RECIPES.filter((r) => !r.placesStructure);
    const chestCounts = ctx.useChestsForCraft ? (ctx.chestCounts ?? {}) : {};
    const totalCount = (itemId: string) => ctx.inventory.getItemCount(itemId) + (chestCounts[itemId] ?? 0);
    const recipesHtml = craftRecipes
      .map((r) => {
        const benchOk =
          r.bench === 'manual' ||
          (r.bench === 'purificador' && ctx.hasPurifier) ||
          (r.bench === 'churrasqueira' && ctx.hasGrill);
        const hasMat = r.ingredients.every((i) => totalCount(i.itemId) >= i.count);
        const canCraft = benchOk && hasMat;
        const ingText = r.ingredients
          .map((i) => `${gameIcon(i.itemId)} ${ITEMS[i.itemId]?.name ?? i.itemId} (${totalCount(i.itemId)}/${i.count})`)
          .join(' · ');
        const benchHint =
          r.bench === 'purificador' && !ctx.hasPurifier
            ? ' [Requer Purificador]'
            : r.bench === 'churrasqueira' && !ctx.hasGrill
              ? ' [Requer Churrasqueira]'
              : '';
        return `
          <div class="recipe-row">
            <div>
              <div class="recipe-title">${gameIcon(r.outputItemId??'empty','item')} <strong>${r.name}</strong>${benchHint}</div>
              <div style="font-size:0.8em;color:var(--muted);">${ingText}</div>
            </div>
            <button class="btn ${canCraft ? 'primary' : ''}" data-craft="${r.id}" ${canCraft ? '' : 'disabled'}>Fabricar</button>
          </div>`;
      })
      .join('');

    const hasChestResources = Boolean(ctx.chestCounts && Object.keys(ctx.chestCounts).length > 0);
    const craftChestToggle = hasChestResources
      ? `<label style="display:flex;align-items:center;gap:6px;font-size:0.84em;margin-bottom:8px;cursor:pointer;"><input type="checkbox" data-use-chests ${ctx.useChestsForCraft ? 'checked' : ''}> Usar recursos dos baús da jangada</label>`
      : '';

    body.innerHTML = `
      <div class="grid-2">
        <div>
          <h3 style="margin-top:0;">Mochila (${ctx.inventory.capacity} slots)</h3>
          <div style="font-size:0.8em;color:var(--muted);margin-bottom:8px;">Arraste ou selecione dois espaços para organizar. Use o botão para consumir/equipar.</div>
          <div class="mare-inv-filter"><input type="search" data-item-search placeholder="Buscar item..." aria-label="Buscar item"><select data-item-category aria-label="Categoria"><option value="all">Todos</option><option value="ferramenta">Ferramentas</option><option value="consumivel">Comida e bebida</option><option value="recurso">Recursos</option><option value="missao">Missões</option><option value="estrutura">Estruturas</option></select></div>
          <div class="inv-grid mare-inv-layout"><h4>Barra rápida · 1–8</h4><div class="mare-slot-section">${slotsHtml.slice(0,8).join('')}</div><h4>Mochila · reserva</h4><div class="mare-slot-section">${slotsHtml.slice(8).join('')}</div></div>
        </div>
        <div>
          <h3 style="margin-top:0;">Fabricação</h3>
          ${craftChestToggle}
          ${recipesHtml}
        </div>
      </div>
    `;


    // Seleção explícita: nenhum alimento é consumido ao apenas tocar em um slot.
    {
      const grid = body.querySelector<HTMLElement>('.inv-grid');
      if (grid) {
        const tiles = Array.from(grid.querySelectorAll<HTMLElement>('[data-slot]'));
        let selected = -1, dragged = -1;
        const tools = document.createElement('div');
        tools.className = 'mare-inventory-actions';
        const partnerName = ctx.partnerSlot ? (ITEMS[ctx.partnerSlot.itemId]?.name ?? ctx.partnerSlot.itemId) : 'Vazio';
        const coopButtons = ctx.peerBuildOnly
          ? `<button type="button" class="btn" data-inv-give>Enviar ao parceiro</button><button type="button" class="btn" data-inv-swap-eq title="Parceiro equipado: ${partnerName}">Trocar equipado (${partnerName})</button>`
          : '';
        tools.innerHTML = `<div class="mare-inventory-hint" aria-live="polite"></div><div class="mare-item-detail" aria-live="polite"></div><div class="mare-inventory-buttons"><button type="button" class="btn primary" data-inv-use>Usar</button><button type="button" class="btn" data-inv-equip>Equipar</button><button type="button" class="btn" data-inv-split>Dividir pilha</button><button type="button" class="btn" data-inv-sort>Organizar mochila</button>${coopButtons}<button type="button" class="btn" data-inv-cancel>Cancelar</button></div>`;
        grid.after(tools);
        const hint = tools.querySelector<HTMLElement>('.mare-inventory-hint')!;
        const use = tools.querySelector<HTMLButtonElement>('[data-inv-use]')!;
        const split = tools.querySelector<HTMLButtonElement>('[data-inv-split]')!;
        const equip=tools.querySelector<HTMLButtonElement>('[data-inv-equip]')!;
        const giveBtn = tools.querySelector<HTMLButtonElement>('[data-inv-give]');
        const swapEqBtn = tools.querySelector<HTMLButtonElement>('[data-inv-swap-eq]');
        const detail=tools.querySelector<HTMLElement>('.mare-item-detail')!;
        const search=body.querySelector<HTMLInputElement>('[data-item-search]')!;
        const category=body.querySelector<HTMLSelectElement>('[data-item-category]')!;
        const normalize=(v:string)=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
        const filter=()=>{for(const tile of tiles){
          const empty=tile.dataset.category==='empty';
          const match=empty||((category.value==='all'||tile.dataset.category===category.value)&&normalize(tile.title).includes(normalize(search.value)));
          tile.classList.toggle('mare-slot-muted',!match);
        }};
        search.addEventListener('input',filter);category.addEventListener('change',filter);
        tools.querySelector('[data-inv-sort]')!.addEventListener('click',()=>ctx.onOrganizeInventory());
        const cancel = tools.querySelector<HTMLButtonElement>('[data-inv-cancel]')!;
        const paint = () => {
          const slot = ctx.inventory.slots[selected];
          for (const tile of tiles) {
            const idx = Number(tile.dataset.slot);
            tile.classList.toggle('mare-slot-picked',idx===selected);
            tile.setAttribute('aria-pressed',String(idx===selected));
            tile.setAttribute('aria-label',(idx<8?'Barra rápida '+(idx+1):'Mochila '+(idx+1))+': '+tile.title);
          }
          hint.textContent = slot ? (ITEMS[slot.itemId]?.name ?? slot.itemId)+' selecionado. Toque no destino para trocar.' : 'Selecione um item e toque no destino, ou arraste com o mouse.';
          const def=slot?ITEMS[slot.itemId]:null;
          use.disabled=!def||(def.hungerRestore===undefined&&def.thirstRestore===undefined&&def.healthRestore===undefined);
          equip.disabled=!slot;
          if (giveBtn) giveBtn.disabled = !slot || !ctx.peerOnline;
          if (swapEqBtn) swapEqBtn.disabled = (!slot && !ctx.partnerSlot) || !ctx.peerOnline;
          split.disabled = !slot || slot.durability!==undefined || slot.count<2 || !ctx.inventory.slots.includes(null); cancel.disabled = selected<0;
          detail.textContent=slot&&def?def.description+' · Quantidade: '+slot.count+'/'+def.stackMax+(slot.durability!==undefined?' · Durabilidade: '+slot.durability+'/'+(def.maxDurability??slot.durability):''):'Selecione um item para consultar suas informações.';
        };
        const move = (from: number,to: number) => {
          if (from===to || !Number.isInteger(from) || !Number.isInteger(to) || from<0 || to<0 || from>=ctx.inventory.capacity || to>=ctx.inventory.capacity || !ctx.inventory.slots[from]) { selected=-1;paint();return; }
          selected=-1; dragged=-1;
          ctx.onSwapSlots(from,to);
        };
        const pick = (idx: number) => {
          if (selected===idx) {selected=-1;paint();return;}
          if (selected>=0 && ctx.inventory.slots[selected]) {move(selected,idx);return;}
          if (ctx.inventory.slots[idx]) selected=idx;
          paint();
        };
        for(const tile of tiles) {
          const idx=Number(tile.dataset.slot);
          tile.setAttribute('role','button');tile.tabIndex=0;tile.draggable=Boolean(ctx.inventory.slots[idx]);
          tile.addEventListener('click',ev=>{if(ev.shiftKey){ctx.onSplitSlot(idx);return;}pick(idx);});
          tile.addEventListener('keydown',ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();ev.stopPropagation();pick(idx);}});
          tile.addEventListener('dragstart',ev=>{if(!ctx.inventory.slots[idx]){ev.preventDefault();return;}dragged=idx;selected=idx;paint();ev.dataTransfer?.setData('text/plain',String(idx));if(ev.dataTransfer)ev.dataTransfer.effectAllowed='move';});
          tile.addEventListener('dragover',ev=>{if(dragged<0)return;ev.preventDefault();if(ev.dataTransfer)ev.dataTransfer.dropEffect='move';tile.classList.add('mare-slot-target');});
          tile.addEventListener('dragleave',()=>tile.classList.remove('mare-slot-target'));
          tile.addEventListener('drop',ev=>{ev.preventDefault();tile.classList.remove('mare-slot-target');if(dragged>=0)move(dragged,idx);});
          tile.addEventListener('dragend',()=>{dragged=-1;for(const cell of tiles)cell.classList.remove('mare-slot-target');});
        }
        use.addEventListener('click',()=>{if(selected<0||use.disabled)return;ctx.onUseInventorySlot(selected);});
        equip.addEventListener('click',()=>{if(selected<0)return;ctx.onMoveToHotbar(selected);});
        split.addEventListener('click',()=>{if(selected>=0)ctx.onSplitSlot(selected);});
        giveBtn?.addEventListener('click',()=>{if(selected>=0&&!giveBtn.disabled)ctx.onGivePartner?.(selected);});
        swapEqBtn?.addEventListener('click',()=>{const target=selected>=0?selected:ctx.inventory.selectedHotbar;if(!swapEqBtn.disabled)ctx.onSwapPartnerEquipment?.(target);});
        cancel.addEventListener('click',()=>{selected=-1;paint();});
        paint();
      }
    }
    body.querySelector<HTMLInputElement>('[data-use-chests]')?.addEventListener('change', (ev) => {
      ctx.onToggleUseChestsForCraft?.((ev.target as HTMLInputElement).checked);
    });
    body.querySelectorAll('[data-craft]').forEach((el) => {
      el.addEventListener('click', () => {
        const id = el.getAttribute('data-craft');
        const recipe = RECIPES.find((r) => r.id === id);
        if (recipe) ctx.onCraft(recipe);
      });
    });
  }

  private renderBuildTab(body: Element, ctx: PanelContext): void {
    const buildRecipes = RECIPES.filter((r) => Boolean(r.placesStructure));
    body.innerHTML = `
      <p style="margin-top:0;color:var(--muted);font-size:0.88em;">
        Selecione uma estrutura para posicioná-la na grade de 1 m da jangada (verde = válido, vermelho = inválido).
      </p>
      ${buildRecipes
        .map((r) => {
          const hasMat = ctx.inventory.hasItems(r.ingredients);
          const ingText = r.ingredients
            .map((i) => `${gameIcon(i.itemId)} ${ITEMS[i.itemId]?.name ?? i.itemId} (${ctx.inventory.getItemCount(i.itemId)}/${i.count})`)
            .join(' · ');
          return `
            <div class="recipe-row">
              <div>
                <div>${gameIcon(r.placesStructure ?? "empty",'item')} <strong>${r.name}</strong> <span style="font-size:0.8em;color:var(--muted);">(+${r.structureMass ?? 20} massa)</span></div>
                <div style="font-size:0.8em;color:var(--muted);">${r.description} — ${ingText}</div>
              </div>
              <button class="btn ${hasMat ? 'primary' : ''}" data-build="${r.id}" ${hasMat ? '' : 'disabled'}>Posicionar</button>
            </div>`;
        })
        .join('')}
    `;

    body.querySelectorAll('[data-build]').forEach((el) => {
      el.addEventListener('click', () => {
        const id = el.getAttribute('data-build');
        const recipe = RECIPES.find((r) => r.id === id);
        if (recipe?.placesStructure) {
          this.closeAll();
          ctx.onSelectBuild(recipe.placesStructure, recipe);
        }
      });
    });
  }

  private renderChestTab(body: Element, ctx: PanelContext): void {
    const chest = ctx.activeChest;
    if (!chest) {
      body.innerHTML = '<p style="color:var(--muted);">Nenhum baú selecionado. Aproxime-se de um baú e pressione E/Ação.</p>';
      return;
    }

    const renderSlots = (slots: Array<InventorySlot | null>, prefix: 'chest' | 'bag') =>
      slots
        .map((s, idx) => {
          const def = s ? ITEMS[s.itemId] : null;
          const dur =
            s?.durability !== undefined && def?.maxDurability
              ? Math.round((100 * s.durability) / def.maxDurability)
              : null;
          return `
            <div class="slot-btn mare-inv-tile" data-${prefix}-slot="${idx}" role="button" tabindex="0" title="${def ? `${def.name}: ${def.description}` : 'Vazio'}">
              <span class="slot-key">${idx + 1}</span>
              <span class="slot-art">${def ? gameIcon(def.id, 'item') : ''}</span>
              <span class="slot-count">${s ? (s.durability !== undefined ? `${s.durability}` : s.count) : ''}</span>
              <span class="mare-item-name">${def?.name ?? 'Vazio'}</span>
              ${dur !== null ? `<span class="mare-item-condition"><i style="width:${Math.max(0, Math.min(100, dur))}%"></i></span>` : ''}
            </div>`;
        })
        .join('');

    body.innerHTML = `
      <div class="grid-2">
        <div>
          <h3 style="margin-top:0;">Baú Compartilhado (${chest.slots.length} slots · rev ${chest.revision})</h3>
          <div style="font-size:0.8em;color:var(--muted);margin-bottom:8px;">Selecione um espaço para mover/combinar no baú ou retirar para sua mochila.</div>
          <div class="mare-slot-section" data-chest-grid>${renderSlots(chest.slots, 'chest')}</div>
          <div class="mare-inventory-buttons" style="margin-top:8px;">
            <button type="button" class="btn primary" data-ch-take-all disabled>Retirar tudo</button>
            <button type="button" class="btn" data-ch-take-one disabled>Retirar 1</button>
            <button type="button" class="btn" data-ch-split disabled>Dividir</button>
            <button type="button" class="btn" data-ch-sort>Organizar baú</button>
          </div>
        </div>
        <div>
          <h3 style="margin-top:0;">Sua Mochila (${ctx.inventory.capacity} slots)</h3>
          <div style="font-size:0.8em;color:var(--muted);margin-bottom:8px;">Selecione um item da mochila para depositar no baú.</div>
          <div class="mare-slot-section" data-bag-grid>${renderSlots(ctx.inventory.slots, 'bag')}</div>
          <div class="mare-inventory-buttons" style="margin-top:8px;">
            <button type="button" class="btn primary" data-bag-put-all disabled>Depositar tudo</button>
            <button type="button" class="btn" data-bag-put-one disabled>Depositar 1</button>
          </div>
        </div>
      </div>
    `;

    let chestSel = -1;
    let bagSel = -1;
    const chestTiles = Array.from(body.querySelectorAll<HTMLElement>('[data-chest-slot]'));
    const bagTiles = Array.from(body.querySelectorAll<HTMLElement>('[data-bag-slot]'));
    const takeAll = body.querySelector<HTMLButtonElement>('[data-ch-take-all]')!;
    const takeOne = body.querySelector<HTMLButtonElement>('[data-ch-take-one]')!;
    const splitBtn = body.querySelector<HTMLButtonElement>('[data-ch-split]')!;
    const sortBtn = body.querySelector<HTMLButtonElement>('[data-ch-sort]')!;
    const putAll = body.querySelector<HTMLButtonElement>('[data-bag-put-all]')!;
    const putOne = body.querySelector<HTMLButtonElement>('[data-bag-put-one]')!;

    const paint = () => {
      for (const t of chestTiles) t.classList.toggle('mare-slot-picked', Number(t.dataset.chestSlot) === chestSel);
      for (const t of bagTiles) t.classList.toggle('mare-slot-picked', Number(t.dataset.bagSlot) === bagSel);
      const cs = chestSel >= 0 ? chest.slots[chestSel] : null;
      const bs = bagSel >= 0 ? ctx.inventory.slots[bagSel] : null;
      takeAll.disabled = !cs;
      takeOne.disabled = !cs;
      splitBtn.disabled = !cs || cs.durability !== undefined || cs.count < 2 || !chest.slots.includes(null);
      putAll.disabled = !bs;
      putOne.disabled = !bs;
    };

    for (const t of chestTiles) {
      const idx = Number(t.dataset.chestSlot);
      t.addEventListener('click', () => {
        if (chestSel === idx) { chestSel = -1; paint(); return; }
        if (chestSel >= 0 && chest.slots[chestSel]) {
          const from = chestSel;
          chestSel = -1;
          ctx.onChestMove?.(chest.id, from, idx);
          return;
        }
        if (chest.slots[idx]) { chestSel = idx; bagSel = -1; }
        paint();
      });
    }
    for (const t of bagTiles) {
      const idx = Number(t.dataset.bagSlot);
      t.addEventListener('click', () => {
        bagSel = bagSel === idx ? -1 : ctx.inventory.slots[idx] ? idx : -1;
        if (bagSel >= 0) chestSel = -1;
        paint();
      });
    }

    takeAll.addEventListener('click', () => { if (chestSel >= 0) ctx.onChestWithdraw?.(chest.id, chestSel); });
    takeOne.addEventListener('click', () => { if (chestSel >= 0) ctx.onChestWithdraw?.(chest.id, chestSel, 1); });
    splitBtn.addEventListener('click', () => { if (chestSel >= 0) ctx.onChestSplit?.(chest.id, chestSel); });
    sortBtn.addEventListener('click', () => ctx.onChestSort?.(chest.id));
    putAll.addEventListener('click', () => { if (bagSel >= 0) ctx.onChestDeposit?.(chest.id, bagSel); });
    putOne.addEventListener('click', () => { if (bagSel >= 0) ctx.onChestDeposit?.(chest.id, bagSel, 1); });
    paint();
  }

  private renderJournalTab(body: Element, ctx: PanelContext): void {
    const list = ctx.quests.getAllQuests();
    body.innerHTML = `
      <div style="display:flex;gap:16px;flex-wrap:wrap;margin-bottom:12px;font-size:0.9em;">
        <span>${gameIcon('xp')} XP: <strong>${ctx.quests.xp}</strong></span>
        <span>${gameIcon('creditos')} Créditos: <strong>${ctx.quests.credits}</strong></span>
        <span>${gameIcon('farol')} Farol: <strong>${ctx.quests.reputation.farol}</strong></span>
        <span>${gameIcon('ancora')} Docas Livres: <strong>${ctx.quests.reputation.docas}</strong></span>
      </div>
      ${list
        .map(({ def, state }) => {
          const badge =
            state.status === 'COMPLETED'
              ? gameIcon('check') + ' Concluída'
              : state.status === 'ACTIVE'
                ? gameIcon('diario') + ' Ativa'
                : gameIcon('lock') + ' Bloqueada';
          const objs = def.objectives
            .map((o) => `${o.description} (${state.progress[o.id] ?? 0}/${o.count})`)
            .join(' · ');
          return `
            <div class="recipe-row" style="align-items:flex-start;">
              <div>
                <div><strong>${def.id} — ${def.title}</strong> <span style="font-size:0.8em;color:var(--muted);">[${def.type === 'main' ? 'Principal' : 'Secundária'}]</span></div>
                <div style="font-size:0.84em;margin:3px 0;">${def.summary}</div>
                <div style="font-size:0.8em;color:var(--muted);">${objs}</div>
              </div>
              <span style="white-space:nowrap;font-size:0.85em;">${badge}</span>
            </div>`;
        })
        .join('')}
    `;
  }

  private renderOptionsTab(body:Element,ctx:PanelContext):void{
    body.innerHTML=`<div id="pause-settings"></div><section class="settings-save"><h3>Saves & Backup</h3><p>Autosave a cada 90s e ao concluir missões.</p><div class="settings-footer"><button class="btn primary" id="opt-save-now">Salvar Agora</button><button class="btn" id="opt-export">Exportar Save (.json)</button><label class="btn">Importar Save (.json)<input type="file" id="opt-import" accept=".json,application/json" hidden></label></div></section>`;
    renderSettings(body.querySelector('#pause-settings')!,ctx.options,ctx.onOptionsChanged);
    body.querySelector('#opt-save-now')?.addEventListener('click',ctx.onManualSave);
    body.querySelector('#opt-export')?.addEventListener('click',ctx.onExportSave);
    body.querySelector('#opt-import')?.addEventListener('change',async(e)=>{const file=(e.target as HTMLInputElement).files?.[0];if(file)ctx.onImportSave(await file.text());});
  }
}
