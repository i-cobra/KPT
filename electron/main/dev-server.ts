/** Poll until Vite accepts HTTP connections (after optimizeDeps, etc.). */
export async function waitForDevServer(url: string, timeoutMs = 90_000): Promise<void> {
  const deadline = Date.now() + timeoutMs

  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(4000) })
      if (res.ok || res.status < 500) return
    } catch {
      // connection refused or timeout — keep polling
    }
    await new Promise((resolve) => setTimeout(resolve, 400))
  }

  throw new Error(`Dev server not ready at ${url}`)
}
