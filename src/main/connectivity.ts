import { net, powerMonitor } from 'electron'

/** How often the network is looked at; Electron has no event for it in the main process. */
const POLL_MS = 5_000
/** Wake and network events often come in a burst (resume, unlock, Wi-Fi back); one reconnect covers them. */
const SETTLE_MS = 1_500

/**
 * Calls `reconnect` when the PC wakes from sleep, is unlocked, or gets its network back: the moments open mail
 * connections are likely dead and new mail has likely arrived. Offline, a wake waits for the network instead.
 */
export function watchConnectivity(reconnect: () => void): void {
  let online = net.isOnline()
  let timer: NodeJS.Timeout | undefined
  const soon = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (net.isOnline()) reconnect()
    }, SETTLE_MS)
  }
  powerMonitor.on('resume', soon)
  powerMonitor.on('unlock-screen', soon)
  setInterval(() => {
    const now = net.isOnline()
    if (now && !online) soon()
    online = now
  }, POLL_MS)
}
