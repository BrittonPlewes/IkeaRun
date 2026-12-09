# Ikea Run (working title)

Top-down web game: rush through a maze-like Swedish furniture store,
collect listed items, exit fast, avoid breaking/buying extras.

## Stack
- Vite + TypeScript + three.js (no other runtime deps unless asked)
- Chase camera, high and behind the player, aligned to the current aisle's one-way
  direction; swivels smoothly when the aisle turns. Controls are camera-relative.
- All art is procedural (primitives, flat colors). No external assets.

## Conventions
- Level layout is data (grid/JSON), not hardcoded geometry
- Game logic separated from rendering (logic must run without three.js)
- Fixed timestep for simulation


## Design pillars
- Minimalist, flat-shaded, limited palette but color, matching the tone and style of "good job".
- Store feels linear (one-way arrows), but has hidden shortcuts
- Zones by room type: living room, bedroom, kitchen, etc.
- Item names are cute, Swedish-sounding, but otherwise invented and meaningless.


## Gameplay mechanics
- Large groups of oblivious slow moving people are the main obstacle.
- Bumping into too many people makes someone complain; store staff then hunt you down to escort you out.
  Evade them (they don't know the secret passages) and you can still finish.
- Showroom should be maze-like but linear, grouped by department (kitchen/bedroom/livingroom/etc), and have secret shortcuts if you know where to look.
## Decisions (v1 scope)
- Pickup: automatic on contact. (Future: bin-search mini-game for specific color/size variants.)
- Player on foot only. (Future: cart for big items, with chaotic momentum physics.)
- NPCs have their own inertia and shove back; impact speed scales how far they scatter.
- Physics: hand-rolled 2D (circles vs grid tiles), no physics library.
- Shortcuts: disguised among ordinary set dressing (closets, doors, curtains). Plenty of decoys
  that lead nowhere, so a real shortcut isn't obvious unless you know it.
- Win condition: finish under par time. Only hard fail: getting caught by staff after a complaint.
- Nothing breaks on foot; damaging things is saved for the cart.
- Input: keyboard only.
