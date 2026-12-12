/**
 * Things that happened during a sim step. Rendering, UI and audio react to
 * these; they never write back into sim state.
 */
export type SimEvent =
  | { type: 'zoneEntered'; zoneId: string }
  | { type: 'runStarted' }
  /** from/index: the display (shelf index) or floor item it came from; x, y: where that is. */
  | { type: 'itemPicked'; itemId: string; onList: boolean; from: 'shelf' | 'floor'; index: number; x: number; y: number }
  /** An extra put back: on a display that stocked it (shelf), or on its spot on the floor (floor). */
  | { type: 'itemReturned'; itemId: string; shelf: number; x: number; y: number }
  /** Touched something you can't afford. left: kronor you have; onList: it's something you need. */
  | { type: 'overBudget'; itemId: string; price: number; left: number; onList: boolean }
  /** leftInCart: some of what's missing is in a cart you left behind. */
  | { type: 'checkoutBlocked'; missing: string[]; leftInCart: boolean }
  /** seconds: raw clock; penalty: seconds added for breakages; total: what counts against par. spent / budget: kronor. */
  | { type: 'runFinished'; seconds: number; penalty: number; total: number; spent: number; budget: number }
  /** The player hit a shopper hard. Position is the shopper's. */
  | { type: 'bump'; npc: number; strength: number; x: number; y: number }
  /** A bump that counts toward a complaint. npc: who was hit; strikes: so far; limit: complaint at this many. */
  | { type: 'strike'; npc: number; strikes: number; limit: number }
  /** Somebody complained: staff are on their way (staff: how many are now being sent in total). */
  | { type: 'complaint'; staff: number }
  /** A staff member walked onto the floor. */
  | { type: 'staffArrived'; index: number; x: number; y: number }
  /** A staff member saw the player (chase on) or lost them (searching). */
  | { type: 'staffSpotted'; index: number }
  | { type: 'staffLost'; index: number }
  /** Staff caught the player: the run is over. */
  | { type: 'caught'; seconds: number }
  /** The player pushed into a disguise that turned out to be just furniture. */
  | { type: 'thud'; col: number; row: number }
  /** The player bumped a child; their group is crowding around. */
  | { type: 'swarm'; group: number }
  | { type: 'cartGrabbed'; cart: number }
  | { type: 'cartReleased'; cart: number }
  /** The cart you're pushing hit a wall hard. */
  | { type: 'cartCrash'; strength: number; x: number; y: number }
  /** Touched something too big to carry without a cart. */
  | { type: 'needsCart'; itemId: string }
  /** A cart smashed a floor item. You'll pay for it at checkout. */
  | { type: 'broke'; itemId: string; x: number; y: number }
  /** Sale day: a shopper took something off a display (at x, y). */
  | { type: 'shopperGrabbed'; npc: number; itemId: string; shelf: number; x: number; y: number }
  /** Sale day: the clock ran out. madeIt: past the finish line; items: what you got (none if you didn't make it). */
  | { type: 'saleOver'; madeIt: boolean; items: string[]; spent: number; saved: number; budget: number }
  /** Ball pit: you pulled a kid up from under the balls. yours: it's the one you came for. */
  | { type: 'kidGrabbed'; kid: number; name: string; yours: boolean; x: number; y: number }
  /** Ball pit: reached in and came up with nothing but balls. */
  | { type: 'grabMissed'; x: number; y: number }
  /** Ball pit: you crossed a waiting parent. npc: who; name: their kid's; anger: times so far; limit: complaint at this many. */
  | { type: 'parentAngry'; npc: number; family: number; name: string; anger: number; limit: number }
  /** Ball pit: handed something at the kiosk. */
  | { type: 'treatTaken'; treat: 'meatballs' | 'bun' }
  /** Ball pit: a kid (you don't see who) ate it out of your hand. */
  | { type: 'treatStolen'; treat: 'meatballs' | 'bun'; x: number; y: number }
  /** Ball pit, parking lot: tried to leave without your kid. */
  | { type: 'noKid'; name: string }
  /** Parking lot: the key fob was pressed. distance: to your car, in tiles. */
  | { type: 'fob'; distance: number }
  /** Parking lot: something on the cart is about to slide off, fell off, or was put back. kid: it's your kid. */
  | { type: 'cargoTeeter'; name: string; kid: boolean }
  | { type: 'cargoFell'; name: string; kid: boolean; x: number; y: number }
  /** Parking lot: a car honked at you, or drove into your cart (everything comes off). */
  | { type: 'honk'; x: number; y: number }
  | { type: 'carHit'; strength: number; x: number; y: number }
  | { type: 'cargoReloaded'; name: string; kid: boolean };
