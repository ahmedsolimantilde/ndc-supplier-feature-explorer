import type { Feature, Supplier } from "./schema";
import { featureText } from "./filters";
import { norm } from "./status";

export type SearchHit =
  | { type: "supplier"; id: string; label: string; sub: string; score: number }
  | { type: "area"; id: string; label: string; sub: string; score: number; supplierId: string }
  | { type: "feature"; id: string; label: string; sub: string; score: number; feature: Feature };

export interface SearchIndex {
  suppliers: { s: Supplier; text: string }[];
  areas: { supplierId: string; supplierName: string; area: string; text: string }[];
  features: { f: Feature; text: string; name: string }[];
}

export function buildSearchIndex(suppliers: Supplier[], features: Feature[]): SearchIndex {
  return {
    suppliers: suppliers.map((s) => ({ s, text: norm(`${s.name} ${s.sheetTitle} ${s.notes.map((n) => n.text).join(" ")}`) })),
    areas: suppliers.flatMap((s) => s.areas.map((area) => ({ supplierId: s.id, supplierName: s.name, area, text: norm(`${area} ${s.name}`) }))),
    features: features.map((f) => ({ f, text: featureText(f), name: norm(f.name) })),
  };
}

/** Multi-term AND search across suppliers, areas and features (names, statuses, details, notes). */
export function search(index: SearchIndex, query: string, limit = 60): SearchHit[] {
  const terms = norm(query).split(" ").filter(Boolean);
  if (!terms.length) return [];
  const all = (text: string) => terms.every((t) => text.includes(t));
  const hits: SearchHit[] = [];
  for (const { s, text } of index.suppliers) {
    if (all(text)) hits.push({ type: "supplier", id: s.id, label: s.name, sub: `${s.areas.length} areas`, score: norm(s.name).startsWith(terms[0]) ? 100 : 80 });
  }
  for (const a of index.areas) {
    if (all(a.text)) hits.push({ type: "area", id: `${a.supplierId}:${a.area}`, label: a.area, sub: a.supplierName, supplierId: a.supplierId, score: 50 });
  }
  for (const { f, text, name } of index.features) {
    if (!all(text)) continue;
    const nameScore = terms.every((t) => name.includes(t)) ? 30 : 0;
    hits.push({ type: "feature", id: f.id, label: f.name, sub: `${f.supplierName} · ${f.area}`, feature: f, score: 10 + nameScore + (name === norm(query) ? 20 : 0) });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}
