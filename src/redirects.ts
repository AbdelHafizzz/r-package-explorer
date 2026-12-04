// Keep redirects on the configured origin; policy checks run before each hop.
export function redirectTarget(current: string, location: string | null, origin: string, visited: Set<string>) {
  if (!location) throw Error("Redirect has no Location header");
  const target = new URL(location, current);
  target.hash = "";
  if (target.origin !== origin || target.username || target.password) throw Error("Redirect outside configured origin");
  if (visited.has(target.href)) throw Error("Redirect loop");
  if (visited.size >= 6) throw Error("Too many redirects");
  return target.href;
}
