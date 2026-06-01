export function formatError(err: unknown, fallback = 'An unexpected error occurred'): string {
  if (err instanceof Error) return err.message || fallback
  if (typeof err === 'string') return err
  return fallback
}
