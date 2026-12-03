import { AGENTS, agentEntry, defaultSpec, type AgentKind, type AgentSpec } from '../agents';

type Attrs = Record<string, string | number | boolean | undefined | ((e: Event) => void)>;

/** Tiny element builder: h('button', { class: 'x', onclick: fn }, 'text') */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: (Node | string)[]) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (typeof v === 'function') el.addEventListener(k.replace(/^on/, ''), v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  el.append(...children);
  return el;
}

export const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** A box with "+" corners, like the ones on mnestic.space. */
export function box(title: string | null, ...children: (Node | string)[]) {
  const content = h('div', { class: 'ascii-box-content' });
  if (title) content.append(h('h2', {}, `// ${title}`));
  content.append(...children);
  return h('section', { class: 'ascii-box' },
    ...['tl', 'tr', 'bl', 'br'].map(c => h('span', { class: `corner ${c}`, 'aria-hidden': 'true' }, '+')),
    content);
}

/** Two selects: which agent, and its strength setting. */
export class AgentPicker {
  readonly el: HTMLElement;
  private kind: HTMLSelectElement;
  private level: HTMLSelectElement;
  private levelWrap: HTMLElement;

  constructor(label: string, initial: AgentSpec, private onChange: () => void = () => {}, allowed?: AgentKind[]) {
    const id = `p${Math.random().toString(36).slice(2, 8)}`;
    this.kind = h('select', { id, onchange: () => { this.fillLevels(defaultSpec(this.kind.value as AgentKind).level); this.onChange(); } });
    for (const a of AGENTS) if (!allowed || allowed.includes(a.kind)) this.kind.append(h('option', { value: a.kind }, a.name));
    this.level = h('select', { 'aria-label': `${label} strength`, onchange: () => this.onChange() });
    this.levelWrap = h('span', { class: 'level' }, this.level);
    this.el = h('div', { class: 'picker' }, h('label', { for: id }, label), this.kind, this.levelWrap);
    this.set(initial);
  }

  private fillLevels(value: number) {
    const setting = agentEntry(this.kind.value as AgentKind).setting;
    this.level.innerHTML = '';
    this.levelWrap.hidden = !setting;
    if (!setting) return;
    for (const o of setting.options) this.level.append(h('option', { value: o.value, selected: o.value === value }, o.label));
  }

  set(spec: AgentSpec) {
    this.kind.value = spec.kind;
    this.fillLevels(spec.level);
  }

  get spec(): AgentSpec {
    const kind = this.kind.value as AgentKind;
    return agentEntry(kind).setting ? { kind, level: Number(this.level.value) } : { kind, level: 0 };
  }

  set disabled(d: boolean) {
    this.kind.disabled = d;
    this.level.disabled = d;
  }
}
