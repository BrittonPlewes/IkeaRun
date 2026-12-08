import { CATALOG } from '../level/catalog';
import type { LevelData } from '../level/schema';
import type { SimEvent } from '../sim/events';
import { extraItems, missingItems } from '../sim/shopping';
import { PENALTY_TUNING } from '../sim/breakables';
import { elapsedSeconds, penaltySeconds, type World } from '../sim/world';

/** DOM overlay. Reads world state each frame and reacts to sim events. */
export class Hud {
  private readonly zone: HTMLDivElement;
  private readonly clock: HTMLDivElement;
  private readonly list: HTMLDivElement;
  private readonly toast: HTMLDivElement;
  private readonly prompt: HTMLDivElement;
  private readonly results: HTMLDivElement;
  private shownBasketSize = -1;
  private toastTimer = 0;

  /** icons: item id → image URL (rendered thumbnails). */
  constructor(
    root: HTMLElement,
    private readonly level: LevelData,
    private readonly icons: ReadonlyMap<string, string> = new Map(),
  ) {
    root.innerHTML = '';
    const name = el('div', 'hud-level', level.name);
    this.clock = el('div', 'hud-clock', '');
    this.zone = el('div', 'hud-zone', '');
    this.list = el('div', 'hud-list', '');
    this.toast = el('div', 'hud-toast', '');
    this.prompt = el('div', 'hud-prompt', 'Move to start the clock');
    this.results = el('div', 'hud-results', '');
    const help = el('div', 'hud-help', 'W / ↑ forward · A D / ← → sidestep · S / ↓ back · M map · R restart · 1 / 2 store');
    root.append(name, this.clock, this.zone, this.list, this.toast, this.prompt, this.results, help);
  }

  reset(world: World): void {
    this.zone.style.visibility = 'hidden';
    this.prompt.style.display = '';
    this.results.style.display = 'none';
    this.toast.classList.remove('show');
    this.shownBasketSize = -1;
    this.update(world);
  }

  update(world: World): void {
    const penalty = penaltySeconds(world);
    const penaltyTag = penalty > 0 && world.phase !== 'finished' ? `<em>+${penalty} s</em>` : '';
    this.clock.innerHTML = `${formatTime(elapsedSeconds(world))}${penaltyTag}<span>par ${formatTime(this.level.parTime, false)}</span>`;
    if (world.basket.length !== this.shownBasketSize) {
      this.shownBasketSize = world.basket.length;
      this.renderList(world);
    }
  }

  onEvent(e: SimEvent, world: World): void {
    switch (e.type) {
      case 'zoneEntered':
        this.zone.textContent = this.level.zoneDefs[e.zoneId]?.name ?? e.zoneId;
        this.zone.style.visibility = 'visible';
        pop(this.zone);
        break;
      case 'runStarted':
        this.prompt.style.display = 'none';
        break;
      case 'itemPicked':
        this.showToast(
          e.onList ? `Got ${e.itemId}!` : `Oops, ${e.itemId} isn't on your list (+${PENALTY_TUNING.extra} s at checkout)`,
          e.onList ? 'good' : 'bad',
        );
        break;
      case 'itemReturned':
        this.showToast(`Put ${e.itemId} back. No charge!`, 'good');
        break;
      case 'checkoutBlocked':
        this.showToast(`You still need: ${e.missing.join(', ')}`, 'bad');
        break;
      case 'runFinished':
        this.showResults(world, e.seconds, e.total);
        break;
      case 'broke':
        this.showToast(`${BROKE_LINES[world.tick % BROKE_LINES.length]} +${e.penalty} s`, 'bad');
        pop(this.clock);
        break;
      case 'swarm':
        this.showToast(SWARM_LINES[world.tick % SWARM_LINES.length], 'bad');
        break;
    }
  }

  private renderList(world: World): void {
    const missing = missingItems(world.shoppingList, world.basket);
    const stillNeeded = new Map<string, number>();
    for (const id of missing) stillNeeded.set(id, (stillNeeded.get(id) ?? 0) + 1);

    this.list.innerHTML = '';
    this.list.append(el('div', 'hud-list-title', 'Shopping list'));
    for (const id of world.shoppingList) {
      const left = stillNeeded.get(id) ?? 0;
      const done = left === 0;
      if (!done) stillNeeded.set(id, left - 1);
      this.list.append(this.itemRow(id, done ? 'done' : '', done ? '✓' : ''));
    }

    const extras = extraItems(world.shoppingList, world.basket);
    if (extras.length) {
      this.list.append(el('div', 'hud-list-title extra', 'Not on the list'));
      for (const id of extras) {
        this.list.append(this.itemRow(id, 'extra', '+'));
      }
    }
  }

  /** check · picture · name, with what it is underneath. */
  private itemRow(id: string, cls: string, mark: string): HTMLDivElement {
    const row = el('div', `hud-list-row ${cls}`, '');
    const icon = el('div', 'icon', '');
    const url = this.icons.get(id);
    if (url) icon.style.backgroundImage = `url(${url})`;
    const text = el('div', 'text', '');
    const sub = el('div', 'sub', CATALOG[id]?.kind ?? '');
    text.append(el('div', 'name', id), sub);
    row.append(el('span', 'check', mark), icon, text);
    return row;
  }

  private showToast(text: string, tone: 'good' | 'bad'): void {
    this.toast.textContent = text;
    this.toast.className = `hud-toast show ${tone}`;
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toast.classList.remove('show'), 1800);
  }

  private showResults(world: World, seconds: number, total: number): void {
    const par = this.level.parTime;
    const diff = total - par;
    this.results.innerHTML = '';
    const card = el('div', 'hud-results-card', '');
    card.append(
      el('div', 'title', diff <= 0 ? 'Under par!' : 'Klart!'),
      el('div', 'time', formatTime(total)),
      el('div', 'par', `par ${formatTime(par, false)} · ${diff <= 0 ? '−' : '+'}${formatTime(Math.abs(diff))}`),
    );

    // The receipt: clock time, then every penalty line.
    const receipt = el('div', 'receipt', '');
    const line = (label: string, value: string, cls = '') => {
      const row = el('div', `receipt-row ${cls}`, '');
      row.append(el('span', '', label), el('span', '', value));
      receipt.append(row);
    };
    line('Time in store', formatTime(seconds));
    if (world.penalties.length === 0) line('No breakages, no extras', 'Disciplined!', 'clean');
    for (const p of world.penalties) {
      line(p.reason === 'broke' ? `Broke ${p.what}` : `Extra: ${p.what}`, `+${formatTime(p.seconds)}`, 'penalty');
    }
    line('Total', formatTime(total), 'total');
    card.append(receipt, el('div', 'again', 'Press R to go again'));

    this.results.append(card);
    this.results.style.display = '';
    this.toast.classList.remove('show');
  }
}

const BROKE_LINES = ['You broke it, you bought it!', "Crash! That's going on your bill.", 'Oops. Clean-up in aisle 5!', 'Smash!'];
const SWARM_LINES = ['Hey! Watch the kids!', 'Excuse YOU!', 'Are you okay, sweetie?', 'Some people!'];

function formatTime(seconds: number, tenths = true): string {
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
