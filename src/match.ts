import type { HttpMethod, MockOperation } from "./types.ts";

export interface MatchResult {
  operation: MockOperation;
  params: Record<string, string>;
}

function normalizePath(path: string): string {
  if (!path.startsWith("/")) path = `/${path}`;
  if (path.length > 1 && path.endsWith("/")) return path.slice(0, -1);
  return path;
}

function compile(path: string): { regex: RegExp; names: string[] } {
  const names: string[] = [];
  const source = normalizePath(path)
    .split("/")
    .map((segment) => {
      const match = segment.match(/^\{([^}]+)\}$/);
      if (!match) return segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      names.push(match[1].split(":")[0]);
      return "([^/]+)";
    })
    .join("/");
  return { regex: new RegExp(`^${source}$`), names };
}

export function matchOperation(
  operations: MockOperation[],
  method: string,
  pathname: string,
): MatchResult | null {
  const verb = method.toLowerCase() as HttpMethod;
  const path = normalizePath(pathname);
  let best: (MatchResult & { score: number }) | null = null;
  for (const operation of operations) {
    if (operation.method !== verb) continue;
    const { regex, names } = compile(operation.fullPath);
    const matched = path.match(regex);
    if (!matched) continue;
    const params: Record<string, string> = {};
    names.forEach((name, index) => {
      params[name] = decodeURIComponent(matched[index + 1] ?? "");
    });
    const score = names.length;
    if (!best || score < best.score) best = { operation, params, score };
  }
  return best ? { operation: best.operation, params: best.params } : null;
}
