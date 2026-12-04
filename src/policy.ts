export function isAllowed(rules: string, url: string, agent = "RPackageExplorerBot") {
  const groups: {
    agents: string[];
    rules: {
      path: string;
      allow: boolean;
    }[];
  }[] = [];
  let group: typeof groups[number] | undefined;
  let directives = false;
  for (const line of rules.split(/\r?\n/)) {
    const entry = line.split("#")[0].match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/);
    if (!entry) continue;
    const [, key, val] = entry;
    if (key.toLowerCase() === "user-agent") {
      if (!group || directives) {
        group = {
          agents: [],
          rules: []
        };
        groups.push(group);
        directives = false;
      }
      group.agents.push(val.toLowerCase());
    } else if (group) {
      directives = true;
      if (val && /^(allow|disallow)$/i.test(key)) group.rules.push({
        path: val,
        allow: key.toLowerCase() === "allow"
      });
    }
  }
  const specific = groups.filter(g => g.agents.includes(agent.toLowerCase()));
  const path = new URL(url).pathname + new URL(url).search;
  let length = -1,
    allowed = true;
  for (const g of specific.length ? specific : groups.filter(g => g.agents.includes("*"))) for (const r of g.rules) {
    const end = r.path.endsWith("$");
    const raw = end ? r.path.slice(0, -1) : r.path;
    const pattern = raw.split("*").map(p => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*");
    if (new RegExp("^" + pattern + (end ? "$" : "")).test(path) && (raw.length > length || raw.length === length && r.allow)) {
      length = raw.length;
      allowed = r.allow;
    }
  }
  return allowed;
}
export function retryAfter(header: string | null, now = Date.now()) {
  if (!header) return 0;
  const ms = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - now;
  return Number.isFinite(ms) ? Math.max(0, ms) : 0;
}

export function crawlDelay(rules: string, agent = "RPackageExplorerBot") {
  const groups: { agents: string[]; delay: number }[] = [];
  let group: typeof groups[number] | undefined;
  let directives = false;
  for (const line of rules.split(/[\r\n]+/)) {
    const entry = line.split("#")[0].match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/);
    if (!entry) continue;
    const key = entry[1].toLowerCase(), value = entry[2].toLowerCase();
    if (key === "user-agent") {
      if (!group || directives) {
        group = { agents: [], delay: 0 };
        groups.push(group);
        directives = false;
      }
      group.agents.push(value);
    } else if (group) {
      directives = true;
      if (key === "crawl-delay" && /^\d+(\.\d+)?$/.test(value)) group.delay = Math.max(group.delay, Number(value) * 1000);
    }
  }
  const specific = groups.filter(g => g.agents.includes(agent.toLowerCase()));
  return Math.max(0, ...(specific.length ? specific : groups.filter(g => g.agents.includes("*"))).map(g => g.delay));
}
