/** Binary min-heap of (priority, value) pairs. */
export class MinHeap<T> {
  private keys: number[] = []
  private vals: T[] = []

  get size(): number {
    return this.keys.length
  }

  push(key: number, val: T): void {
    const { keys, vals } = this
    let i = keys.length
    keys.push(key)
    vals.push(val)
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (keys[parent] <= key) break
      keys[i] = keys[parent]
      vals[i] = vals[parent]
      i = parent
    }
    keys[i] = key
    vals[i] = val
  }

  peekKey(): number {
    return this.keys[0]
  }

  pop(): T | undefined {
    const { keys, vals } = this
    const len = keys.length
    if (len === 0) return undefined
    const top = vals[0]
    const key = keys.pop()!
    const val = vals.pop()!
    const last = len - 1
    if (last > 0) {
      let i = 0
      for (;;) {
        let child = 2 * i + 1
        if (child >= last) break
        if (child + 1 < last && keys[child + 1] < keys[child]) child++
        if (keys[child] >= key) break
        keys[i] = keys[child]
        vals[i] = vals[child]
        i = child
      }
      keys[i] = key
      vals[i] = val
    }
    return top
  }
}
