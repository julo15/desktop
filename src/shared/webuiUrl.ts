/**
 * Resolves a web UI path (such as `/c/<id>`) against the server URL. Returns null unless the
 * result stays on the server's origin, so a path can never point the webview elsewhere.
 */
export function resolveWebUIUrl(serverUrl: string, path: string): string | null {
  try {
    const origin = new URL(serverUrl).origin
    const target = new URL(path, serverUrl)
    return target.origin === origin ? target.href : null
  } catch {
    return null
  }
}
