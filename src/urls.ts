export function cleanURL(link: string, base: string) {
  try {
    const u = new URL(link, base);
    if (!["http:", "https:"].includes(u.protocol) || u.username || u.password) return null;
    u.hash = "";
    // Iterate a separate copy: deleting from the live iterator skips adjacent keys.
    const originalParams = new URLSearchParams(u.search);
    for (const k of originalParams.keys()) if (/^utm_|^fbclid$/.test(k)) u.searchParams.delete(k);
    return u.href;
  } catch {
    return null;
  }
}
