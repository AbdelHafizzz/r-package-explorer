export function cleanURL(link: string, base: string) {
  try {
    const u = new URL(link, base);
    if (!["http:", "https:"].includes(u.protocol) || u.username || u.password) return null;
    u.hash = "";
    for (const k of [...u.searchParams.keys()]) if (/^utm_|^fbclid$/.test(k)) u.searchParams.delete(k);
    return u.href;
  } catch {
    return null;
  }
}
