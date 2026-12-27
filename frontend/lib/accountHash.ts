/** The known section id a URL fragment (`location.hash`) names, or null (#975). */
export function accountHashTarget(hash: string, ids: readonly string[]): string | null {
  try {
    const id = decodeURIComponent(hash.replace(/^#/, ""));
    return ids.includes(id) ? id : null;
  } catch {
    return null; // malformed escape, e.g. "#%"
  }
}
