import type { Sfx } from '../audio/sfx';
import { CATALOG, formatPrice, isBulky, priceOf, totalPrice } from '../level/catalog';
import type { LevelData } from '../level/schema';
import { canGrabKid, hasKid } from '../sim/ballpit';
import { LOT_TUNING, kidOf, looseCargo } from '../sim/parking';
import type { SimEvent } from '../sim/events';
import { PENALTY_TUNING } from '../sim/penalties';
import { deptIconUrl } from '../render/dept-icons';
import { starsFor } from '../sim/score';
import { STAFF_TUNING } from '../sim/staff';
import { extraItems, missingItems } from '../sim/shopping';
import { grabbableCart, heldCart, itemsWithYou } from '../sim/cart';
import { elapsedSeconds, moneyLeft, pendingPenalty, type World } from '../sim/world';
import { pastFinish, priceIn, savedOn, starsForSaving, timeLeft } from '../sim/sale';

/** Bumps before the banner warns that someone's about to complain. */
const PATIENCE_WARNING = 3;
/** Sale day: the banner calls out the time at these many seconds left. */
const SALE_WARNINGS = [60, 30, 10] as const;
/** Sale day: haul rows shown in the corner (newest first). */
const HAUL_ROWS = 8;

/** What the results card needs to know about personal bests. */
export interface RunRecord {
  previous: number | undefined;
  isNew: boolean;
}

/** DOM overlay. Reads world state each frame and reacts to sim events. */
export class Hud {
  private readonly zone: HTMLDivElement;
  private readonly clock: HTMLDivElement;
  private readonly list: HTMLDivElement;
  private readonly toast: HTMLDivElement;
  private readonly intro: HTMLDivElement;
  private readonly count: HTMLDivElement;
  private readonly results: HTMLDivElement;
  private readonly patience: HTMLDivElement;
  private readonly wallet: HTMLDivElement;
  private shownMoney = NaN;
  private readonly alert: HTMLDivElement;
  private readonly danger: HTMLDivElement;
  /** Parking lot: a blur of light at the edge of the screen. */
  private readonly beacon: HTMLDivElement;
  private readonly prompt: HTMLDivElement;
  private shownPrompt = '';
  /** Bulky item id → the rack label where it's stocked, for the list. */
  private readonly locations = new Map<string, string>();
  private shownBasketSize = -1;
  private shownStrikes = -1;
  /** Ball pit: what the panel last showed (who's cross, and whether you've got your kid). */
  private shownPit = '';
  /** Parking lot: what the panel last showed aboard and on the ground. */
  private shownCargo = '';
  /** They know how the car key works: no more hint. */
  private usedKey = false;
  private alertTimer = 0;
  private toastTimer = 0;
  /** Pending timers for the intro/countdown/receipt sequences; cleared on reset. */
  private timers: number[] = [];
  /** An item that just landed in the basket: its list row bounces when drawn. */
  private flash: string | undefined;
  /** Sale day: the last time warning shown (seconds left), and the whole seconds last ticked. */
  private warned = Infinity;
  private ticked = Infinity;

  /** icons: item id → image URL (rendered thumbnails). */
  /** Playing on a touch screen: hints mention taps and buttons instead of keys. */
  touch = false;
  /** The store this one's exit leads to, offered once the receipt has printed. */
  next: { id: string; name: string } | undefined;
  /** True once a checkout's results are fully shown and the next store can be entered. */
  nextReady = false;

  constructor(
    root: HTMLElement,
    private readonly level: LevelData,
    private readonly icons: ReadonlyMap<string, string> = new Map(),
    private readonly sfx?: Sfx,
  ) {
    root.innerHTML = '';
    const name = el('div', 'hud-level', level.name);
    this.clock = el('div', 'hud-clock', '');
    this.zone = el('div', 'hud-zone', '');
    this.list = el('div', 'hud-list', '');
    this.toast = el('div', 'hud-toast', '');
    this.intro = el('div', 'hud-intro', '');
    this.count = el('div', 'hud-count', '');
    this.results = el('div', 'hud-results', '');
    this.patience = el('div', 'hud-patience', '');
    this.wallet = el('div', 'hud-wallet', '');
    this.alert = el('div', 'hud-alert', '');
    this.danger = el('div', 'hud-danger', '');
    this.beacon = el('div', 'hud-beacon', '');
    this.prompt = el('div', 'hud-prompt', '');
    const help = el('div', 'hud-help', 'W / ↑ forward · A D / ← → sidestep · S / ↓ back · Space cart · M map · N sound · R restart · 1–6 store');
    if (level.parking) help.textContent = 'W / ↑ push · A D / ← → steer · S / ↓ brake, back up · Space car key · M map · N sound · R restart · 1–6 store';
    root.append(this.beacon, this.danger, name, this.clock, this.patience, this.wallet, this.zone, this.alert, this.list, this.toast, this.prompt, this.intro, this.count, this.results, help);
    for (const o of level.objects) {
      if (o.type !== 'shelf' || !o.label) continue;
      for (const id of o.stock) if (isBulky(id) && !this.locations.has(id)) this.locations.set(id, o.label);
    }
  }

  reset(world: World): void {
    this.timers.forEach((t) => clearTimeout(t));
    this.timers = [];
    this.nextReady = false;
    this.zone.style.visibility = 'hidden';
    this.results.style.display = 'none';
    this.count.innerHTML = '';
    this.toast.classList.remove('show');
    this.list.classList.add('hidden');
    this.alert.classList.remove('show');
    this.danger.classList.remove('on');
    this.shownBasketSize = -1;
    this.shownStrikes = -1;
    this.shownPit = '';
    this.shownCargo = '';
    this.usedKey = false;
    this.beacon.style.opacity = '0';
    this.shownMoney = NaN;
    this.shownPrompt = '';
    this.prompt.classList.remove('show');
    this.flash = undefined;
    this.ticked = Infinity;
    this.warned = world.sale?.timeLimit ?? Infinity; // no "60 seconds left!" the moment a one-minute sale starts
    this.patience.style.display = world.sale || world.lot ? 'none' : '';
    this.update(world);
  }

  /** The shopping list, big and centred, before the run. Dismissed by startCountdown(). */
  showIntro(world: World, best: number | undefined): void {
    this.intro.innerHTML = '';
    this.intro.className = 'hud-intro';
    if (world.sale) {
      this.showSaleIntro(world, best);
      return;
    }
    if (world.pit) {
      this.showPitIntro(world, best);
      return;
    }
    if (world.lot) {
      this.showLotIntro(world, best);
      return;
    }
    const card = el('div', 'hud-intro-card', '');
    card.append(el('div', 'store', this.level.name), el('div', 'title', 'Your shopping list'));
    const items = el('div', 'items', '');
    for (const id of world.shoppingList) {
      const tile = el('div', 'item', '');
      const icon = el('div', 'icon', '');
      const url = this.icons.get(id);
      if (url) icon.style.backgroundImage = `url(${url})`;
      tile.append(icon, el('div', 'name', id), el('div', 'sub', this.subtitle(id)), el('div', 'price', formatPrice(priceOf(id))));
      if (isBulky(id)) tile.classList.add('bulky');
      items.append(tile);
    }
    const rules = Number.isFinite(world.budget)
      ? [`Budget ${formatPrice(world.budget)}: your list costs ${formatPrice(totalPrice(world.shoppingList))}, so there's room for a few extras. Blow it all and you'll have to put something back before you can afford what you need.`]
      : [];
    if (world.shoppingList.some(isBulky)) {
      rules.push(`Flat-packs are too big to carry: grab a cart (${this.touch ? 'cart button' : 'Space'}). Carts don't fit through secret passages, and anything you smash costs +${PENALTY_TUNING.broken} s.`);
    }
    card.append(
      items,
      ...rules.map((r) => el('div', 'rules', r)),
      el('div', 'meta', `par ${formatTime(this.level.parTime ?? 0, false)}${best !== undefined ? ` · your best ${formatTime(best)}` : ''}`),
      el('div', 'hint', this.touch ? 'Tap anywhere to start' : 'Press Space or start moving'),
    );
    this.intro.append(card);
    this.intro.style.display = '';
  }

  /** The ball pit: who you're after, and what happens if you pull up someone else's. */
  private showPitIntro(world: World, best: number | undefined): void {
    const pit = world.pit!;
    const name = pit.kids[pit.mine].name;
    const card = el('div', 'hud-intro-card pit', '');
    card.append(
      el('div', 'store', this.level.name),
      el('div', 'title', `Time to go home, ${name}!`),
      el('div', 'rules', `Shopping's done. ${name} is somewhere in the ball pit with ${pit.families.length} other kids. They're under the balls, but heads pop up now and then: ${name} is the one with the heart. Wade in, grab one (${this.touch ? 'tap the stick; it glows red when one swims by' : 'Space'}), and carry ${name} out to the exit.`),
      el('div', 'rules', `Grab the same wrong kid ${pit.angerLimit === 2 ? 'twice' : `${pit.angerLimit} times`} and their parent calls the staff. Parents keep their eyes on their own kid; nobody is watching yours.`),
      el('div', 'rules', 'Or lure them with food from the kiosk: every kid nearby smells meatballs, a cinnamon bun only draws the closest. Grab them before they eat it!'),
      el('div', 'meta', `par ${formatTime(this.level.parTime ?? 0, false)}${best !== undefined ? ` · your best ${formatTime(best)}` : ''}`),
      el('div', 'hint', this.touch ? 'Tap anywhere to start' : 'Press Space or start moving'),
    );
    this.intro.append(card);
    this.intro.style.display = '';
  }

  /** The parking lot: where's the car, and mind the load. */
  private showLotIntro(world: World, best: number | undefined): void {
    const name = kidOf(world.lot!).name;
    const card = el('div', 'hud-intro-card lot', '');
    card.append(
      el('div', 'store', this.level.name),
      el('div', 'title', 'Now, where did we park?'),
      el('div', 'rules', `Press the car key (${this.touch ? 'the button over the stick' : 'Space'}) and your car blinks its lights. If it's out of sight, look for a glow at the edge of the screen: it's that way.`),
      el('div', 'rules', `The cart is heavy and ${name} is sitting on top. Turn too sharply, brake too hard or hit something, and things slide off. Watch out for cars: the drivers are hopeless, and if one hits the cart, everything comes off.`),
      el('div', 'rules', `Roll up gently to put something back on. You can leave things behind for +${LOT_TUNING.leftBehind} s each, but not ${name}!`),
      el('div', 'meta', `par ${formatTime(this.level.parTime ?? 0, false)}${best !== undefined ? ` · your best ${formatTime(best)}` : ''}`),
      el('div', 'hint', this.touch ? 'Tap anywhere to start' : 'Press Space or start moving'),
    );
    this.intro.append(card);
    this.intro.style.display = '';
  }

  /** Your car's lights, blinking off screen: a blur of light on that side. Undefined: dark. */
  setBeacon(b: { x: number; y: number; near: number } | undefined): void {
    if (b) {
      const w = window.innerWidth / 2;
      const h = window.innerHeight / 2;
      // From the middle of the screen out to its edge.
      const k = Math.min(w / Math.max(1e-6, Math.abs(b.x)), h / Math.max(1e-6, Math.abs(b.y)));
      this.beacon.style.transform = `translate(${w + b.x * k}px, ${h + b.y * k}px)`;
    }
    this.beacon.style.opacity = b ? String(0.8 + 0.2 * b.near) : '0';
  }

  /** Sale day: no list. The deal, the clock, the rules. */
  private showSaleIntro(world: World, best: number | undefined): void {
    const sale = world.sale!;
    const card = el('div', 'hud-intro-card sale', '');
    const offs = Object.values(sale.discounts);
    const lo = Math.min(...offs);
    const hi = Math.max(...offs);
    card.append(
      el('div', 'store', this.level.name),
      el('div', 'burst', `${lo}–${hi}% OFF`),
      el('div', 'title', 'Everything must go!'),
      el('div', 'rules', `No list today. Grab the best deals you can with your ${formatPrice(world.budget)}, then be past the finish line at the far end when the clock runs out. Miss it and you go home with nothing.`),
      el('div', 'rules', `You have ${formatTime(sale.timeLimit, false)}. Carts are first come, first served, and the flat-packs need one. Nobody's complaining about shoving today.`),
      el('div', 'meta', `★ save ${formatPrice(sale.stars[0])} · ★★ ${formatPrice(sale.stars[1])} · ★★★ ${formatPrice(sale.stars[2])}${best !== undefined ? ` · your best ${formatPrice(best)} saved` : ''}`),
      el('div', 'hint', this.touch ? 'Tap anywhere to line up' : 'Press Space or start moving to line up'),
    );
    this.intro.append(card);
    this.intro.style.display = '';
  }

  /** The list card flies to its corner, then 3, 2, 1, go. onGo fires on "go". */
  startCountdown(onGo: () => void): void {
    this.intro.classList.add('leaving');
    this.later(450, () => {
      this.intro.style.display = 'none';
      this.list.classList.remove('hidden');
      pop(this.list);
    });
    const beat = 450;
    [3, 2, 1, 0].forEach((n, i) => {
      this.later(beat * (i + 1), () => {
        this.count.innerHTML = '';
        this.count.append(el('div', n ? 'num' : 'num go', n ? String(n) : 'Kör!'));
        this.sfx?.count(n);
        if (n === 0) {
          onGo();
          this.later(600, () => (this.count.innerHTML = ''));
        }
      });
    });
  }

  update(world: World): void {
    if (world.sale) {
      this.updateSaleClock(world);
    } else {
      // Extras aren't charged until checkout, but show what they'll cost.
      const pending = world.phase === 'running' ? pendingPenalty(world) : 0;
      const penaltyTag = pending > 0 ? `<em>+${pending} s</em>` : '';
      this.clock.innerHTML = `${formatTime(elapsedSeconds(world))}${penaltyTag}<span>par ${formatTime(this.level.parTime ?? 0, false)}</span>`;
    }
    if (world.basket.length !== this.shownBasketSize) {
      this.shownBasketSize = world.basket.length;
      this.renderList(world);
    }
    if (world.pit) {
      const key = `${hasKid(world)}|${world.pit.treat}|${world.pit.families.map((f) => f.anger).join()}`;
      if (key !== this.shownPit) {
        this.shownPit = key;
        this.renderPit(world);
      }
    }
    if (world.lot) {
      const key = world.lot.cargo.map((c) => c.state).join();
      if (key !== this.shownCargo) {
        this.shownCargo = key;
        this.renderCargo(world);
      }
    }
    const money = moneyLeft(world);
    if (money !== this.shownMoney) {
      const spentMore = money < this.shownMoney;
      const first = Number.isNaN(this.shownMoney);
      this.shownMoney = money;
      this.renderWallet(world, money);
      if (!first && spentMore) pop(this.wallet);
    }
    if (world.complaints.strikes !== this.shownStrikes) {
      this.shownStrikes = world.complaints.strikes;
      this.renderPatience(world.complaints.strikes);
    }
    const chased = world.phase === 'running' && world.staff.some((s) => s.state === 'chase');
    this.danger.classList.toggle('on', chased);

    const prompt = world.phase === 'finished' ? '' : world.lot ? (this.usedKey ? '' : 'Space: press the car key') : canGrabKid(world) ? 'Space: grab a kid' : heldCart(world) ? 'Space: let go of the cart' : grabbableCart(world) >= 0 ? 'Space: grab the cart' : '';
    if (prompt !== this.shownPrompt) {
      this.shownPrompt = prompt;
      if (prompt) this.prompt.textContent = prompt;
      this.prompt.classList.toggle('show', prompt !== '');
    }
  }

  /** Sale day: time left, going red near the end, with warnings (and a tick for the last ten seconds). */
  private updateSaleClock(world: World): void {
    const left = timeLeft(world);
    const past = pastFinish(world);
    this.clock.innerHTML = `${formatTime(left)}<span>${past ? 'past the finish ✓' : 'left · get past the finish!'}</span>`;
    this.clock.classList.toggle('urgent', world.phase === 'running' && left <= 30);
    this.clock.classList.toggle('safe', past);
    if (world.phase !== 'running') return;
    for (const w of SALE_WARNINGS) {
      if (left <= w && this.warned > w) {
        this.warned = w;
        this.showAlert(past ? `${w} seconds left! You're past the finish line.` : `${w} seconds left! Get past the finish line!`, past ? 'calm' : w <= 10 ? 'bad' : 'warn');
        pop(this.clock);
      }
    }
    const whole = Math.ceil(left);
    if (whole <= 10 && whole < this.ticked) {
      this.ticked = whole;
      if (whole > 0) this.sfx?.count(whole <= 3 ? whole : 1);
    }
  }

  /** What it is; for flat-packs, where to find them too. */
  private subtitle(id: string): string {
    const kind = CATALOG[id]?.kind ?? '';
    const where = this.locations.get(id);
    return where ? `${kind} · rack ${where}` : kind;
  }

  /** Dollars left out of the budget; red once it's nearly gone. */
  private renderWallet(world: World, left: number): void {
    this.wallet.style.display = Number.isFinite(world.budget) ? '' : 'none';
    if (!Number.isFinite(world.budget)) return;
    this.wallet.innerHTML = '';
    // Tight: less than the cheapest thing you still need would leave you, or under 10% of the budget.
    const needed = totalPrice(missingItems(world.shoppingList, world.basket));
    this.wallet.classList.toggle('tight', left - needed < world.budget * 0.05);
    this.wallet.append(el('span', 'label', world.sale ? 'Left to spend' : 'Budget'), el('span', 'left', formatPrice(left)), el('span', 'of', `of ${formatPrice(world.budget)}`));
  }

  /** Pips that fill red with each strike; a complaint once they're full. */
  private renderPatience(strikes: number): void {
    const limit = STAFF_TUNING.strikesForComplaint;
    this.patience.innerHTML = '';
    this.patience.classList.toggle('full', strikes >= limit);
    this.patience.append(el('span', 'label', strikes >= limit ? 'Complaint made' : 'Patience'));
    const pips = el('span', 'pips', '');
    for (let i = 0; i < limit; i++) pips.append(el('span', `pip${i < strikes ? ' used' : ''}${i === strikes - 1 ? ' fresh' : ''}`, ''));
    this.patience.append(pips);
    if (strikes > limit) this.patience.append(el('span', 'more', `+${strikes - limit}`));
  }

  /** Big banner across the top: complaints, warnings and staff sightings. */
  private showAlert(text: string, tone: 'bad' | 'calm' | 'warn'): void {
    this.alert.textContent = text;
    this.alert.className = `hud-alert show ${tone}`;
    clearTimeout(this.alertTimer);
    this.alertTimer = window.setTimeout(() => this.alert.classList.remove('show'), 2600);
  }

  onEvent(e: SimEvent, world: World, record?: RunRecord): void {
    switch (e.type) {
      case 'zoneEntered':
        {
          const def = this.level.zoneDefs[e.zoneId];
          this.zone.textContent = def?.name ?? e.zoneId;
          if (def?.icon) {
            const img = document.createElement('img');
            img.className = 'icon';
            img.alt = '';
            img.src = deptIconUrl(def.icon, '#2b2d42');
            this.zone.prepend(img);
          }
        }
        this.zone.style.visibility = 'visible';
        pop(this.zone);
        if (world.sale && world.phase === 'running' && world.sale.finishZones.includes(e.zoneId)) {
          this.showAlert(`Past the finish line! Stay here, or dash back for more (${formatTime(timeLeft(world), false)} left).`, 'calm');
        }
        break;
      case 'itemPicked':
        this.flash = e.itemId;
        if (world.sale) {
          const off = world.sale.discounts[e.itemId] ?? 0;
          this.showToast(`${e.itemId}: ${off}% off! Saved ${formatPrice(savedOn(world, [e.itemId]))}`, 'good');
          break;
        }
        this.showToast(
          e.onList ? `Got ${e.itemId}!` : `Oops, ${e.itemId} isn't on your list (−${formatPrice(priceOf(e.itemId))})`,
          e.onList ? 'good' : 'bad',
        );
        break;
      case 'itemReturned':
        this.showToast(`Put ${e.itemId} back: ${formatPrice(priceIn(world, e.itemId))} refunded`, 'good');
        break;
      case 'overBudget':
        this.showToast(
          e.onList
            ? `Can't afford ${e.itemId} (${formatPrice(e.price)})! Put an extra back on its display.`
            : `Over budget: ${e.itemId} costs ${formatPrice(e.price)}, you have ${formatPrice(e.left)}`,
          'bad',
        );
        this.wallet.classList.add('shake');
        setTimeout(() => this.wallet.classList.remove('shake'), 400);
        break;
      case 'checkoutBlocked':
        this.showToast(e.leftInCart ? `Your cart's still back there! Missing: ${e.missing.join(', ')}` : `You still need: ${e.missing.join(', ')}`, 'bad');
        break;
      case 'needsCart':
        this.showToast(`${e.itemId} is too big to carry. Fetch a cart!`, 'bad');
        break;
      case 'broke':
        this.showToast(`Smash! You broke ${e.itemId} (+${PENALTY_TUNING.broken} s)`, 'bad');
        pop(this.clock);
        break;
      case 'runFinished':
        if (world.lot) this.later(1100, () => this.showHome(world, e.seconds, e.total, record)); // once it's all in the car
        else if (world.pit) this.showCollected(world, e.seconds, record);
        else this.showResults(world, e.seconds, e.total, e.spent, record);
        break;
      case 'saleOver':
        if (e.madeIt) this.showSaleResults(world, e.items, e.spent, e.saved, record);
        else this.showMissed(world);
        break;
      case 'strike':
        // What they say hovers over them (see the view); here, the patience meter reacts.
        pop(this.patience);
        if (e.strikes === Math.min(PATIENCE_WARNING, e.limit - 1)) {
          const left = e.limit - e.strikes;
          this.showAlert(`Careful! Bump ${left} more ${left === 1 ? 'person' : 'people'} and someone will complain.`, 'warn');
        }
        break;
      case 'complaint':
        this.showAlert(e.staff === 1 ? 'Someone complained! Staff are coming to show you out.' : 'Another complaint! More staff on the floor.', 'bad');
        break;
      case 'kidGrabbed':
        if (e.yours) this.showAlert(`It's ${e.name}! Now carry them to the exit.`, 'calm');
        break;
      case 'parentAngry':
        if (e.anger < e.limit) {
          const left = e.limit - e.anger;
          this.showToast(`That's ${e.name}, not yours! ${left === 1 ? 'Once more and they call the staff.' : `They'll stand for ${left - 1} more.`}`, 'bad');
        }
        pop(this.list);
        break;
      case 'treatTaken':
        this.showToast(e.treat === 'bun' ? 'A cinnamon bun! Only kids close by will smell it.' : 'Meatballs! Kids will smell these from far away.', 'good');
        break;
      case 'treatStolen':
        this.showToast(`Somebody ate your ${e.treat === 'bun' ? 'cinnamon bun' : 'meatballs'}! Get more at the kiosk.`, 'bad');
        break;
      case 'fob':
        this.usedKey = true;
        break;
      case 'carHit':
        this.showAlert('CRASH! Everything came off! Nobody hurt.', 'bad');
        break;
      case 'cargoFell':
        if (world.events.some((o) => o.type === 'carHit')) break; // one message for the lot
        if (e.kid) this.showAlert(`${e.name} fell off! Go back!`, 'bad');
        else this.showToast(`${e.name} slid off! Roll up gently to put it back.`, 'bad');
        break;
      case 'cargoReloaded':
        this.showToast(`${e.name} is back on top`, 'good');
        break;
      case 'noKid':
        this.showToast(`You can't go home without ${e.name}!`, 'bad');
        break;
      case 'staffSpotted':
        this.showAlert('Spotted! Run!', 'bad');
        break;
      case 'staffLost':
        if (!world.staff.some((s) => s.state === 'chase')) this.showAlert('You lost them… for now.', 'calm');
        break;
      case 'caught':
        this.showCaught(e.seconds, world);
        break;
    }
  }

  private renderList(world: World): void {
    if (world.pit || world.lot) return; // see renderPit, renderCargo
    if (world.sale) {
      this.renderHaul(world);
      return;
    }
    const missing = missingItems(world.shoppingList, world.basket);
    const stillNeeded = new Map<string, number>();
    for (const id of missing) stillNeeded.set(id, (stillNeeded.get(id) ?? 0) + 1);
    const flash = this.flash;
    this.flash = undefined;

    this.list.innerHTML = '';
    this.list.append(el('div', 'hud-list-title', 'Shopping list'));
    let flashed = false;
    for (const id of world.shoppingList) {
      const left = stillNeeded.get(id) ?? 0;
      const done = left === 0;
      if (!done) stillNeeded.set(id, left - 1);
      const bounce = done && id === flash && !flashed;
      if (bounce) flashed = true;
      this.list.append(this.itemRow(id, `${done ? 'done' : ''}${bounce ? ' flash' : ''}`, done ? '✓' : ''));
    }

    const extras = extraItems(world.shoppingList, world.basket);
    if (extras.length) {
      this.list.append(el('div', 'hud-list-title extra', 'Not on the list'));
      extras.forEach((id, i) => {
        const bounce = !flashed && id === flash && i === extras.lastIndexOf(id);
        this.list.append(this.itemRow(id, `extra${bounce ? ' flash' : ''}`, '+'));
      });
    }
  }

  /** Ball pit: who you're looking for, and which parents you've crossed (and how badly). */
  private renderPit(world: World): void {
    const pit = world.pit!;
    const mine = pit.kids[pit.mine].name;
    const found = hasKid(world);
    this.list.innerHTML = '';
    this.list.append(el('div', 'hud-list-title', found ? 'Got them!' : 'Find your kid'));
    const row = el('div', `hud-list-row ${found ? 'got' : ''}`, '');
    row.append(el('span', 'check', found ? '✓' : ''), el('div', 'name', found ? `${mine}: to the exit!` : mine));
    this.list.append(row);
    if (pit.treat) {
      const held = el('div', 'hud-list-row got', '');
      held.append(el('div', 'name', pit.treat === 'bun' ? 'Cinnamon bun' : 'Meatballs'), el('span', 'price', 'in hand'));
      this.list.append(held);
    }
    const cross = pit.families.filter((f) => f.anger > 0).sort((a, b) => b.anger - a.anger);
    if (!cross.length) return;
    this.list.append(el('div', 'hud-list-title extra', 'Cross parents'));
    for (const f of cross) {
      const r = el('div', 'hud-list-row cross', '');
      const pips = el('span', 'pips', '');
      for (let i = 0; i < pit.angerLimit; i++) pips.append(el('span', `pip${i < f.anger ? ' used' : ''}`, ''));
      r.append(el('div', 'name', `${pit.kids[f.kid].name}'s`), pips);
      this.list.append(r);
    }
  }

  /** Parking lot: who and what's on the cart, and what's lying on the ground. */
  private renderCargo(world: World): void {
    const lot = world.lot!;
    this.list.innerHTML = '';
    this.list.append(el('div', 'hud-list-title', looseCargo(lot).length ? 'Overboard!' : 'On the cart'));
    for (const c of [kidOf(lot), ...lot.cargo.slice(0, -1)]) {
      const off = c.state === 'loose';
      const row = el('div', `hud-list-row ${off ? 'dropped' : 'got'}`, '');
      row.append(el('span', 'check', off ? '!' : '✓'), el('div', 'name', c.name), el('span', 'price', off ? (c.itemId ? `+${LOT_TUNING.leftBehind} s` : 'go back!') : ''));
      this.list.append(row);
    }
  }

  /** Sale day: what you've grabbed (wherever it is), each with its discount, and the total saved. */
  private renderHaul(world: World): void {
    const flash = this.flash;
    this.flash = undefined;
    this.list.innerHTML = '';
    const saved = savedOn(world, world.basket);
    const title = el('div', 'hud-list-title', world.basket.length ? `Your haul · saved ${formatPrice(saved)}` : 'Your haul');
    this.list.append(title);
    if (!world.basket.length) this.list.append(el('div', 'hud-list-empty', 'Nothing yet. Grab some deals!'));
    // Newest first; only so many fit.
    const shown = [...world.basket].reverse().slice(0, HAUL_ROWS);
    for (const id of shown) this.list.append(this.itemRow(id, `got${id === flash ? ' flash' : ''}`, `−${world.sale!.discounts[id] ?? 0}%`, world));
    if (world.basket.length > shown.length) this.list.append(el('div', 'hud-list-empty', `+ ${world.basket.length - shown.length} more`));
  }

  /** check · picture · name (what it is underneath) · price (sale day: was, now). */
  private itemRow(id: string, cls: string, mark: string, world?: World): HTMLDivElement {
    const row = el('div', `hud-list-row ${cls}`, '');
    const icon = el('div', 'icon', '');
    const url = this.icons.get(id);
    if (url) icon.style.backgroundImage = `url(${url})`;
    const text = el('div', 'text', '');
    const sub = el('div', 'sub', this.subtitle(id));
    text.append(el('div', 'name', id), sub);
    const price = el('span', 'price', formatPrice(world ? priceIn(world, id) : priceOf(id)));
    if (world?.sale) price.prepend(el('s', 'was', formatPrice(priceOf(id))));
    row.append(el('span', world?.sale ? 'check off' : 'check', mark), icon, text, price);
    return row;
  }

  private showToast(text: string, tone: 'good' | 'bad'): void {
    this.toast.textContent = text;
    this.toast.className = `hud-toast show ${tone}`;
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toast.classList.remove('show'), 1800);
  }

  /**
   * Checkout: the receipt prints line by line (beep, beep), the total lands
   * (ka-ching), then the stars, then the personal best.
   */
  private showResults(world: World, seconds: number, total: number, spent: number, record?: RunRecord): void {
    const par = this.level.parTime ?? 0;
    const diff = total - par;
    const stars = starsFor(total, par);
    this.results.innerHTML = '';
    this.toast.classList.remove('show');
    const card = el('div', 'hud-results-card', '');
    card.append(el('div', 'title', 'Kassa'));
    const receipt = el('div', 'receipt', '');
    card.append(receipt);
    this.results.append(card);
    this.results.style.display = '';

    // What you bought, with prices (extras in red), then the money, then the time.
    const bought = itemsWithYou(world);
    const extras = extraItems(world.shoppingList, bought);
    const stillNeeded = [...world.shoppingList];
    const lines: [string, string, string][] = bought.map((id) => {
      const k = stillNeeded.indexOf(id);
      if (k >= 0) stillNeeded.splice(k, 1);
      return [id, formatPrice(priceOf(id)), k >= 0 ? '' : 'penalty'];
    });
    lines.push(['Spent', formatPrice(spent), 'subtotal']);
    lines.push([extras.length ? 'Change' : 'Change · no extras!', formatPrice(world.budget - spent), extras.length ? '' : 'clean']);
    lines.push(['Time in store', formatTime(seconds), 'subtotal']);
    for (const p of world.penalties) lines.push([`Broken: ${p.what}`, `+${formatTime(p.seconds)}`, 'penalty']);

    const STEP = 200;
    let t = 350;
    for (const [label, value, cls] of lines) {
      this.later(t, () => {
        const row = el('div', `receipt-row ${cls}`, '');
        row.append(el('span', '', label), el('span', '', value));
        receipt.append(row);
        this.sfx?.beep();
      });
      t += STEP;
    }
    this.later(t, () => {
      const row = el('div', 'receipt-row total', '');
      row.append(el('span', '', 'Total time'), el('span', '', formatTime(total)));
      receipt.append(row);
      card.querySelector('.title')!.textContent = diff <= 0 ? 'Under par!' : 'Klart!';
      card.append(
        el('div', 'time', formatTime(total)),
        el('div', 'par', `par ${formatTime(par, false)} · ${diff <= 0 ? '−' : '+'}${formatTime(Math.abs(diff))}`),
      );
      this.sfx?.chaching();
    });
    t += STEP * 1.6;

    const starRow = el('div', 'stars', '');
    this.later(t, () => card.append(starRow));
    for (let i = 0; i < 3; i++) {
      this.later(t + i * 260, () => {
        const lit = i < stars;
        starRow.append(el('span', lit ? 'star lit' : 'star', '★'));
        if (lit) this.sfx?.star(i);
      });
    }
    t += 3 * 260 + 200;

    this.later(t, () => {
      if (record?.isNew) {
        card.append(el('div', 'best new', record.previous === undefined ? 'First visit: new best!' : `New best! (was ${formatTime(record.previous)})`));
        this.sfx?.fanfare();
      } else if (record?.previous !== undefined) {
        card.append(el('div', 'best', `Your best: ${formatTime(record.previous)}`));
      }
      this.offerNext(card);
      card.append(el('div', 'again', this.touch ? 'Tap ↻ to go again' : 'Press R to go again'));
    });
  }

  /**
   * Sale day, made it: the receipt prints each deal (was → now), what you spent,
   * then the big number: what you saved. Then stars and your best.
   */
  private showSaleResults(world: World, items: string[], spent: number, saved: number, record?: RunRecord): void {
    const sale = world.sale!;
    const stars = starsForSaving(saved, sale.stars);
    this.results.innerHTML = '';
    this.toast.classList.remove('show');
    this.alert.classList.remove('show');
    const card = el('div', 'hud-results-card sale', '');
    card.append(el('div', 'title', 'Doors closed!'));
    const receipt = el('div', 'receipt', '');
    card.append(receipt);
    this.results.append(card);
    this.results.style.display = '';

    // Best deals first.
    const lines: [string, string, string][] = [...items]
      .sort((a, b) => savedOn(world, [b]) - savedOn(world, [a]))
      .map((id) => [`${id} −${sale.discounts[id] ?? 0}%`, formatPrice(priceIn(world, id)), '']);
    if (!items.length) lines.push(['Nothing at all', formatPrice(0), 'penalty']);
    lines.push([`${items.length} ${items.length === 1 ? 'item' : 'items'} · spent`, formatPrice(spent), 'subtotal']);
    lines.push(['At full price', formatPrice(spent + saved), '']);

    const STEP = 180;
    let t = 350;
    for (const [label, value, cls] of lines) {
      this.later(t, () => {
        const row = el('div', `receipt-row ${cls}`, '');
        row.append(el('span', '', label), el('span', '', value));
        receipt.append(row);
        this.sfx?.beep();
      });
      t += STEP;
    }
    this.later(t, () => {
      const row = el('div', 'receipt-row total', '');
      row.append(el('span', '', 'You saved'), el('span', '', formatPrice(saved)));
      receipt.append(row);
      card.querySelector('.title')!.textContent = stars === 3 ? 'Deal hunter!' : saved > 0 ? 'What a haul!' : 'Doors closed!';
      card.append(el('div', 'time', formatPrice(saved)), el('div', 'par', 'saved'));
      this.sfx?.chaching();
    });
    t += STEP * 1.6;

    const starRow = el('div', 'stars', '');
    this.later(t, () => card.append(starRow));
    for (let i = 0; i < 3; i++) {
      this.later(t + i * 260, () => {
        const lit = i < stars;
        starRow.append(el('span', lit ? 'star lit' : 'star', '★'));
        if (lit) this.sfx?.star(i);
      });
    }
    t += 3 * 260 + 200;

    this.later(t, () => {
      if (record?.isNew && saved > 0) {
        card.append(el('div', 'best new', record.previous === undefined ? 'First sale: new best!' : `New best! (was ${formatPrice(record.previous)})`));
        this.sfx?.fanfare();
      } else if (record?.previous !== undefined) {
        card.append(el('div', 'best', `Your best: ${formatPrice(record.previous)} saved`));
      }
      this.offerNext(card);
      card.append(el('div', 'again', this.touch ? 'Tap ↻ to go again' : 'Press R to go again'));
    });
  }

  /** Sale day, didn't make it past the finish line in time. */
  private showMissed(world: World): void {
    this.results.innerHTML = '';
    this.toast.classList.remove('show');
    this.alert.classList.remove('show');
    const card = el('div', 'hud-results-card caught', '');
    const lost = savedOn(world, world.basket);
    card.append(
      el('div', 'stamp', "Time's up"),
      el('div', 'title', 'The doors closed without you'),
      el('div', 'par', `You weren't past the finish line when the clock ran out.${lost > 0 ? ` ${formatPrice(lost)} of savings left behind.` : ''}`),
    );
    this.results.append(card);
    this.results.style.display = '';
    this.later(700, () => card.append(el('div', 'again', `${this.touch ? 'Tap ↻' : 'Press R'} to try again (watch the clock)`)));
  }

  /** Out of the ball pit with your kid: the time, the stars, and how many parents you upset. */
  private showCollected(world: World, seconds: number, record?: RunRecord): void {
    const pit = world.pit!;
    const name = pit.kids[pit.mine].name;
    const par = this.level.parTime ?? 0;
    const diff = seconds - par;
    const stars = starsFor(seconds, par);
    const crossed = pit.families.reduce((n, f) => n + f.anger, 0);
    this.results.innerHTML = '';
    this.toast.classList.remove('show');
    this.alert.classList.remove('show');
    const card = el('div', 'hud-results-card', '');
    card.append(
      el('div', 'title', `You found ${name}!`),
      el('div', 'time', formatTime(seconds)),
      el('div', 'par', `par ${formatTime(par, false)} · ${diff <= 0 ? '−' : '+'}${formatTime(Math.abs(diff))}`),
      el('div', 'par', crossed === 0 ? 'and nobody minded a bit' : `parents upset ${crossed} ${crossed === 1 ? 'time' : 'times'}`),
    );
    const starRow = el('div', 'stars', '');
    card.append(starRow);
    this.results.append(card);
    this.results.style.display = '';
    this.sfx?.chaching();
    for (let i = 0; i < 3; i++) {
      this.later(500 + i * 260, () => {
        starRow.append(el('span', i < stars ? 'star lit' : 'star', '★'));
        if (i < stars) this.sfx?.star(i);
      });
    }
    this.later(1500, () => {
      if (record?.isNew) {
        card.append(el('div', 'best new', record.previous === undefined ? 'First visit: new best!' : `New best! (was ${formatTime(record.previous)})`));
        this.sfx?.fanfare();
      } else if (record?.previous !== undefined) {
        card.append(el('div', 'best', `Your best: ${formatTime(record.previous)}`));
      }
      this.offerNext(card);
      card.append(el('div', 'again', this.touch ? 'Tap ↻ to go again' : 'Press R to go again'));
    });
  }

  /** At the car, all aboard: the last results card of the trip. */
  private showHome(world: World, seconds: number, total: number, record?: RunRecord): void {
    const par = this.level.parTime ?? 0;
    const diff = total - par;
    const stars = starsFor(total, par);
    this.results.innerHTML = '';
    this.toast.classList.remove('show');
    this.alert.classList.remove('show');
    const card = el('div', 'hud-results-card', '');
    card.append(el('div', 'title', "Found it! Let's go home."));
    if (world.penalties.length) {
      const receipt = el('div', 'receipt', '');
      const line = (label: string, value: string, cls: string) => {
        const row = el('div', `receipt-row ${cls}`, '');
        row.append(el('span', '', label), el('span', '', value));
        receipt.append(row);
      };
      line('Time in the lot', formatTime(seconds), '');
      for (const p of world.penalties) line(`Left behind: ${p.what}`, `+${formatTime(p.seconds)}`, 'penalty');
      card.append(receipt);
    }
    card.append(
      el('div', 'time', formatTime(total)),
      el('div', 'par', `par ${formatTime(par, false)} · ${diff <= 0 ? '−' : '+'}${formatTime(Math.abs(diff))}`),
    );
    if (!world.penalties.length) card.append(el('div', 'par', 'and nothing left behind'));
    const starRow = el('div', 'stars', '');
    card.append(starRow);
    this.results.append(card);
    this.results.style.display = '';
    this.sfx?.chaching();
    for (let i = 0; i < 3; i++) {
      this.later(500 + i * 260, () => {
        starRow.append(el('span', i < stars ? 'star lit' : 'star', '★'));
        if (i < stars) this.sfx?.star(i);
      });
    }
    this.later(1500, () => {
      if (record?.isNew) {
        card.append(el('div', 'best new', record.previous === undefined ? 'First trip: new best!' : `New best! (was ${formatTime(record.previous)})`));
        this.sfx?.fanfare();
      } else if (record?.previous !== undefined) {
        card.append(el('div', 'best', `Your best: ${formatTime(record.previous)}`));
      }
      this.offerNext(card);
      card.append(el('div', 'again', this.touch ? 'Tap ↻ to go again' : 'Press R to go again'));
    });
  }

  /** The way on to the next store, if there is one. */
  private offerNext(card: HTMLElement): void {
    if (!this.next) return;
    card.append(el('div', 'next', `${this.touch ? 'Tap' : 'Press Enter'} to head on to ${this.next.name} →`));
    this.nextReady = true;
  }

  private showCaught(seconds: number, world: World): void {
    this.results.innerHTML = '';
    this.toast.classList.remove('show');
    this.alert.classList.remove('show');
    this.danger.classList.remove('on');
    const card = el('div', 'hud-results-card caught', '');
    card.append(
      el('div', 'stamp', 'Escorted out'),
      el('div', 'title', 'Thank you for visiting!'),
      el('div', 'par', `Staff walked you to the exit after ${formatTime(seconds)}. ${world.pit ? `${world.pit.kids[world.pit.mine].name} gets to play a bit longer.` : 'Your shopping stays here.'}`),
    );
    this.results.append(card);
    this.results.style.display = '';
    this.later(700, () => card.append(el('div', 'again', `${this.touch ? 'Tap ↻' : 'Press R'} to try again (gently this time)`)));
  }

  private later(ms: number, fn: () => void): void {
    this.timers.push(window.setTimeout(fn, ms));
  }
}


export function formatTime(seconds: number, tenths = true): string {
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  const ss = tenths ? s.toFixed(1).padStart(4, '0') : Math.floor(s).toString().padStart(2, '0');
  return `${m}:${ss}`;
}

function pop(node: HTMLElement): void {
  node.classList.add('pop');
  setTimeout(() => node.classList.remove('pop'), 200);
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text: string): HTMLElementTagNameMap[K] {
  const d = document.createElement(tag);
  d.className = cls;
  d.textContent = text;
  return d;
}
