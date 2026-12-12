# Ikea Run (working title)

Top-down web game: rush through a maze-like Swedish furniture store,
collect listed items, exit fast, avoid breaking/buying extras.

## Stack
- Vite + TypeScript + three.js (no other runtime deps unless asked)
- Chase camera, high and behind the player, aligned to the general direction of the
  one-way path (averaged over ~12 tiles each way): long rows set the direction, short jogs
  only tilt it, U-turns between rows are one smooth swing. Zones flagged `singleAisle` (the
  warehouse) keep one camera direction throughout. Controls are camera-relative.
- All art is procedural (primitives, flat colors). No external assets.

## Conventions
- Level layout is data (grid/JSON), not hardcoded geometry
- Game logic separated from rendering (logic must run without three.js)
- Fixed timestep for simulation


## Design pillars
- Minimalist, flat-shaded, limited palette but color, matching the tone and style of "good job".
- Store feels linear (one-way arrows), but has hidden shortcuts
- Zones by room type: living room, bedroom, kitchen, etc. Department signs and the zone pill show a pictogram (`ZoneDef.icon`).
- Item names are cute, Swedish-sounding, but otherwise invented and meaningless.


## Gameplay mechanics
- Large groups of oblivious slow moving people are the main obstacle.
- Bumping into too many people makes someone complain; store staff then hunt you down to escort you out.
  Evade them (they don't know the secret passages) and you can still finish.
- Showroom should be maze-like but linear, grouped by department (kitchen/bedroom/livingroom/etc), and have secret shortcuts if you know where to look.
## Decisions (v1 scope)
- Pickup: automatic on contact. (Future: bin-search mini-game for specific color/size variants.)
- Carts: optional, parked in cart bays; Space grabs / lets go. Heavy, drifty momentum.
  While pushing with keys, controls are cart-space: up pushes, back brakes then reverses, left/right turn.
  On touch the stick steers the cart toward where you point (like walking), softened for thumbs. Carts don't fit through secret passages (park it and come back).
- Bulky flat-packs (warehouse racks with location labels, some showroom pallets) need a cart.
- Some shoppers push carts (npcGroup `cart`): they take spares from cart bays they pass, but leave
  `cartReserve` (default 1) spares per department for the player. Wedged carts get abandoned;
  carts that leave through the checkout return to their bay. They never smash things on your bill.
- NPCs have their own inertia and shove back; impact speed scales how far they scatter.
- Physics: hand-rolled 2D (circles vs grid tiles), no physics library.
- Shortcuts: disguised among ordinary set dressing (closets, doors, curtains). Plenty of decoys
  that lead nowhere, so a real shortcut isn't obvious unless you know it.
- Sale day (store 4, Black Friday; level `sale` block): no list, countdown clock (1:00), everything
  50-90% off (one sale price per item), budget still applies. Everyone starts behind the starting line
  (`start` zone) and is frozen until go; carts are past it with no reserve. Be in a `finish` zone when
  time runs out or you get nothing; score = dollars saved. Shoppers are faster/heavier, grab stock off
  displays, then head for the finish. No staff. Returns need a short hold against the display.
- Your kid is always called Bjorn (`YOUR_KID`) and always looks the same (`buildYourKid`); the other kids' names are random.
- Ball pit (store 5; level `ballpit` block, sim/ballpit.ts): no list. Your kid plus one per waiting family
  (npcGroup `watch`) swim unseen under the balls (`balls` zones); only the surface shows them (heads pop up now and then while they swim; yours has a heart over it).
  A kid that stops moving is somewhere else in the pit once the balls have settled (0.9 s). Wading is
  0.3x speed (staff too), kids aren't slowed. Space grabs the nearest (touch: tap the joystick any time; it glows red only when a *moving* kid is in reach); yours is held over your head all the way to the exit.
  Grabbing the same parent's kid twice calls staff; bumps use the ordinary patience meter. Parents look at their own
  kid, which is a hint too. Who's where is random every run.
  Kiosk: touch the counter to take one treat. Kids who smell it (meatballs 9 tiles, bun 4.5) swim to you, any of
  them; after a moment in arm's reach they eat it (no name given) and dash off. A kid you held up is shy of food for 8 s.
- Parking lot (store 6, the last; level `parking` block, sim/parking.ts): no list. You start outside pushing a `heavy` cart
  (can't let go) with flat-packs wedged in (`load`), up to 4 things on top (`cargo`) and your kid in the middle. Each thing on top
  is held by friction: accelerations over its grip make it slide (visibly: it leans and wobbles), calm driving lets it settle back,
  over the edge it falls. Setting off never spills; full braking, full-speed turns and crashes do. Draw up slowly to reload.
  Your car is a random one at least `minDistance` away. Space / the button over the joystick is the key fob: lights blink;
  off screen, a vague glow on that side of the screen (`hud-beacon`). Finish by touching your car with the kid aboard; things left behind +10 s each.
  Traffic (sim/traffic.ts, `parking.traffic`): moving cars (headlights on) roam the lanes erratically. They hurt nobody (shoppers hop aside),
  but one driving into the cart knocks everything off; then it stops and minds you for a while. No staff, no complaints.
- Win condition: finish under par time. Only hard fail: getting caught by staff after a complaint.
- Money: every catalog item has a price. Each level has a budget (default: twice the list total,
  rounded up). Extras cost money, not time; you can't pick up what you can't afford, so you put an
  extra back on any display that sells it for a refund. Every floor item is also sold on a display
  somewhere (tests enforce this for shipped levels). You carry at most one of each item.
- Nothing breaks on foot. A cart hitting a floor item hard smashes it (+3 s at checkout); list items you still need never break.
- Input: keyboard, plus touch on phones/tablets (floating analog joystick, camera-relative on foot,
  steer-toward-the-stick with a cart; on-screen buttons for the keys). `?touch=1` forces touch mode.
