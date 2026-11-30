/**
 * Reading the capture names out of a query file.
 *
 * A capture is written as `@name`. The name may hold dots and hyphens, the
 * way the findings query names its captures (`finding.else-branch`), so the
 * pattern reads those too.
 */
export function captureNames(source: string): string[] {
  const names = new Set<string>()
  for (const match of source.matchAll(/@([A-Za-z_][\w.-]*)/g)) {
    const name = match[1]
    if (name) names.add(name)
  }
  return [...names].sort()
}
