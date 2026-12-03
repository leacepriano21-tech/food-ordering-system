/**
 * Tiny DOM builder. Text is always inserted as text nodes (never parsed as HTML),
 * so names, notes and addresses typed by customers cannot inject markup or scripts.
 *
 *   el('button', { class: 'button', onclick: save }, 'Save')
 *
 * Props: `class`, `dataset`, `on<event>` handlers, boolean attributes (true / false), other attributes as strings.
 * Children: strings, numbers, nodes or arrays of them; null / false / undefined are skipped.
 */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);

  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') {
      node.className = value;
    } else if (key === 'dataset') {
      Object.assign(node.dataset, value);
    } else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (value === true) {
      node.setAttribute(key, '');
    } else {
      node.setAttribute(key, String(value));
    }
  }

  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : String(child));
  }
  return node;
}

/** Shorthand for document.getElementById that fails loudly if the page markup is missing an element. */
export function byId(id) {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing element #${id}`);
  return node;
}
