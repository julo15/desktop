// Parses and routes `openwebui://` links. Kept free of Electron imports so it can be unit tested.
//
// Any website can fire these links, so the parser is a strict allow-list: it never returns
// a path taken from the link, only one rebuilt from a validated chat id.

export const DEEP_LINK_SCHEME = 'openwebui'

export type DeepLink = { action: 'open' } | { action: 'chat'; path: string }

const PREFIX = `${DEEP_LINK_SCHEME}://`
// Matched against the raw link, not a `URL`: `URL` resolves `..`, strips tabs and trailing
// spaces, and drops `@`, which would let malformed links through as valid ones.
const OPEN_ROUTES = new Set(['', '/', 'open', 'open/'])
// `openwebui://c/<id>`, or `openwebui:///c/<id>`, which some launchers normalize to.
const CHAT_ROUTE = /^\/?c\/([A-Za-z0-9-]{1,64})$/

export function parseDeepLink(raw: unknown): DeepLink | null {
  if (typeof raw !== 'string' || raw.length > 256) return null
  // Only the scheme is case-insensitive.
  if (raw.slice(0, PREFIX.length).toLowerCase() !== PREFIX) return null
  const route = raw.slice(PREFIX.length)
  if (OPEN_ROUTES.has(route)) return { action: 'open' }
  const chat = CHAT_ROUTE.exec(route)
  return chat ? { action: 'chat', path: `/c/${chat[1]}` } : null
}

/** Returns the first `openwebui:` argument, as passed on Windows and Linux. */
export function findDeepLinkArg(argv: readonly string[]): string | null {
  const prefix = `${DEEP_LINK_SCHEME}:`
  return argv.find((arg) => arg.toLowerCase().startsWith(prefix)) ?? null
}

// ─── Main-process state ─────────────────────────────────
// Queues links until startup finishes and holds the validated path until the renderer pulls it.

export interface DeepLinkControllerDeps {
  /** Raise (or create) the main window. */
  showWindow: () => void
  /** Tell the renderer a path is waiting for `consume()`. */
  notifyPending: () => void
  isQuitting: () => boolean
  log: { info: (...args: unknown[]) => void; warn: (...args: unknown[]) => void }
}

export interface DeepLinkController {
  /** Handle a link from `open-url`, `second-instance` or the startup command line. */
  handle: (url: string) => void
  /** Call once the main window exists. Replays a queued link, else one on `argv`. */
  startupComplete: (argv: readonly string[]) => void
  /** Returns the waiting web UI path once, then null. */
  consume: () => string | null
}

export function createDeepLinkController(deps: DeepLinkControllerDeps): DeepLinkController {
  let started = false
  let queued: string | null = null
  let pending: string | null = null

  const handle = (url: string): void => {
    if (deps.isQuitting()) {
      deps.log.info('Ignoring deep link while quitting')
      return
    }
    if (!started) {
      queued = url
      return
    }
    const link = parseDeepLink(url)
    deps.showWindow()
    if (!link) {
      deps.log.warn('Ignoring invalid deep link:', JSON.stringify(String(url).slice(0, 100)))
      return
    }
    deps.log.info('Deep link:', link)
    if (link.action !== 'chat') return
    pending = link.path
    // A renderer that is still loading pulls the path once it mounts.
    deps.notifyPending()
  }

  return {
    handle,
    startupComplete(argv) {
      started = true
      const link = queued ?? findDeepLinkArg(argv)
      queued = null
      if (link) handle(link)
    },
    consume() {
      const path = pending
      pending = null
      return path
    }
  }
}
