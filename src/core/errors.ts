/**
 * What a failure said.
 *
 * A failure is reported as text: the reader is shown a sentence, not an
 * exception. This is how a throwable that is not an Error becomes one, so
 * that every seam reports a failure the same way.
 */
export function reasonOf(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}
