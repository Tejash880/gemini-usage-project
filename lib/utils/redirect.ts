/**
 * Prevents Open Redirect vulnerabilities (including //evil.com and /\evil.com)
 * by allowing only clean same-origin relative paths.
 */
export function sanitizeRedirectPath(nextPath: string | null | undefined, fallback = "/dashboard"): string {
  if (!nextPath) return fallback;
  const trimmed = nextPath.trim();
  if (!trimmed.startsWith("/")) return fallback;
  if (/^\/[\\/]/.test(trimmed)) return fallback;
  if (/[\u0000-\u0020]/.test(trimmed)) return fallback;
  try {
    const parsed = new URL(trimmed, "https://edgelog.local");
    if (parsed.origin !== "https://edgelog.local") return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}
