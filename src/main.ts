import { Sfx } from './audio/sfx';
import { startLoop } from './game/loop';
import { toWorldInput } from './input/camera-relative';
import { Keyboard, MOVE_KEYS } from './input/keyboard';
import { LevelError, parseLevel, type ParsedLevel } from './level/loader';
import store01 from './level/levels/store-01.json';
import store02 from './level/levels/store-02.json';
import store03 from './level/levels/store-03.json';
import { CATALOG } from './level/catalog';
import { renderItemThumbnails } from './render/thumbnails';
import { GameView } from './render/view';
import type { SimEvent } from './sim/events';
import { createExploration, updateExploration } from './sim/explore';
import { heldCart } from './sim/cart';
import { SIM_DT, createWorld, startRun, stepWorld, type World } from './sim/world';
import { Minimap } from './ui/minimap';
import { Hud, type RunRecord } from './ui/hud';
import { loadBest, recordRun } from './ui/records';

/** Number keys pick a store; the choice lives in the URL so a reload keeps it. */
const LEVELS: Record<string, unknown> = { 'store-01': store01, 'store-02': store02, 'store-03': store03 };
const LEVEL_KEYS: Record<string, string> = { Digit1: 'store-01', Digit2: 'store-02', Digit3: 'store-03' };
const requested = new URLSearchParams(location.search).get('level') ?? 'store-02';
const levelId = requested in LEVELS ? requested : 'store-02';

/** Freeze the sim for a moment on hard shoves, so they land. */
const HITSTOP = { minStrength: 3, base: 0.03, perStrength: 0.012, max: 0.09 } as const;
/** Tiles between footstep sounds (and cart wheel rattles). */
const STRIDE = 0.75;
const RATTLE = 0.45;

const app = document.getElementById('app')!;
const hudRoot = document.getElementById('hud')!;

const newWorld = (level: ParsedLevel): World =>
  createWorld({
    grid: level.grid,
    playerSpawn: level.playerSpawn,
    shelves: level.shelves,
    shoppingList: level.data.shoppingList,
    npcGroups: level.npcGroups,
    floorItems: level.floorItems,
    carts: level.carts,
    exitFlow: level.exitFlow,
  });

try {
  const level = parseLevel(LEVELS[levelId]);
  const keyboard = new Keyboard(window);
  const sfx = new Sfx();
  window.addEventListener('keydown', () => sfx.unlock());
  const thumbnails = renderItemThumbnails(Object.keys(CATALOG), 160);
  const view = new GameView(app, level, thumbnails);
  const hud = new Hud(hudRoot, level.data, thumbnails, sfx);
  // The map remembers what you've explored across restarts.
  const exploration = createExploration(level.grid);
  const minimap = new Minimap(hudRoot, level.grid, level.data);
  let world = newWorld(level);
  /** intro: list on screen, waiting for a key. countdown: 3-2-1. play: the run (and its results). */
  let mode: 'intro' | 'countdown' | 'play' = 'intro';
  let goNow = false;
  let hitstop = 0;
  let stride = 0;
  let footAlt = false;

  const restart = () => {
    world = newWorld(level);
    view.resetRun(world);
    hud.reset(world);
    hud.showIntro(world, loadBest(levelId));
    keyboard.clearPresses();
    mode = 'intro';
    goNow = false;
    hitstop = 0;
  };
  restart();

  const playSound = (e: SimEvent) => {
    switch (e.type) {
      case 'itemPicked':
        if (e.onList) sfx.pickup();
        else sfx.extra();
        break;
      case 'itemReturned':
        sfx.returned();
        break;
      case 'bump':
        sfx.bump(e.strength);
        break;
      case 'thud':
        sfx.thud();
        break;
      case 'swarm':
        sfx.swarm();
        break;
      case 'zoneEntered':
        if (world.phase === 'running') sfx.chime();
        break;
      case 'checkoutBlocked':
        sfx.extra();
        break;
      case 'strike':
        sfx.strike(Math.min(1, e.strikes / e.limit));
        break;
      case 'complaint':
        sfx.complaint();
        break;
      case 'staffSpotted':
        sfx.whistle();
        break;
      case 'staffLost':
        if (!world.staff.some((s) => s.state === 'chase')) sfx.phew();
        break;
      case 'caught':
        sfx.caught();
        break;
      case 'cartGrabbed':
      case 'cartReleased':
        sfx.clunk();
        break;
      case 'cartCrash':
        sfx.clang(e.strength);
        break;
      case 'broke':
        sfx.smash();
        break;
      case 'needsCart':
        sfx.extra();
        break;
    }
  };

  startLoop(
    {
      step(dt) {
        if (keyboard.consumePress('KeyR')) restart();
        if (keyboard.consumePress('KeyM')) minimap.cycleSize();
        if (keyboard.consumePress('KeyN')) sfx.toggleMute();
        for (const [code, id] of Object.entries(LEVEL_KEYS)) {
          if (keyboard.consumePress(code) && id !== levelId) location.search = `?level=${id}`;
        }
        if (mode === 'intro' && keyboard.consumeAny(['Space', 'Enter', ...MOVE_KEYS])) {
          mode = 'countdown';
          hud.startCountdown(() => (goNow = true));
        }
        if (hitstop > 0) {
          hitstop -= dt;
          return;
        }

        // Before "go", hold still (the world stays 'ready', so the crowd waits too).
        const move = mode === 'play' ? keyboard.move() : { forward: 0, right: 0 };
        const grab = mode === 'play' && keyboard.consumePress('Space');
        // Pushing a cart, the keys drive it in cart-space (up pushes, left/right turn) rather than screen-space.
        const drive = { forward: Math.sign(move.forward), turn: Math.sign(move.right) };
        stepWorld(world, { ...toWorldInput(move, view.cameraYaw), drive, grab }, dt);
        if (goNow) {
          goNow = false;
          mode = 'play';
          startRun(world);
        }
        updateExploration(level.grid, exploration, world.player.pos.x, world.player.pos.y);

        let record: RunRecord | undefined;
        for (const e of world.events) {
          if (e.type === 'runFinished') record = recordRun(levelId, e.total);
          if (e.type === 'bump' && e.strength >= HITSTOP.minStrength) {
            hitstop = Math.min(HITSTOP.max, HITSTOP.base + e.strength * HITSTOP.perStrength);
          }
          hud.onEvent(e, world, record);
          view.onEvent(e, world);
          playSound(e);
        }

        const p = world.player;
        const speed = Math.hypot(p.vel.x, p.vel.y);
        if (world.phase === 'running' && speed > 0.8) {
          const pushing = heldCart(world) !== undefined;
          stride += speed * dt;
          if (stride > (pushing ? RATTLE : STRIDE)) {
            stride = 0;
            footAlt = !footAlt;
            if (pushing) sfx.rattle(speed);
            else sfx.footstep(footAlt);
          }
        }
      },
      render(alpha) {
        view.render(world, alpha);
        hud.update(world);
        minimap.draw(world, exploration, view.cameraYaw);
      },
    },
    SIM_DT,
  );
} catch (err) {
  const msg = err instanceof LevelError ? err.message : String(err);
  hudRoot.innerHTML = '';
  const pre = document.createElement('div');
  pre.className = 'hud-error';
  pre.textContent = msg;
  hudRoot.append(pre);
  throw err;
}
