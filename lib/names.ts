/**
 * Project names in a form that can be compared across sources:
 * "Royco Protocol" / "roycoprotocol" / "royco-protocol" → "royco".
 */
const SUFFIXES = /(protocol|finance|labs|network|foundation|official|hq|dao|xyz|io|app|org|fi_)$/;

export function norm(name: string | null | undefined): string {
  let s = (name ?? "").toLowerCase().replace(/\.(com|io|xyz|fi|org|finance|app|network)\b/g, "").replace(/[^a-z0-9]/g, "");
  for (let i = 0; i < 2; i++) {
    const stripped = s.replace(SUFFIXES, "");
    if (stripped.length >= 3) s = stripped;
  }
  return s;
}

/** "Uniswap V3" → "Uniswap"; "Aave V2 (Polygon)" → "Aave". For grouping DefiLlama sub-protocols. */
export function baseName(name: string): string {
  return name.replace(/\s*\(.*?\)\s*/g, " ").replace(/\s+v\d+(\.\d+)?\b.*$/i, "").replace(/\s+/g, " ").trim();
}
