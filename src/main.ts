import { Sfx } from './audio/sfx';
import { startLoop } from './game/loop';
import { toWorldInput } from './input/camera-relative';
import { Keyboard, MOVE_KEYS } from './input/keyboard';
import { TouchControls, isTouchDevice } from './input/touch';
import { LevelError, parseLevel, type ParsedLevel } from './level/loader';
import store01 from './level/levels/store-01.json';
import store02 from './level/levels/store-02.json';
import store03 from './level/levels/store-03.json';
import store04 from './level/levels/store-04.json';
import store05 from './level/levels/store-05.json';
import store06 from './level/levels/store-06.json';
import { CATALOG } from './level/catalog';
import { renderItemThumbnails } from './render/thumbnails';
import { GameView } from './render/view';
import type { SimEvent } from './sim/events';
import { createExploration, updateExploration } from './sim/explore';
import { canGrabKid, inBalls, kidInReach } from './sim/ballpit';
import { grabbableCart, heldCart } from './sim/cart';
import { SIM_DT, createWorld, startRun, stepWorld, type World } from './sim/world';
import { Minimap } from './ui/minimap';
import { Hud, type RunRecord } from './ui/hud';
import { TitleScreen } from './ui/title';
import { loadBest, loadBestSaved, recordRun, recordSaved } from './ui/records';

/** Number keys pick a store; the choice lives in the URL so a reload keeps it. */
const LEVELS: Record<string, unknown> = { 'store-01': store01, 'store-02': store02, 'store-03': store03, 'store-04': store04, 'store-05': store05, 'store-06': store06 };
const LEVEL_KEYS: Record<string, string> = { Digit1: 'store-01', Digit2: 'store-02', Digit3: 'store-03', Digit4: 'store-04', Digit5: 'store-05', Digit6: 'store-06' };
const requested = new URLSearchParams(location.search).get('level') ?? 'store-01';
const levelId = requested in LEVELS ? requested : 'store-01';
/** The store this one's exit leads to, if any. */
const nextId = (LEVELS[levelId] as { next?: string }).next;
const next = nextId && nextId in LEVELS ? { id: nextId, name: (LEVELS[nextId] as { name: string }).name } : undefined;
const TITLE_SEEN = 'ikearun.titleSeen';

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
    budget: level.budget,
    cartReserve: level.cartReserve,
    sale: level.sale,
    ballpit: level.ballpit,
    parking: level.parking,
    // Whose kid (or which car) is where changes every time, or you'd just remember.
    seed: level.ballpit || level.parking ? Math.floor(Math.random() * 2 ** 31) : undefined,
  });

try {
  const level = parseLevel(LEVELS[levelId]);
  const keyboard = new Keyboard(window);
  const sfx = new Sfx();
  window.addEventListener('keydown', () => sfx.unlock());
  window.addEventListener('pointerdown', () => sfx.unlock());
  // On phones and tablets: a floating joystick and on-screen buttons.
  const touch = isTouchDevice()
    ? new TouchControls(
        Object.keys(LEVELS).map((id, i) => ({ id, label: String(i + 1) })),
        levelId,
        (id) => (location.search = `?level=${id}`),
      )
    : undefined;
  touch?.setMuted(sfx.isMuted);
  const thumbnails = renderItemThumbnails(Object.keys(CATALOG), 160);
  const view = new GameView(app, level, thumbnails, next?.name);
  const hud = new Hud(hudRoot, level.data, thumbnails, sfx);
  hud.touch = touch !== undefined;
  hud.next = next;
  // The map remembers what you've explored across restarts.
  const exploration = createExploration(level.grid);
  // No overhead map on phones: the screen's too small and it clutters the view.
  const minimap = touch ? undefined : new Minimap(hudRoot, level.grid, level.data);
  let world = newWorld(level);
  /** title: touch-only controls demo, first load only. intro: list on screen, waiting for a key. countdown: 3-2-1. play: the run (and its results). */
  let mode: 'title' | 'intro' | 'countdown' | 'play' = 'intro';
  let title: TitleScreen | undefined;
  let goNow = false;
  let hitstop = 0;
  let stride = 0;
  let footAlt = false;

  const restart = () => {
    title?.dismiss();
    title = undefined;
    world = newWorld(level);
    view.resetRun(world);
    hud.reset(world);
    hud.showIntro(world, level.sale ? loadBestSaved(levelId) : loadBest(levelId));
    keyboard.clearPresses();
    touch?.clearPresses();
    mode = 'intro';
    goNow = false;
    hitstop = 0;
  };
  restart();
  // On a phone, show how the controls work before the first shopping list (once per visit).
  if (touch && !sessionStorage.getItem(TITLE_SEEN)) {
    sessionStorage.setItem(TITLE_SEEN, '1');
    title = new TitleScreen(hudRoot, level.data.name);
    mode = 'title';
  }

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
      case 'kidGrabbed':
        if (e.yours) sfx.fanfare();
        else sfx.swarm();
        break;
      case 'parentAngry':
        sfx.strike(Math.min(1, e.anger / e.limit));
        break;
      case 'grabMissed':
        sfx.balls(1);
        break;
      case 'treatTaken':
        sfx.pickup();
        break;
      case 'treatStolen':
        sfx.munch();
        break;
      case 'noKid':
        sfx.extra();
        break;
      case 'fob':
        sfx.fob(e.distance);
        break;
      case 'honk':
        sfx.honk(Math.hypot(e.x - world.player.pos.x, e.y - world.player.pos.y));
        break;
      case 'carHit':
        sfx.clang(6);
        sfx.honk(0);
        break;
      case 'cargoTeeter':
        sfx.creak();
        break;
      case 'cargoFell':
        sfx.tumble();
        if (e.kid) sfx.wail();
        break;
      case 'cargoReloaded':
        sfx.pickup();
        break;
      case 'saleOver':
        if (!e.madeIt) sfx.caught();
        break;
    }
  };

  startLoop(
    {
      step(dt) {
        if (keyboard.consumePress('KeyR') || touch?.consume('restart')) restart();
        if (keyboard.consumePress('KeyM')) minimap?.cycleSize();
        if (keyboard.consumePress('KeyN') || touch?.consume('sound')) {
          const muted = sfx.toggleMute();
          touch?.setMuted(muted);
        }
        for (const [code, id] of Object.entries(LEVEL_KEYS)) {
          if (keyboard.consumePress(code) && id !== levelId) location.search = `?level=${id}`;
        }
        const tapped = touch?.consume('start') ?? false;
        if (mode === 'title') {
          if (tapped || keyboard.consumeAny(['Space', 'Enter'])) {
            title?.dismiss();
            title = undefined;
            mode = 'intro';
            touch?.clearPresses();
          }
        } else if (mode === 'intro' && (keyboard.consumeAny(['Space', 'Enter', ...MOVE_KEYS]) || tapped)) {
          mode = 'countdown';
          hud.startCountdown(() => (goNow = true));
        } else if (next && hud.nextReady && (tapped || keyboard.consumeAny(['Space', 'Enter']))) {
          // Checked out: through the exit to the next store.
          location.search = `?level=${next.id}`;
        }
        if (hitstop > 0) {
          hitstop -= dt;
          return;
        }

        // Before "go", hold still (the world stays 'ready', so the crowd waits too).
        // The joystick wins while a thumb is on it; otherwise the keys.
        const keys = keyboard.move();
        const stick = touch?.move();
        const usingStick = stick !== undefined && (stick.forward !== 0 || stick.right !== 0);
        const move = mode !== 'play' ? { forward: 0, right: 0 } : usingStick ? stick : keys;
        const grab = mode === 'play' && (keyboard.consumePress('Space') || (touch?.consume('grab') ?? false));
        // Pushing a cart, keys drive it in cart-space (up pushes, left/right turn). The touch stick
        // steers it toward where you point instead, just like walking (no `drive`).
        const drive = usingStick ? undefined : { forward: Math.sign(move.forward), turn: Math.sign(move.right) };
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
          if (e.type === 'saleOver' && e.madeIt) record = recordSaved(levelId, e.saved);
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
            else if (world.pit && inBalls(world.grid, world.pit, p.pos.x, p.pos.y)) sfx.balls(0.5);
            else sfx.footstep(footAlt);
          }
        }
      },
      render(alpha) {
        touch?.setTapToGrab(mode === 'play' && canGrabKid(world), mode === 'play' && kidInReach(world));
        touch?.setFob(mode === 'play' && world.lot !== undefined && world.phase === 'running', (world.lot?.blink ?? 0) > 0);
        touch?.setCart(world.lot || world.phase === 'finished' || mode !== 'play' ? 'hidden' : heldCart(world) ? 'release' : grabbableCart(world) >= 0 ? 'grab' : 'hidden');
        view.render(world, alpha);
        hud.update(world);
        hud.setBeacon(view.beacon(world));
        minimap?.draw(world, exploration, view.cameraYaw);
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
