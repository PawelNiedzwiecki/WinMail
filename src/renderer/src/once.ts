/** Wraps an action so that only the first call runs it. */
export function once(run: () => Promise<void>): () => void {
  let used = false
  return () => {
    if (used) return
    used = true
    void run()
  }
}
