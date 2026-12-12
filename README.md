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
  passages. Ram a loose floor item hard enough and it smashes. Some shoppers take carts too, but
  they always leave a spare in each cart bay for you.
- **Mind the budget.** Every item has a price, and each store gives you enough money for your
  list twice over. Brush past something you don't need and you've bought it. Spend too much
  on extras and you can't afford the things on your list, so take an extra to any display that
  sells it (even ones you found on the floor) to put it back and get your money back. You only
  ever carry one of each thing.
- **Check out at the exit.** Anything you broke adds 3 seconds. Beat the par time to win.

### Controls

| Key | Action |
| --- | --- |
| W / ↑ | Forward |
| A D / ← → | Sidestep (with a cart: steer) |
| S / ↓ | Back (with a cart: brake, then reverse) |
| Space | Grab or let go of a cart (in the ball pit: grab a kid; in the parking lot: press the car key) |
| M | Map |
| N | Sound on/off |
| R | Restart |
| 1 2 3 4 5 6 | Pick a store |

Controls follow the camera when you're on foot. With a cart they follow the cart.

**On a phone or tablet**, the joystick waits in the bottom-right corner: put your thumb on it and
drag (a touch anywhere else works too, and the stick jumps there).
How far you drag sets your speed. With a cart it works the same way: point where you want to go
and the cart swings round and rolls that way (pull straight back to brake and back up). A **Grab cart** / **Let go** button
appears when a cart is in reach, and the buttons along the bottom restart, resize the map, toggle
sound and switch stores. In the ball pit the
joystick glows red when a kid swims within reach. Tap it to grab; you can try any time, for the
ones lying still. In the parking lot, the car key is the button right over the joystick. Add `?touch=1` to the URL to try the phone controls on a desktop.

### Stores

1. **Opening Day**: living room, bedroom and kitchen, with only a few shoppers about, to learn the ropes.
2. **The Showroom**: a bigger maze with more shortcuts and more people.
3. **The Warehouse**: flat-packs, carts and racks, and shoppers pushing carts of their own.
4. **Black Friday**: a sale. No list and a 1:00 countdown. Everything is 50–90% off; grab the
   best deals your budget allows, then be past the finish line when time runs out (or go home
   with nothing). The score is how much you saved. Everyone starts behind the starting line and
   the carts are first come, first served. Shoppers are faster, shove harder and clear the
   shelves, and nobody calls staff on you.
5. **The Ball Pit**: shopping's done; now collect your kid. They're somewhere under the balls with
   everyone else's, and all you can see is the surface moving, and a head popping up now and then (yours has a heart over it). If the balls go still, be quick: they'll come up somewhere else. Wade in (slowly), grab one with
   Space, and carry yours to the exit over your head. Grab someone else's and their parent gets cross; cross the
   same parent twice and they call the staff. Parents watch their own kid, so the one nobody
   is watching is yours. Or pick up food at the kiosk: meatballs draw kids from all over, a
   cinnamon bun only those close by. Grab them before they eat it, or you'll need another.
6. **The Parking Lot**: time to go home, if you can find the car. Press the car key and its lights
   blink; if it's off screen, a blur of light at the edge shows which way. Your cart is heavy, piled
   high, and your kid is sitting on top: turn sharply at speed, brake hard or hit something and
   things slide off, maybe the kid too. Roll up slowly to put them back on. Anything you leave
   behind costs 10 seconds. Other drivers are roaming the lanes, swerving, stopping and backing up
   at random. They can't hurt you, but if one hits your cart everything comes off. And you can't leave
   without your kid. It's a different car every time.

The game starts in Opening Day. Each store's exit is signposted with the store it leads to, and
after checkout you can head straight on to it (Enter, or tap), or go again (R / ↻).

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
| `E` | Exit (two side by side: double doors) |
| `N` | Entrance doors: solid wall with closed double doors drawn on it, by the start |

Object types (displays, props, carts, shopper groups) and zone options are documented in
`src/level/schema.ts`. A shopper group with `"cart": true` picks up a spare cart from a bay it
passes; `cartReserve` (default 1) is how many spares shoppers must leave in each department.
A level with a `sale` block is a sale day: zones flagged `start` (the pen behind the starting
line) and `finish` (past the finish line), no shopping list, a `budget`, and a `timeLimit`.
A level with a `ballpit` block is the play place: zones flagged `balls` are the pit, and every
shopper group with `"watch": true` is a waiting family with one kid in it. A level with a `parking` block is the parking
lot: `car` objects (one of them will be yours), free `bay`s, and what's on the cart. If anything is wrong, the loader reports every problem it finds.

## Credits

Vibecoded by [Claude](https://www.anthropic.com/claude) (Anthropic's
AI model) working in [Claude Code](https://claude.com/claude-code).
