const SVG = 'http://www.w3.org/2000/svg'

/** Outlines on a 16 x 16 grid, drawn in the colour of the text around them. */
export const PATHS = {
  card: 'M3.5 1.5h9v13h-9zM3.5 9h9M6 11.8h4',
  brush:
    'M14.2 1.8 7 8.3l1.6 1.8zM6.2 9.2c-2 0-2.6 1.3-2.7 2.7-.1 1.2-1 1.8-2 1.9 2.3 1.2 6.3.4 6.2-3z',
  search: 'M10.5 10.5 14.5 14.5M11.5 6.5a5 5 0 1 1-10 0 5 5 0 0 1 10 0z',
}

export type IconName = keyof typeof PATHS

export function icon(name: IconName): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('viewBox', '0 0 16 16')
  svg.setAttribute('class', 'icon')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(SVG, 'path')
  path.setAttribute('d', PATHS[name])
  svg.append(path)
  return svg
}
