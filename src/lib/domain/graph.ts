import type { Feature, Supplier } from "./schema";
import type { Summary } from "./metrics";
import { summarize } from "./metrics";

export type GraphNodeData =
  | { kind: "root"; label: string; suppliers: number; checks: number }
  | { kind: "supplier"; label: string; supplierId: string; summary: Summary; areaCount: number; expanded: boolean; matched: number; total: number; dim: boolean; hit: boolean }
  | { kind: "area"; label: string; supplierId: string; area: string; summary: Summary; expanded: boolean; matched: number; total: number; dim: boolean; hit: boolean }
  | { kind: "feature"; label: string; feature: Feature; hit: boolean };

export interface GraphNode {
  id: string;
  data: GraphNodeData;
  width: number;
  height: number;
}
export interface GraphEdge {
  id: string;
  source: string;
  target: string;
}

export const NODE_SIZE = {
  root: { width: 240, height: 72 },
  supplier: { width: 240, height: 68 },
  area: { width: 220, height: 56 },
  feature: { width: 260, height: 50 },
} as const;

export const ROOT_ID = "root";
export const sid = (supplierId: string) => `s:${supplierId}`;
export const aid = (supplierId: string, area: string) => `a:${supplierId}:${area}`;
export const fid = (featureId: string) => `f:${featureId}`;

export interface BuildGraphInput {
  suppliers: Supplier[];
  featuresBySupplier: Map<string, Feature[]>;
  expanded: Set<string>;
  /** Features that pass the status filter. */
  visible: (f: Feature) => boolean;
  /** Search hit test (empty query → none). */
  hit: (f: Feature) => boolean;
  supplierHit: (s: Supplier) => boolean;
  filterActive: boolean;
}

/** Builds only the expanded part of the hierarchy (lazy rendering of large branches). */
export function buildGraph(input: BuildGraphInput): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const totalChecks = input.suppliers.reduce((n, s) => n + (input.featuresBySupplier.get(s.id)?.length ?? 0), 0);
  nodes.push({ id: ROOT_ID, data: { kind: "root", label: "NDC Integration Platform", suppliers: input.suppliers.length, checks: totalChecks }, ...NODE_SIZE.root });

  for (const s of input.suppliers) {
    const all = input.featuresBySupplier.get(s.id) ?? [];
    const vis = all.filter(input.visible);
    const sExpanded = input.expanded.has(sid(s.id));
    const sHit = input.supplierHit(s) || vis.some(input.hit);
    nodes.push({
      id: sid(s.id),
      data: {
        kind: "supplier",
        label: s.name,
        supplierId: s.id,
        summary: summarize(all),
        areaCount: s.areas.length,
        expanded: sExpanded,
        matched: vis.length,
        total: all.length,
        dim: input.filterActive && vis.length === 0,
        hit: sHit,
      },
      ...NODE_SIZE.supplier,
    });
    edges.push({ id: `${ROOT_ID}->${sid(s.id)}`, source: ROOT_ID, target: sid(s.id) });
    if (!sExpanded) continue;

    for (const area of s.areas) {
      const aAll = all.filter((f) => f.area === area);
      const aVis = aAll.filter(input.visible);
      const id = aid(s.id, area);
      const aExpanded = input.expanded.has(id);
      nodes.push({
        id,
        data: {
          kind: "area",
          label: area,
          supplierId: s.id,
          area,
          summary: summarize(aAll),
          expanded: aExpanded,
          matched: aVis.length,
          total: aAll.length,
          dim: input.filterActive && aVis.length === 0,
          hit: aVis.some(input.hit),
        },
        ...NODE_SIZE.area,
      });
      edges.push({ id: `${sid(s.id)}->${id}`, source: sid(s.id), target: id });
      if (!aExpanded) continue;
      for (const f of aVis) {
        nodes.push({ id: fid(f.id), data: { kind: "feature", label: f.name, feature: f, hit: input.hit(f) }, ...NODE_SIZE.feature });
        edges.push({ id: `${id}->${fid(f.id)}`, source: id, target: fid(f.id) });
      }
    }
  }
  return { nodes, edges };
}

/**
 * Deterministic left-to-right tidy-tree layout. Keeps the workbook order of suppliers, areas and
 * features (unlike generic graph layouts that reorder siblings) and runs in O(n).
 */
export function treeLayout(nodes: GraphNode[], edges: GraphEdge[], opts = { colGap: 90, rowGap: 10, groupGap: 18 }): Map<string, { x: number; y: number }> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const children = new Map<string, string[]>();
  const hasParent = new Set<string>();
  for (const e of edges) {
    const arr = children.get(e.source);
    if (arr) arr.push(e.target);
    else children.set(e.source, [e.target]);
    hasParent.add(e.target);
  }
  const depthX: number[] = [];
  const widthAt: number[] = [];
  const depthOf = new Map<string, number>();
  const visit = (id: string, d: number) => {
    depthOf.set(id, d);
    widthAt[d] = Math.max(widthAt[d] ?? 0, byId.get(id)!.width);
    for (const c of children.get(id) ?? []) visit(c, d + 1);
  };
  const roots = nodes.filter((n) => !hasParent.has(n.id)).map((n) => n.id);
  roots.forEach((r) => visit(r, 0));
  let x = 0;
  for (let d = 0; d < widthAt.length; d++) {
    depthX[d] = x;
    x += widthAt[d] + opts.colGap;
  }
  const pos = new Map<string, { x: number; y: number }>();
  let cursor = 0;
  const place = (id: string): { top: number; bottom: number } => {
    const n = byId.get(id)!;
    const kids = children.get(id) ?? [];
    const px = depthX[depthOf.get(id)!];
    if (!kids.length) {
      const y = cursor;
      cursor += n.height + opts.rowGap;
      pos.set(id, { x: px, y });
      return { top: y, bottom: y + n.height };
    }
    const spans = kids.map(place);
    cursor += opts.groupGap;
    const top = spans[0].top;
    const bottom = spans[spans.length - 1].bottom;
    const y = (top + bottom) / 2 - n.height / 2;
    pos.set(id, { x: px, y });
    return { top: Math.min(top, y), bottom: Math.max(bottom, y + n.height) };
  };
  roots.forEach(place);
  return pos;
}

/** Bounding box of a set of laid-out nodes. */
export function boundsOf(nodes: GraphNode[], pos: Map<string, { x: number; y: number }>, ids: Set<string>) {
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const n of nodes) {
    if (!ids.has(n.id)) continue;
    const p = pos.get(n.id);
    if (!p) continue;
    x1 = Math.min(x1, p.x);
    y1 = Math.min(y1, p.y);
    x2 = Math.max(x2, p.x + n.width);
    y2 = Math.max(y2, p.y + n.height);
  }
  return Number.isFinite(x1) ? { x: x1, y: y1, width: x2 - x1, height: y2 - y1 } : null;
}

/** Number of nodes that a given expansion would render (used to guard "expand all"). */
export function countNodes(suppliers: Supplier[], featuresBySupplier: Map<string, Feature[]>, expanded: Set<string>, visible: (f: Feature) => boolean): number {
  let n = 1 + suppliers.length;
  for (const s of suppliers) {
    if (!expanded.has(sid(s.id))) continue;
    n += s.areas.length;
    const all = featuresBySupplier.get(s.id) ?? [];
    for (const a of s.areas) if (expanded.has(aid(s.id, a))) n += all.filter((f) => f.area === a && visible(f)).length;
  }
  return n;
}

/** Path ids from the root to a node id (for breadcrumbs and edge highlighting). */
export function pathTo(nodeId: string, featureLookup: (id: string) => Feature | undefined): string[] {
  if (nodeId === ROOT_ID) return [ROOT_ID];
  if (nodeId.startsWith("s:")) return [ROOT_ID, nodeId];
  if (nodeId.startsWith("a:")) {
    const supplierId = nodeId.slice(2, nodeId.indexOf(":", 2));
    return [ROOT_ID, sid(supplierId), nodeId];
  }
  const f = featureLookup(nodeId.slice(2));
  if (!f) return [ROOT_ID];
  return [ROOT_ID, sid(f.supplierId), aid(f.supplierId, f.area), nodeId];
}
