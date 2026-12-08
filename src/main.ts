import { startLoop } from './game/loop';
import { toWorldInput } from './input/camera-relative';
import { Keyboard } from './input/keyboard';
import { LevelError, parseLevel, type ParsedLevel } from './level/loader';
import store01 from './level/levels/store-01.json';
import store02 from './level/levels/store-02.json';
import { CATALOG } from './level/catalog';
import { renderItemThumbnails } from './render/thumbnails';
import { GameView } from './render/view';
import { createExploration, updateExploration } from './sim/explore';
import { SIM_DT, createWorld, stepWorld, type World } from './sim/world';
import { Minimap } from './ui/minimap';
import { Hud } from './ui/hud';

/** Number keys pick a store; the choice lives in the URL so a reload keeps it. */
const LEVELS: Record<string, unknown> = { 'store-01': store01, 'store-02': store02 };
const LEVEL_KEYS: Record<string, string> = { Digit1: 'store-01', Digit2: 'store-02' };
const requested = new URLSearchParams(location.search).get('level') ?? 'store-02';
const levelId = requested in LEVELS ? requested : 'store-02';

const app = document.getElementById('app')!;
const hudRoot = document.getElementById('hud')!;

const newWorld = (level: ParsedLevel): World =>
  createWorld({
    grid: level.grid,
    playerSpawn: level.playerSpawn,
    shelves: level.shelves,
    shoppingList: level.data.shoppingList,
    npcGroups: level.npcGroups,
    breakables: level.breakables,
    exitFlow: level.exitFlow,
  });

try {
  const level = parseLevel(LEVELS[levelId]);
  const keyboard = new Keyboard(window);
  const thumbnails = renderItemThumbnails(Object.keys(CATALOG));
  const view = new GameView(app, level, thumbnails);
  const hud = new Hud(hudRoot, level.data, thumbnails);
  // The map remembers what you've explored across restarts.
  const exploration = createExploration(level.grid);
  const minimap = new Minimap(hudRoot, level.grid, level.data);
  let world = newWorld(level);

  const restart = () => {
    world = newWorld(level);
    view.resetRun(world);
    hud.reset(world);
  };
  restart();

  startLoop(
    {
      step(dt) {
        if (keyboard.consumePress('KeyR')) restart();
        if (keyboard.consumePress('KeyM')) minimap.cycleSize();
        for (const [code, id] of Object.entries(LEVEL_KEYS)) {
          if (keyboard.consumePress(code) && id !== levelId) location.search = `?level=${id}`;
        }
        stepWorld(world, toWorldInput(keyboard.move(), view.cameraYaw), dt);
        updateExploration(level.grid, exploration, world.player.pos.x, world.player.pos.y);
        for (const e of world.events) {
          hud.onEvent(e, world);
          view.onEvent(e);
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
