import { PATHS } from './icons'
import type { IconName } from './icons'

/** The same icons as `icon()` draws, for the parts that are React. */
export function Icon({ name }: { name: IconName }) {
  return (
    <svg viewBox="0 0 16 16" className="icon" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  )
}
