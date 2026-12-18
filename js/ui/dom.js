/**
 * Kleiner Helfer zum Bauen von Elementen. Texte werden immer als Text eingesetzt,
 * nie als HTML. Spielernamen können die Seite deshalb nicht manipulieren.
 * h('button', { class: 'btn', onclick: fn }, 'Los')
 */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'class') el.className = value;
    else if (key === 'style') for (const [k, v] of Object.entries(value)) el.style.setProperty(k, v);
    else if (key === 'value' || key === 'checked' || key === 'disabled') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

export const $ = (selector, root = document) => root.querySelector(selector);

export const points = (n) => Math.round(n).toLocaleString('de-DE');

export const LETTERS = 'ABCDEFGH';
