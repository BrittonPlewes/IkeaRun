/**
 * Touch-only title screen: the name, then three tiny looping demos of the controls
 * (drag to walk, brush items to grab them, tap the cart button). Pure DOM + CSS
 * animation; it ignores input itself, and main dismisses it on the first tap.
 */

const el = (tag: string, cls: string, text = ''): HTMLElement => {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
};

/** A little stage with the given actors, and a caption under it. */
function demo(kind: string, caption: string, actors: string[]): HTMLElement {
  const card = el('div', `title-demo demo-${kind}`);
  const stage = el('div', 'stage');
  for (const a of actors) stage.append(el('div', a));
  card.append(stage, el('div', 'caption', caption));
  return card;
}

export class TitleScreen {
  private readonly root: HTMLElement;

  constructor(parent: HTMLElement, storeName: string) {
    this.root = el('div', 'hud-title');
    const card = el('div', 'hud-title-card');
    const demos = el('div', 'demos');
    demos.append(
      demo('walk', 'Thumb on the stick, bottom right, to walk', ['player', 'ring', 'knob', 'finger']),
      demo('grab', 'Walk into things on your list', ['item', 'plus', 'player']),
      demo('cart', 'Flat-packs need a cart', ['flatpack', 'cartbtn', 'tap']),
    );
    card.append(
      el('div', 'logo', 'Ikea Run'),
      el('div', 'tagline', 'Get everything on the list. Get out fast.'),
      demos,
      el('div', 'store', storeName),
      el('div', 'hint', 'Tap to start'),
    );
    this.root.append(card);
    parent.append(this.root);
  }

  /** Slide away, then remove. */
  dismiss(): void {
    this.root.classList.add('leaving');
    setTimeout(() => this.root.remove(), 400);
  }
}
