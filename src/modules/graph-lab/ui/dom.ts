type Child = Node | string | number | null | undefined | false

/**
 * Tiny element builder. Text always goes in through text nodes, never innerHTML:
 * card and tag names come from third-party data.
 */
export function h<TTag extends keyof HTMLElementTagNameMap>(
  tag: TTag,
  props?: Record<string, unknown> | null,
  ...children: (Child | Child[])[]
): HTMLElementTagNameMap[TTag] {
  const el = document.createElement(tag)
  if (props) {
    for (const [name, value] of Object.entries(props)) {
      if (value === null || value === undefined || value === false) continue
      if (name === 'class') el.className = String(value)
      else if (name.startsWith('on') && typeof value === 'function') {
        el.addEventListener(name.slice(2).toLowerCase(), value as EventListener)
      } else if (name in el && name !== 'list') {
        ;(el as unknown as Record<string, unknown>)[name] = value
      } else el.setAttribute(name, String(value))
    }
  }
  add(el, ...children)
  return el
}

/** `el.append`, skipping null / undefined / false so callers can write `cond && node`. */
export function add(el: Element, ...children: (Child | Child[])[]): void {
  for (const child of children.flat()) {
    if (
      child === null ||
      child === undefined ||
      child === false ||
      child === ''
    )
      continue
    el.append(
      child instanceof Node ? child : document.createTextNode(String(child)),
    )
  }
}

export function clear(el: Element): void {
  while (el.firstChild) el.removeChild(el.firstChild)
}

export const fmt = new Intl.NumberFormat('en-US')
