// Game app: wires the match state machine (src/game/) to the board, camera, setup HUD, placement
// controller, battle replay and screens. Render and DOM side: floats and the browser are fine here,
// but every value that feeds the match state is a whole number.
import * as THREE from 'three';
import { ECONOMY } from '../data/economy';
import { UNITS } from '../data/units';
import { generateTerrain } from '../sim/terrain';
import { UNIT_KINDS } from '../sim/types';
import type { HeightMap, Side, Stance, UnitKind } from '../sim/types';
import { createStage, setupRenderer } from '../render/stage';
import type { Stage } from '../render/stage';
import { SETUP_VIEW_SHIFT, SETUP_VIEW_SHIFT_X, createCameraController } from '../render/camera';
import { createUnitLayer } from '../render/units';
import type { UnitLayer } from '../render/units';
import { createPlacementController } from '../render/placement';
import type { BlockPick, PlacementController } from '../render/placement';
import { createReplayPlayer } from '../render/replay/player';
import type { ReplayPlayer } from '../render/replay/player';
import { createSetupHud, kindLabel } from '../ui/setup-hud';
import type { SetupCard, SetupHud } from '../ui/setup-hud';
import { buildUnitPanel } from './unit-panel';
import { createScreens } from '../ui/screens';
import { unitPortrait } from '../render/sprites';
import { createAudioEngine } from '../audio/engine';
import { replayCues } from '../audio/cues';
import { createAudioToggle } from '../ui/audio-toggle';
import type { MusicMood, SoundId } from '../audio/types';
import type { MatchEndInfo, MatchEndUnit, Screens } from '../ui/screens';
import { allocateUnitId, battleResult, deserializeMatch, newMatch, reduce, resumeMatch, serializeMatch } from '../game/match';
import type { MatchAction } from '../game/match';
import {
  buyUpgrade,
  cancelPurchase,
  canReady,
  deploymentCost,
  discardUnit,
  draftBudget,
  draftUnits,
  emptyDraft,
  findPlacement,
  moveUnit,
  pickName,
  placeUnit,
  placementAtTile,
  recruitAndPlace,
  recruitCost,
  removePlacement,
  repeatLastPlacements,
  setStance,
} from '../game/rules';
import { displayName, unitTitle } from '../game/progression';
import { upgradeById } from '../game/upgrades';
import type { SetupContext } from '../game/rules';
import type { MatchState, SetupDraft, SetupError, SetupResult } from '../game/types';
import { createNetScreens } from '../ui/net-screens';
import type { NetScreens } from '../ui/net-screens';
import { JOIN_HASH } from '../net/sdp-codec';
import { allocateNetUnitId } from '../net/session';
import type { SessionError } from '../net/session';
import { validateDraft } from '../net/validate';
import type { Role } from '../net/protocol';
import { clearNetSnapshot, createNetPlay, loadNetSnapshot, newMatchId } from './net-play';
import type { NetPlay } from './net-play';

const SAVE_KEY = 'tiny-tanks-tactics.match';
const PREFS_KEY = 'tiny-tanks-tactics.prefs';
const AUDIO_KEY = 'tiny-tanks-tactics.muted';
/** At most one footstep sound per this many seconds (moves happen every few ticks). */
const STEP_SOUND_GAP_S = 0.3;
/** After the replay reaches its end, wait this long before the results screen. */
const RESULTS_DELAY_S = 2.5;
const STANCES: readonly Stance[] = ['aggressive', 'balanced', 'defensive'];

const ERROR_TEXT: Record<SetupError, string> = {
  'wrong-phase': 'Not now',
  'unknown-unit': 'Unknown unit',
  'already-placed': 'That unit is already on the board',
  'not-placed': 'That unit is not on the board',
  'out-of-half': 'Place units on your own half',
  overlap: 'Too close to another unit',
  'over-cap': 'Over this round’s deployment cap',
  'over-supply': 'Not enough supply',
  'over-deploy-limit': `At most ${ECONOMY.deployLimit} units on the board`,
  'garage-full': `Garage full (${ECONOMY.garageSize}): discard a unit first`,
  'no-units': 'Place at least one unit',
  'no-offer': 'That unit has no upgrade offer',
  'not-offered': 'Not in this unit’s offer',
  'already-bought': 'One upgrade per offer: undo the other first',
  'upgrade-blocked': 'Can’t combine with an upgrade it has',
  'not-bought': 'Nothing to undo',
};

type Selection = { kind: 'card'; key: string } | { kind: 'unit'; unitId: number } | null;

interface Prefs {
  names: Record<Side, string>;
  setupSeconds: number;
  /** Nickname last used when joining a two-device game. */
  netName?: string;
}

const NET_ERROR_TEXT: Record<SessionError['code'], string> = {
  version: 'The two devices run different versions of the game. Reload the page on both and pair again.',
  rules: 'The two devices run different versions of the game. Reload the page on both and pair again.',
  malformed: 'A message from the other device could not be read.',
  unexpected: 'The other device sent something that does not fit the match.',
  'bad-reveal': 'The other device’s setup did not match what it locked in.',
  'illegal-draft': 'The other device sent a setup that breaks the rules.',
  'bad-sync': 'The match state from the host could not be used.',
};

function randomSeed(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0]! % 1000000;
}

function loadPrefs(): Prefs {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null') as Partial<Prefs> | null;
    if (p && p.names && typeof p.names.A === 'string' && typeof p.names.B === 'string') {
      return { names: { A: p.names.A, B: p.names.B }, setupSeconds: Number(p.setupSeconds) || 0, netName: typeof p.netName === 'string' ? p.netName : undefined };
    }
  } catch {
    /* ignore */
  }
  return { names: { A: '', B: '' }, setupSeconds: ECONOMY.setupTimerChoices[0] ?? 0 };
}

// Card stat bars: fractions of the roster maximum.
function mainWeaponDps(kind: UnitKind): number {
  const p = UNITS[kind].primary ?? UNITS[kind].secondary;
  return p ? (p.damage * p.salvo * 20) / p.interval : 0;
}
const MAX_HP = Math.max(...UNIT_KINDS.map((k) => UNITS[k].maxHp));
const MAX_DPS = Math.max(...UNIT_KINDS.map(mainWeaponDps));
const MAX_RANGE = Math.max(...UNIT_KINDS.map((k) => UNITS[k].range));
const MAX_SPEED = Math.max(...UNIT_KINDS.map((k) => UNITS[k].speed));
function cardStats(kind: UnitKind): SetupCard['stats'] {
  const u = UNITS[kind];
  return { hp: u.maxHp / MAX_HP, damage: mainWeaponDps(kind) / MAX_DPS, range: u.range / MAX_RANGE, speed: u.speed / MAX_SPEED };
}

export function startApp(root: HTMLElement): void {
  root.style.position = 'relative';
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  root.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#8fd3ff');
  setupRenderer(renderer, scene); // visual v2 (?style=v2): tone mapping, shadows, sky instead of the flat background
  const camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.1, 200);
  const controller = createCameraController(camera, renderer.domElement);

  const uiRoot = document.createElement('div');
  uiRoot.style.cssText = 'position:absolute;inset:0;pointer-events:none';
  root.appendChild(uiRoot);
  const screens: Screens = createScreens(uiRoot, { portrait: unitPortrait });
  const audio = createAudioEngine({ storageKey: AUDIO_KEY, gestureTarget: window });
  createAudioToggle(document.body, audio);
  let lastStepSound = 0;
  const sfx = (id: SoundId, volume?: number): void => audio.play(id, volume);
  // Every button press in the HUDs and screens clicks.
  document.addEventListener('click', (e) => {
    if (e.target instanceof Element && e.target.closest('#app button, .shud .card, .shud .ucard')) sfx('click', 0.6);
  });

  let match: MatchState | null = null;
  let map: HeightMap | null = null;
  let mapSeed = -1;
  let stage: Stage | null = null;
  let setupLayer: UnitLayer | null = null;
  let placement: PlacementController | null = null;
  let replay: ReplayPlayer | null = null;
  let replayBattle: unknown = null;
  let replayEndedFor = 0;

  // Setup-only UI state (not saved).
  let selection: Selection = null;
  let nextStance: Stance = 'balanced';
  let undoStack: SetupDraft[] = [];
  let message = '';
  let hover: BlockPick | null = null;
  let setupDeadline = 0; // performance.now() ms; 0 = no timer
  let shownKey = ''; // phase + side + round the screens/HUD were last set up for

  // Two-device mode (null in hot-seat). `match` is then this device's view of the shared state:
  // in a setup it is the round-start state with phase 'setup' and this player's draft.
  let net: NetPlay | null = null;
  const netScreens: NetScreens = createNetScreens(uiRoot);
  let netPairing = false; // the pairing wizard is open
  let netKey = ''; // matchId + stage + round the view was last derived for
  let netBase: MatchState | null = null; // the shared state the view was derived from
  let netLocked = false; // my setup is committed (HUD hidden, waiting card shown)
  let netRestoredDraft: SetupDraft | null = null; // setup in progress from a snapshot
  let netOverlay = ''; // which net card is showing, to avoid rebuilding it every change

  const setupHud: SetupHud = createSetupHud(uiRoot, {
    onSelectCard: selectCard,
    onDiscard(unitId) {
      const s = setupCtx();
      if (!s) return;
      applyDraftResult(discardUnit(s.ctx.player, s.draft, unitId));
    },
    onStance(stance) {
      const s = setupCtx();
      if (!s) return;
      if (selection?.kind === 'unit') applyDraftResult(setStance(s.draft, selection.unitId, stance));
      else {
        nextStance = stance;
        refreshSetup();
      }
    },
    onCycleStance() {
      const s = setupCtx();
      if (!s) return;
      const cur = selection?.kind === 'unit' ? findPlacement(s.draft, selection.unitId)?.stance ?? nextStance : nextStance;
      const next = STANCES[(STANCES.indexOf(cur) + 1) % STANCES.length]!;
      if (selection?.kind === 'unit') applyDraftResult(setStance(s.draft, selection.unitId, next));
      else {
        nextStance = next;
        refreshSetup();
      }
    },
    onRemoveSelected() {
      const s = setupCtx();
      if (!s || selection?.kind !== 'unit') return;
      const id = selection.unitId;
      selection = null;
      applyDraftResult(removePlacement(s.draft, id));
    },
    onUndo() {
      const prev = undoStack.pop();
      if (!prev) return;
      selection = null;
      message = '';
      dispatch({ type: 'updateDraft', draft: prev });
    },
    onRepeatLast() {
      const s = setupCtx();
      if (!s) return;
      const d = repeatLastPlacements(s.ctx, s.draft);
      if (d.placements.length === s.draft.placements.length) {
        message = 'None of last round’s units fit this time';
        refreshSetup();
        return;
      }
      undoStack.push(s.draft);
      selection = null;
      message = '';
      dispatch({ type: 'updateDraft', draft: d });
    },
    onReady() {
      const s = setupCtx();
      if (!s) return;
      const err = canReady(s.draft);
      if (err) {
        message = ERROR_TEXT[err];
        refreshSetup();
        return;
      }
      dispatch({ type: 'ready' });
    },
    onCancel() {
      selection = null;
      message = '';
      refreshSetup();
    },
    onBuyUpgrade(unitId, upgradeId) {
      const s = setupCtx();
      if (!s) return;
      const unit = s.ctx.player.garage.find((u) => u.id === unitId);
      if (applyDraftResult(buyUpgrade(s.ctx, s.draft, unitId, upgradeId), true) && unit) {
        message = `Bought ${upgradeById(upgradeId)?.name ?? upgradeId} for ${unit.name} (paid when the battle starts)`;
        refreshSetup();
      }
    },
    onCancelPurchase(unitId) {
      applyDraftResult(cancelPurchase(setupCtx()?.draft ?? emptyDraft('A'), unitId));
    },
    onClosePanel() {
      selection = null;
      refreshSetup();
    },
  }, { portrait: unitPortrait });
  setupHud.setVisible(false);

  // ---- state ---------------------------------------------------------------------------------

  function save(): void {
    if (net) {
      // Two-device matches never touch the hot-seat save.
      net.save(match && match.phase === 'setup' ? (match.drafts[net.side] ?? null) : null);
      return;
    }
    try {
      if (match) localStorage.setItem(SAVE_KEY, serializeMatch(match));
    } catch {
      /* storage full or disabled: the match still runs */
    }
  }

  function dispatch(action: MatchAction): boolean {
    if (!match) return false;
    if (net) {
      // Shared steps go through the session; the rest (draft edits, replay phases) stay local.
      if (action.type === 'beginSetup') return false;
      if (action.type === 'ready' || action.type === 'nextRound') {
        const draft = match.drafts[net.side] ?? emptyDraft(net.side);
        const why = action.type === 'ready' ? net.commit(draft) : net.next();
        if (why !== null) {
          console.warn('two-device action refused', action.type, why);
          if (action.type === 'ready') {
            message = `Can’t lock in: ${why}`;
            refreshSetup();
          }
          return false;
        }
        return true;
      }
    }
    const r = reduce(match, action);
    if (!r.ok) {
      console.warn('match action refused', action.type, r.error);
      return false;
    }
    match = r.state;
    save();
    render();
    return true;
  }

  function setupCtx(): { ctx: SetupContext; draft: SetupDraft; side: Side } | null {
    if (!match || match.phase !== 'setup' || !match.activeSide || !map) return null;
    const side = match.activeSide;
    const draft = match.drafts[side] ?? emptyDraft(side);
    return { ctx: { map, round: match.round, player: match.players[side] }, draft, side };
  }

  function applyDraftResult(r: SetupResult, keepMessage = false): boolean {
    const s = setupCtx();
    if (!s) return false;
    if (!r.ok) {
      message = ERROR_TEXT[r.error];
      sfx('error');
      refreshSetup();
      return false;
    }
    sfx('place', 0.8);
    undoStack.push(s.draft);
    if (!keepMessage) message = '';
    dispatch({ type: 'updateDraft', draft: r.draft });
    return true;
  }

  // ---- scene ---------------------------------------------------------------------------------

  function ensureBoard(seed: number): void {
    if (mapSeed === seed && map) return;
    disposeReplay();
    if (stage) {
      stage.dispose();
      stage = null;
    }
    if (setupLayer) {
      scene.remove(setupLayer.object);
      setupLayer.dispose();
    }
    if (placement) {
      scene.remove(placement.object);
      placement.dispose();
    }
    map = generateTerrain(seed);
    mapSeed = seed;
    stage = createStage(scene, map, seed);
    setupLayer = createUnitLayer(map);
    placement = createPlacementController(map, camera, renderer.domElement, {
      onClick: onBoardClick,
      onHover(pick) {
        hover = pick;
        updateCursor();
      },
      onCancel() {
        selection = null;
        message = '';
        refreshSetup();
      },
    });
    scene.add(setupLayer.object, placement.object);
  }

  function disposeReplay(): void {
    if (!replay) return;
    replay.dispose();
    replay = null;
    replayBattle = null;
    (window as unknown as { __replay?: ReplayPlayer }).__replay = undefined;
  }

  function ensureReplay(): void {
    if (!match || !match.battle || !map) return;
    if (replay && replayBattle === match.battle) return;
    disposeReplay();
    const wrecked = new Set(match.battle.units.filter((u) => u.effects.some((e) => e.id === 'wrecked')).map((u) => u.id));
    replay = createReplayPlayer(scene, map, battleResult(match).events, uiRoot, {
      wrecked,
      onAdvance(events, fromTick, toTick) {
        if (match?.phase !== 'battle') return;
        const now = performance.now() / 1000;
        let cues = replayCues(events, fromTick, toTick);
        if (cues.some((c) => c.id === 'step')) {
          if (now - lastStepSound < STEP_SOUND_GAP_S) cues = cues.filter((c) => c.id !== 'step');
          else lastStepSound = now;
        }
        audio.playCues(cues);
      },
    });
    replayBattle = match.battle;
    (window as unknown as { __replay?: ReplayPlayer }).__replay = replay;
  }

  function syncSetupLayer(): void {
    if (!setupLayer) return;
    setupLayer.clear();
    const s = setupCtx();
    if (!s) return;
    const units = draftUnits(s.ctx.player, s.draft);
    for (const p of s.draft.placements) {
      const u = units.find((r) => r.id === p.unitId);
      if (u) setupLayer.add({ id: u.id, kind: u.kind, side: s.side, x: p.x, y: p.y, facing: s.side === 'A' ? 0 : 2, wrecked: u.wrecked });
    }
  }

  // ---- setup interactions --------------------------------------------------------------------

  function selectCard(key: string): void {
    const s = setupCtx();
    if (!s) return;
    message = '';
    if (selection?.kind === 'card' && selection.key === key) {
      selection = null;
    } else if (key.startsWith('g:')) {
      const id = Number(key.slice(2));
      const unit = draftUnits(s.ctx.player, s.draft).find((u) => u.id === id);
      if (findPlacement(s.draft, id)) selection = { kind: 'unit', unitId: id };
      else {
        selection = { kind: 'card', key };
        if (unit) nextStance = unit.stance;
      }
    } else selection = { kind: 'card', key };
    refreshSetup();
  }

  /** Try the selected card at a block without committing (for the hover cursor), or commit it. */
  function tryCard(key: string, x: number, y: number, commit: boolean): SetupResult | null {
    const s = setupCtx();
    if (!s || !match) return null;
    if (key.startsWith('g:')) return placeUnit(s.ctx, s.draft, Number(key.slice(2)), x, y, nextStance);
    const kind = key.slice(2) as UnitKind;
    if (!commit) return recruitAndPlace(s.ctx, s.draft, kind, match.nextUnitId, '', x, y);
    const alloc = net ? allocateNetUnitId(match, net.side) : allocateUnitId(match);
    const used = draftUnits(s.ctx.player, s.draft).map((u) => u.name);
    const name = pickName(match.seed, alloc.id, used);
    const r = recruitAndPlace(s.ctx, s.draft, kind, alloc.id, name, x, y);
    if (!r.ok) return r;
    match = alloc.state;
    const placed = setStance(r.draft, alloc.id, nextStance);
    return placed.ok ? placed : r;
  }

  function onBoardClick(pick: BlockPick): void {
    const s = setupCtx();
    if (!s) return;
    const at = placementAtTile(s.draft, pick.tileX, pick.tileY);
    if (selection?.kind === 'card') {
      if (at) {
        selection = { kind: 'unit', unitId: at.unitId };
        message = '';
        refreshSetup();
        return;
      }
      const key = selection.key;
      const r = tryCard(key, pick.x, pick.y, true);
      if (r && applyDraftResult(r) && key.startsWith('g:')) {
        selection = null;
        refreshSetup();
      }
      return;
    }
    if (at) {
      selection = selection?.kind === 'unit' && selection.unitId === at.unitId ? null : { kind: 'unit', unitId: at.unitId };
      message = '';
      refreshSetup();
      return;
    }
    if (selection?.kind === 'unit') {
      applyDraftResult(moveUnit(s.ctx, s.draft, selection.unitId, pick.x, pick.y));
      return;
    }
    message = 'Pick a unit card first';
    refreshSetup();
  }

  function updateCursor(): void {
    if (!placement) return;
    const s = setupCtx();
    if (!s || !hover) {
      placement.setCursor(0, 0, 'hidden');
      return;
    }
    const at = placementAtTile(s.draft, hover.tileX, hover.tileY);
    if (selection?.kind === 'card' && !at) {
      const r = tryCard(selection.key, hover.x, hover.y, false);
      placement.setCursor(hover.x, hover.y, r?.ok ? 'valid' : 'invalid');
    } else if (selection?.kind === 'unit' && !at) {
      const r = moveUnit(s.ctx, s.draft, selection.unitId, hover.x, hover.y);
      placement.setCursor(hover.x, hover.y, r.ok ? 'valid' : 'invalid');
    } else placement.setCursor(0, 0, 'hidden');
  }

  function refreshSetup(): void {
    const s = setupCtx();
    if (!s || !match || !placement) return;
    const opp = s.side === 'A' ? 'B' : 'A';
    const budget = draftBudget(s.ctx, s.draft);
    const units = draftUnits(s.ctx.player, s.draft);
    const recruitIds = new Set(s.draft.recruits.map((r) => r.id));
    const garage: SetupCard[] = units.map((u) => {
      const deployed = !!findPlacement(s.draft, u.id);
      const cost = deploymentCost(u);
      return {
        key: `g:${u.id}`,
        kind: u.kind,
        name: u.name,
        title: unitTitle(u.kills),
        offer: s.draft.purchases.some((p) => p.unitId === u.id)
          ? 'bought'
          : s.ctx.player.garage.find((g) => g.id === u.id)?.offer
            ? 'available'
            : 'none',
        upgrades: u.upgrades.reduce((n, r) => n + r.stacks, 0),
        level: u.level,
        xp: u.xp,
        cost,
        wrecked: u.wrecked,
        deployed,
        affordable: deployed || cost <= budget.left,
        discardable: !deployed && !recruitIds.has(u.id),
        stats: cardStats(u.kind),
      };
    });
    const tray: SetupCard[] = UNIT_KINDS.map((kind) => {
      const cost = recruitCost(kind);
      return {
        key: `t:${kind}`,
        kind,
        name: kindLabel(kind),
        title: null,
        offer: 'none',
        upgrades: 0,
        level: 1,
        xp: 0,
        cost,
        wrecked: false,
        deployed: false,
        affordable: cost <= budget.left && budget.garageCount < budget.garageSize,
        discardable: false,
        stats: cardStats(kind),
      };
    });
    if (selection?.kind === 'unit' && !findPlacement(s.draft, selection.unitId)) selection = null;
    if (selection?.kind === 'card') {
      const k = selection.key;
      if (k.startsWith('g:') && !units.some((u) => `g:${u.id}` === k)) selection = null;
    }
    const selPlacement = selection?.kind === 'unit' ? findPlacement(s.draft, selection.unitId) : undefined;
    const selUnit = selPlacement ? units.find((u) => u.id === selPlacement.unitId) : undefined;
    const selectedPanelId =
      selection?.kind === 'unit' ? selection.unitId : selection?.kind === 'card' && selection.key.startsWith('g:') ? Number(selection.key.slice(2)) : null;
    const timeLeft = setupDeadline > 0 ? Math.max(0, Math.ceil((setupDeadline - performance.now()) / 1000)) : null;
    setupHud.setModel({
      round: match.round,
      side: s.side,
      playerName: s.ctx.player.name,
      opponentName: match.players[opp].name,
      supply: s.ctx.player.supply,
      opponentSupply: match.players[opp].supply,
      spent: budget.spent,
      cap: budget.cap,
      left: budget.left,
      deployed: budget.deployed,
      deployLimit: budget.deployLimit,
      garageCount: budget.garageCount,
      garageSize: budget.garageSize,
      garage,
      tray,
      selectedKey: selection?.kind === 'card' ? selection.key : selUnit ? `g:${selUnit.id}` : null,
      selectedUnit: selPlacement && selUnit ? { name: selUnit.name, stance: selPlacement.stance } : null,
      nextStance,
      canReady: canReady(s.draft) === null,
      canUndo: undoStack.length > 0,
      canRepeatLast: s.ctx.player.lastPlacements.length > 0 && s.draft.placements.length === 0,
      timeLeft,
      timeTotal: setupDeadline > 0 && match.settings.setupSeconds > 0 ? match.settings.setupSeconds : null,
      message,
      supplyLeft: budget.supplyLeft,
      unitPanel: selectedPanelId === null ? null : buildUnitPanel(s.ctx.player, s.draft, selectedPanelId),
    });
    placement.setSelection(selPlacement ? { x: selPlacement.x, y: selPlacement.y } : null);
    syncSetupLayer();
    updateCursor();
  }

  // ---- phases --------------------------------------------------------------------------------

  function showTitle(): void {
    match = null;
    camera.clearViewOffset();
    shownKey = 'title';
    setupHud.setVisible(false);
    placement?.setSide(null);
    setupLayer?.clear();
    disposeReplay();
    const prefs = loadPrefs();
    let saved: MatchState | null = null;
    try {
      saved = deserializeMatch(localStorage.getItem(SAVE_KEY) ?? '');
    } catch {
      saved = null;
    }
    const seed = randomSeed();
    ensureBoard(seed);
    controller.setMode({ kind: 'replay' });
    audio.setMusic('calm');
    screens.showTitle(
      {
        names: prefs.names,
        seed,
        setupSeconds: prefs.setupSeconds,
        timerChoices: ECONOMY.setupTimerChoices,
        canContinue: saved !== null && saved.phase !== 'matchEnd',
        twoDevice: { resume: loadNetSnapshot() !== null },
      },
      {
        onHost(opts) {
          try {
            localStorage.setItem(PREFS_KEY, JSON.stringify({ ...prefs, names: opts.names, setupSeconds: opts.setupSeconds }));
          } catch {
            /* ignore */
          }
          startNet('host', opts.names.A, { seed: opts.seed, setupSeconds: opts.setupSeconds }, null);
        },
        onJoin() {
          startNet('guest', prefs.netName ?? '', null, null);
        },
        onStart(opts) {
          try {
            localStorage.setItem(PREFS_KEY, JSON.stringify({ ...prefs, names: opts.names, setupSeconds: opts.setupSeconds }));
          } catch {
            /* ignore */
          }
          startMatch(newMatch({ seed: opts.seed, names: opts.names, settings: { setupSeconds: opts.setupSeconds } }));
        },
        onContinue() {
          if (saved) startMatch(resumeMatch(saved));
        },
        onRandomSeed() {
          const s = randomSeed();
          ensureBoard(s);
          return s;
        },
      },
    );
  }

  function startMatch(state: MatchState): void {
    match = state;
    shownKey = '';
    save();
    render();
  }

  function matchEndInfo(m: MatchState): MatchEndInfo {
    const all = (['A', 'B'] as const).flatMap((side) => m.players[side].garage.map((u) => ({ u, side })));
    const topUnits: MatchEndUnit[] = all
      .filter((e) => e.u.kills > 0)
      .sort((x, y) => y.u.kills - x.u.kills || y.u.xp - x.u.xp)
      .slice(0, 3)
      .map((e) => ({
        name: displayName(e.u),
        kindLabel: kindLabel(e.u.kind),
        kind: e.u.kind,
        side: e.side,
        kills: e.u.kills,
        level: e.u.level,
      }));
    const kills = { A: 0, B: 0 };
    for (const r of m.history) for (const l of r.units) kills[l.side] += l.kills;
    return {
      winner: m.matchWinner ?? 'draw',
      reason: m.matchEndReason ?? 'supply',
      names: { A: m.players.A.name, B: m.players.B.name },
      rounds: m.history.length,
      roundsWon: { A: m.players.A.roundsWon, B: m.players.B.roundsWon },
      supply: { A: m.players.A.supply, B: m.players.B.supply },
      kills,
      topUnits,
      history: m.history,
    };
  }

  function applyViewOffset(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    // Setup: shift the picture up (clear of the card tray) and left (clear of the side panel); the
    // camera's setup fit accounts for both (src/render/camera.ts).
    if (match?.phase === 'setup') camera.setViewOffset(w, h, Math.round(w * SETUP_VIEW_SHIFT_X), Math.round(h * SETUP_VIEW_SHIFT), w, h);
    else camera.clearViewOffset();
  }

  /** Apply the current phase to the screens, HUDs, camera and layers. Cheap to call often. */
  function render(): void {
    if (!match) return;
    const m = match;
    applyViewOffset();
    ensureBoard(m.seed);
    const key = `${m.phase}:${m.activeSide ?? ''}:${m.round}`;
    const entering = key !== shownKey;
    shownKey = key;
    const names = { A: m.players.A.name, B: m.players.B.name };
    if (entering) phaseSound(m);

    if (m.phase !== 'setup') {
      setupHud.setVisible(false);
      placement?.setSide(null);
      setupLayer?.clear();
    }
    if (m.phase === 'handover' || m.phase === 'setup' || m.phase === 'matchEnd') disposeReplay();

    switch (m.phase) {
      case 'handover': {
        if (!entering) return;
        const side = m.activeSide!;
        controller.setMode({ kind: 'setup', side });
        screens.showHandover(
          { side, name: m.players[side].name, round: m.round, order: side === m.firstSide ? 'first' : 'second' },
          () => dispatch({ type: 'beginSetup' }),
        );
        return;
      }
      case 'setup': {
        const side = m.activeSide!;
        if (entering) {
          screens.hide();
          controller.setMode({ kind: 'setup', side });
          selection = null;
          undoStack = [];
          message = '';
          nextStance = 'balanced';
          setupDeadline = m.settings.setupSeconds > 0 ? performance.now() + m.settings.setupSeconds * 1000 : 0;
          placement?.setSide(side);
          setupHud.setVisible(true);
          const offers = m.players[side].garage.filter((u) => u.offer !== null).length;
          if (offers > 0) message = `${offers} ${offers === 1 ? 'unit has a level-up offer' : 'units have level-up offers'}: look for ⬆ on their cards`;
        }
        refreshSetup();
        return;
      }
      case 'battleReady':
        if (!entering) return;
        controller.setMode({ kind: 'replay' });
        screens.showBattleReady(() => dispatch({ type: 'startBattle' }));
        return;
      case 'battle':
        if (!entering) return;
        screens.hide();
        ensureReplay();
        replay?.setHudVisible(true);
        controller.setMode({ kind: 'replay' });
        replayEndedFor = 0;
        if (replay && replay.clock.ended) replay.clock.restart();
        return;
      case 'results': {
        if (!entering) return;
        ensureReplay();
        if (replay) {
          replay.clock.skip();
          replay.setHudVisible(false);
        }
        const summary = m.lastRound!;
        const last = m.round >= ECONOMY.maxRounds || (['A', 'B'] as const).some((s) => isBrokeLike(m, s));
        screens.showResults(summary, names, last, {
          onWatchAgain: () => dispatch({ type: 'watchAgain' }),
          onNext: () => dispatch({ type: 'nextRound' }),
        });
        return;
      }
      case 'matchEnd':
        if (!entering) return;
        controller.setMode({ kind: 'replay' });
        screens.showMatchEnd(matchEndInfo(m), {
          onRematch() {
            if (net) {
              net.rematch(randomSeed());
              return;
            }
            startMatch(newMatch({ seed: randomSeed(), names, settings: m.settings }));
          },
          onTitle() {
            if (net) {
              endNet();
              return;
            }
            try {
              localStorage.removeItem(SAVE_KEY);
            } catch {
              /* ignore */
            }
            showTitle();
          },
        });
        return;
    }
  }

  // ---- two-device mode ------------------------------------------------------------------------

  /** Open the pairing wizard for a new session (or to re-pair the one in the snapshot / in `net`). */
  function startNet(role: Role, name: string, host: { seed: number; setupSeconds: number } | null, offerCode: string | null): void {
    const snap = net ? null : loadNetSnapshot();
    const restored = snap && snap.session.role === role ? snap : null;
    if (!net) {
      if (!restored) clearNetSnapshot();
      netRestoredDraft = restored?.draft ?? null;
      netKey = '';
      netBase = null;
      netLocked = false;
      net = createNetPlay({
        role,
        name: restored ? restored.session.name : name,
        firstMatch: host ? { matchId: newMatchId(), seed: host.seed >>> 0, settings: { setupSeconds: host.setupSeconds } } : null,
        restored: restored?.session ?? null,
        onChange: netSync,
      });
    } else {
      // Pairing again on a page that kept its session: keep the setup being edited, and make
      // netSync rebuild the local match from the session once the link is up again.
      netRestoredDraft = match?.phase === 'setup' ? (match.drafts[net.side] ?? null) : null;
      netKey = '';
      netBase = null;
      netLocked = false;
    }
    const session = net;
    match = null;
    shownKey = 'net';
    screens.hide();
    setupHud.setVisible(false);
    netPairing = true;
    netOverlay = 'pairing';
    netScreens.showPairing(
      {
        role: session.role,
        name: session.state().name,
        offerCode,
        resume: session.state().match !== null,
        joinUrlBase: `${location.origin}${location.pathname}${JOIN_HASH}`,
      },
      {
        createOffer: () => session.createOffer(),
        acceptAnswer: (code) => session.acceptAnswer(code),
        acceptOffer: (code) => session.acceptOffer(code),
        onName(n) {
          session.setName(n);
          if (session.role === 'guest') {
            try {
              localStorage.setItem(PREFS_KEY, JSON.stringify({ ...loadPrefs(), netName: n }));
            } catch {
              /* ignore */
            }
          }
        },
        onCancel() {
          netPairing = false;
          netOverlay = '';
          netScreens.hide();
          if (session.state().match) netSync(); // back to "connection lost"
          else endNet();
        },
      },
    );
  }

  /** Leave two-device mode and go back to the title. The snapshot is dropped. */
  function endNet(): void {
    const session = net;
    net = null;
    netPairing = false;
    netOverlay = '';
    netKey = '';
    netBase = null;
    netLocked = false;
    if (session) {
      session.leave();
      session.dispose();
    }
    clearNetSnapshot();
    netScreens.hide();
    netScreens.setChip(null);
    showTitle();
  }

  function netCard(key: string, show: () => void): void {
    if (netOverlay === key) return;
    netOverlay = key;
    show();
  }

  /** Apply the session state: derive this device's view of the match, then the cards and the chip. */
  function netSync(): void {
    const session = net;
    if (!session) return;
    const s = session.state();
    // The match holds both names cleaned (a blank nickname becomes the team name).
    const peerName = s.match ? s.match.base.players[session.side === 'A' ? 'B' : 'A'].name : s.peerName && s.peerName.trim() !== '' ? s.peerName : 'the other player';
    if (s.error || s.peerLeft) {
      // The match is over: close the link now (after a moment, so an error message we just sent
      // still goes out) and drop the snapshot; the notice stays until "Back to title".
      if (netOverlay !== 'error' && netOverlay !== 'left') {
        clearNetSnapshot();
        window.setTimeout(() => {
          if (net === session) session.dispose();
        }, 1000);
      }
    }
    if (s.error) {
      netScreens.setChip(null);
      netCard('error', () =>
        netScreens.showNotice('The match was stopped', s.error!.local ? NET_ERROR_TEXT[s.error!.code] : `The other device reported a problem: ${NET_ERROR_TEXT[s.error!.code]}`, [
          { label: 'Back to title', primary: true, onClick: endNet },
        ]),
      );
      return;
    }
    if (s.peerLeft) {
      netScreens.setChip(null);
      netCard('left', () => netScreens.showNotice('Match over', `${peerName} left the match.`, [{ label: 'Back to title', primary: true, onClick: endNet }]));
      return;
    }
    const m = s.match;
    if (s.link !== 'up' || !m) {
      if (netPairing) return;
      if (!m) return; // handshake of a first pairing
      netScreens.setChip({ text: 'Not connected', state: 'down' });
      if (s.link === 'down') {
        netCard('lost', () =>
          netScreens.showNotice('Connection lost', 'The match is saved on both devices. Pair them again to carry on from here.', [
            { label: 'Pair again', primary: true, onClick: () => startNet(session.role, s.name, null, null) },
            { label: 'Leave match', onClick: endNet },
          ]),
        );
      }
      return;
    }
    if (netPairing) {
      netPairing = false;
      netOverlay = '';
      netScreens.hide();
    }
    const me = session.side;
    const key = `${m.matchId}:${m.stage}:${m.base.round}`;
    if (key !== netKey || m.base !== netBase) {
      const sameStage = key === netKey;
      ensureBoard(m.base.seed);
      if (m.stage === 'setup') {
        // Keep the setup being edited (after a reconnect or a reload) if it is still legal.
        const kept = sameStage && match?.phase === 'setup' ? match.drafts[me] : netRestoredDraft;
        const draft = kept && map && kept.side === me && validateDraft(m.base, map, me, kept) === null ? kept : emptyDraft(me);
        let nextUnitId = m.base.nextUnitId;
        for (const r of draft.recruits) nextUnitId = Math.max(nextUnitId, r.id + 1);
        const drafts = { A: null, B: null, [me]: draft } as MatchState['drafts'];
        match = { ...m.base, phase: 'setup', activeSide: me, drafts, nextUnitId };
      } else if (m.stage === 'battle') {
        // The same round again with another state: the host's result replaced ours (desync) or a reconnect.
        const seen = sameStage && (match?.phase === 'battle' || match?.phase === 'results');
        match = seen ? { ...m.base, phase: 'results' } : m.base;
      } else {
        match = m.base;
      }
      netRestoredDraft = null;
      netKey = key;
      netBase = m.base;
      netLocked = false;
      shownKey = '';
      save();
    }
    const locked = m.stage === 'setup' && m.myDraft !== null;
    if (locked !== netLocked) {
      netLocked = locked;
      shownKey = ''; // re-enter the setup: hides or brings back the HUD
    }
    render();
    if (locked) {
      setupDeadline = 0;
      setupHud.setVisible(false);
      placement?.setSide(null);
      netCard(`wait-setup:${key}`, () => netScreens.showWaiting(`Waiting for ${peerName}`, 'Your setup is locked in. The battle starts when both players are ready.'));
    } else if (m.stage === 'battle' && m.myNext) {
      netCard(`wait-next:${key}`, () => netScreens.showWaiting(`Waiting for ${peerName}`, 'The next round starts when both players are done here.'));
    } else if (m.stage === 'ended' && m.myRematch) {
      netCard(`wait-rematch:${key}`, () => netScreens.showWaiting(`Waiting for ${peerName}`, 'A rematch starts when both players ask for one.'));
    } else if (netOverlay !== '') {
      netOverlay = '';
      netScreens.hide();
    }
    const weak = session.liveness() === 'weak';
    let chip = `Playing ${peerName}`;
    if (weak) chip = `No answer from ${peerName}...`;
    else if (m.desync) chip = `The devices disagreed about round ${m.desync.round}: the host’s result is used`;
    else if (m.stage === 'setup' && m.peerCommit !== null && !locked) chip = `${peerName} is ready`;
    else if (m.stage === 'battle' && m.peerNext && !m.myNext) chip = `${peerName} is waiting for the next round`;
    else if (m.stage === 'ended' && m.peerRematch && !m.myRematch) chip = `${peerName} wants a rematch`;
    netScreens.setChip({ text: chip, state: weak || m.desync ? 'weak' : 'ok' });
  }

  /** Music mood and one-shot sound when a phase starts. */
  function phaseSound(m: MatchState): void {
    const mood: MusicMood = m.phase === 'battle' ? 'battle' : 'calm';
    audio.setMusic(mood);
    if (m.phase === 'handover' || m.phase === 'battleReady') sfx(m.phase === 'handover' ? 'handover' : 'ready');
    if (m.phase === 'results' && m.lastRound) {
      sfx(m.lastRound.winner === 'draw' ? 'draw' : 'win');
      if (m.lastRound.units.some((u) => u.levelAfter > u.levelBefore)) window.setTimeout(() => sfx('levelUp'), 900);
    }
    if (m.phase === 'matchEnd') sfx(m.matchWinner === 'draw' ? 'draw' : 'win');
  }

  /** Whether "Next round" will end the match (for the button label). */
  function isBrokeLike(m: MatchState, side: Side): boolean {
    const p = m.players[side];
    const costs = p.garage.map((u) => deploymentCost(u));
    const cheapest = Math.min(...costs, ...UNIT_KINDS.map((k) => recruitCost(k)));
    return p.supply < cheapest;
  }

  // ---- loop ----------------------------------------------------------------------------------

  window.addEventListener('resize', () => {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    applyViewOffset();
  });

  let last = performance.now();
  let lastTimerShown = -1;
  function frame(now: number): void {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    controller.update(dt);
    stage?.update(now / 1000, camera);
    setupLayer?.update(now / 1000, controller.getYaw());
    placement?.update(now / 1000);
    if (replay) {
      replay.update(dt, now / 1000, controller.getYaw());
      if (match?.phase === 'battle') {
        replayEndedFor = replay.clock.ended ? replayEndedFor + dt : 0;
        if (replayEndedFor >= RESULTS_DELAY_S) {
          replayEndedFor = 0;
          dispatch({ type: 'battleDone' });
        }
      }
    }
    if (match?.phase === 'setup' && setupDeadline > 0) {
      const left = Math.ceil((setupDeadline - now) / 1000);
      if (left !== lastTimerShown) {
        lastTimerShown = left;
        refreshSetup();
      }
      if (now >= setupDeadline) {
        setupDeadline = 0;
        dispatch({ type: 'ready', auto: true });
      }
    }
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }

  // Script hooks for tests (Playwright).
  (window as unknown as { __game?: unknown }).__game = {
    getState: () => match,
    net: () => net?.state() ?? null,
    dispatch,
    clickTile: (x: number, y: number) => onBoardClick({ x, y, tileX: x, tileY: y }),
    selectCard,
    scene,
    camera,
  };

  showTitle();
  // A join link (#j=<code>) opens the pairing wizard as the guest with the host's code filled in.
  if (location.hash.startsWith(JOIN_HASH)) {
    const code = location.hash.slice(JOIN_HASH.length);
    history.replaceState(null, '', location.pathname + location.search);
    startNet('guest', loadPrefs().netName ?? '', null, code);
  }
  requestAnimationFrame(frame);
}
