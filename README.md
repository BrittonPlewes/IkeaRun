# Ikea Run (working title)

A top-down browser game about getting through a maze-like Swedish furniture store as fast as you can.
Grab everything on your shopping list, dodge the crowds, and get out under par time.

Everything is drawn in code from simple flat-shaded shapes, with no image or model files.
It's built with TypeScript and [three.js](https://threejs.org/).


## How to play

- Your shopping list appears at the start of each store. Walk into an item to pick it up.
- **Follow the arrows, or don't.** The store is one long winding route, but there are secret
  shortcuts hidden among the set dressing: some curtains, wardrobes and doors lead somewhere.
  Most of them don't.
- **Watch out for shoppers.** Families drift along the aisles, stop dead, double back and wander
  off. Bump into too many and someone complains. Then staff come to escort you out. Lose them
  through a secret passage (they don't know the shortcuts) and you can still finish. Getting
  caught is the only way to lose.
- **Bulky flat-packs need a cart.** Grab one from a cart bay, push it to the warehouse rack shown
  on your list, and drive it out. Carts are heavy and drifty and won't fit through secret
  passages. Ram a loose floor item hard enough and it smashes.
- **Check out at the exit.** Anything you picked up that wasn't on your list adds 2 seconds.
  Anything you broke adds 3 seconds. Beat the par time to win.

### Controls

| Key | Action |
| --- | --- |
| W / ↑ | Forward |
| A D / ← → | Sidestep (with a cart: steer) |
| S / ↓ | Back (with a cart: brake, then reverse) |
| Space | Grab or let go of a cart |
| M | Map |
| N | Sound on/off |
| R | Restart |
| 1 2 3 | Pick a store |

Controls follow the camera when you're on foot. With a cart they follow the cart.

### Stores

1. **Opening Day**: living room, bedroom and kitchen, to learn the ropes.
2. **The Showroom**: a bigger maze with more shortcuts and more people.
3. **The Warehouse**: flat-packs, carts and racks.

## Running it

You need [Node.js](https://nodejs.org/) 20.19+ or 22.12+ (required by Vite).

```sh
npm install
npm run dev        # start the dev server, then open the printed URL (usually http://localhost:5173)
```

Other scripts:

```sh
npm test           # run the test suite (Vitest)
npm run lint       # ESLint
npm run typecheck  # TypeScript, no output
npm run build      # type-check and build a static site into dist/
npm run preview    # serve the built site locally
```

`dist/` is a plain static site with relative paths, so it can go on any static host, at any sub-path.

### GitHub Pages

The workflow in `.github/workflows/deploy.yml` tests, builds and publishes the game on every push
to `main`. To turn it on once: in the repo go to **Settings → Pages → Build and deployment**, and
set **Source** to **GitHub Actions**. The game is then at `https://<user>.github.io/<repo>/`.

## How it's put together

```
src/
  sim/       game logic: fixed-timestep simulation, 2D circle-vs-grid physics,
             crowds, staff, carts, shopping and scoring. No three.js or DOM here.
  level/     level schema, loader and validation, product catalog, levels/*.json
  render/    three.js view: chase camera, procedural models, posters, carpets, textures
  ui/        HUD, shopping list, minimap
  input/     keyboard, camera-relative controls
  audio/     generated sound effects (Web Audio)
  game/      main loop
tests/       Vitest tests, mostly for the simulation and level validation
```

A few design rules the code follows:

- **The game logic runs without rendering.** Everything in `src/sim` runs headless at a fixed
  timestep, which is what the tests do. The renderer only reads its state.
- **Levels are data.** Each store is a JSON file: a tile grid with walls, shelving, one-way
  arrows, secret passages, decoys and the exit, plus zones and placed objects (displays, room
  furniture, carts, shopper groups). The loader checks that the level can be finished. For
  example, every list item must be reachable, and flat-packs must be reachable with a cart.
- **All art is procedural.** Models, posters, rugs and floor textures are built from primitives
  and canvas drawing at startup.

### Adding a store

Copy one of the files in `src/level/levels/`, edit the grid and objects, and register it in
`src/main.ts`. To open a store directly, add `?level=store-03` (or another store's id) to the URL.

Tile legend:

| Char | Tile |
| --- | --- |
| `#` | Wall |
| `.` | Floor |
| `=` | Shelving (displays and room furniture go on these) |
| `>` `<` `^` `v` | Floor with a one-way arrow |
| `s` | Secret passage (walkable, disguised as set dressing) |
| `d` | Decoy (looks like a secret passage, but solid) |
| `P` | Player start |
| `E` | Exit |

Object types (displays, props, carts, shopper groups) and zone options are documented in
`src/level/schema.ts`. If anything is wrong, the loader reports every problem it finds.

## Credits

Vibecoded by [Claude](https://www.anthropic.com/claude) (Anthropic's
AI model) working in [Claude Code](https://claude.com/claude-code).
