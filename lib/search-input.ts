import { parseBusinessInput } from "../tools/geogrid/parse";

export const SEARCH_OPERATOR_MESSAGE = "Use plain search text without operators such as site: or intitle:.";

// DataForSEO charges 5x for these Maps operators; cache: is unsupported.
const SEARCH_OPERATOR = /(?:^|[^a-z0-9_])(?:allinanchor|allintext|allintitle|allinurl|define|filetype|id|inanchor|info|intext|intitle|inurl|link|site|cache)\s*:/i;

function decodedSearch(value: string) {
  let decoded = value;
  while (true) {
    // Decode valid escape runs even if another part contains an invalid "%".
    // Each changing pass shortens the string, so nested encoding terminates.
    const next = decoded.replace(/(?:%[a-f0-9]{2})+/gi, (run) => {
      try {
        return decodeURIComponent(run);
      } catch {
        return run.replace(/%([a-f0-9]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
      }
    });
    if (next === decoded) return decoded.replace(/\+/g, " ").normalize("NFKC");
    decoded = next;
  }
}

export const hasPaidSearchOperator = (value: string): boolean => SEARCH_OPERATOR.test(decodedSearch(value));

/** Inspect the same name/text the lookup adapter can send to Maps on fallback. */
export function hasPaidBusinessSearchOperator(value: string): boolean {
  const parsed = parseBusinessInput(value);
  // IDs can fall back to a Maps text query when Business Info has no match.
  // Only bare coordinates are guaranteed to skip the paid search adapter.
  if (parsed.kind === "coords") return false;
  return hasPaidSearchOperator(parsed.name ?? value);
}
