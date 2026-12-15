"use client";

import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MiniMap,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { Boxes, ChevronRight, Expand, Info, Layers, Maximize2, Minimize2, Minus, Network, Plus, ScanSearch, Shrink } from "lucide-react";
import { useTheme } from "next-themes";
import { useSearchParams } from "next/navigation";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Model } from "@/lib/client/data";
import { useInspector } from "@/lib/client/url-state";
import { matchesQuery } from "@/lib/domain/filters";
import { aid, boundsOf, buildGraph, countNodes, pathTo, ROOT_ID, sid, treeLayout, type GraphNodeData } from "@/lib/domain/graph";
import type { NdcKind, SupportKind } from "@/lib/domain/schema";
import { NDC_LABEL, NDC_ORDER, SUPPORT_LABEL, SUPPORT_ORDER, norm } from "@/lib/domain/status";
import { DistributionBar, Legend, NDC_COLOR, NDC_TEXT, ndcSegments, REVIEW_COLOR, REVIEW_TEXT, SUPPORT_COLOR } from "@/components/status/status";
import { Button, MultiSelect, SearchInput, Tip } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

const MAX_NODES = 1500;

type FlowNode = Node<GraphNodeData & Record<string, unknown>>;

const handle = "!h-2 !w-2 !min-w-0 !border-0 !bg-transparent";

function ToggleBadge({ expanded }: { expanded: boolean }) {
  return (
    <span className="absolute -right-3 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-surface text-muted shadow-card" aria-hidden>
      {expanded ? <Minus className="size-3.5" /> : <Plus className="size-3.5" />}
    </span>
  );
}

const RootNode = memo(function RootNode({ data }: NodeProps<FlowNode>) {
  if (data.kind !== "root") return null;
  return (
    <div className="flex h-[72px] w-[240px] items-center gap-3 rounded-2xl bg-gradient-to-br from-[#122a63] to-[#0b1a3e] px-4 text-white shadow-pop">
      <span className="flex size-10 items-center justify-center rounded-xl bg-white/10">
        <Network className="size-5" aria-hidden />
      </span>
      <div className="min-w-0">
        <div className="truncate text-sm font-semibold">{data.label}</div>
        <div className="text-[11px] text-white/70">
          {data.suppliers} suppliers · {data.checks} checks
        </div>
      </div>
      <Handle type="source" position={Position.Right} className={handle} />
    </div>
  );
});

const SupplierNodeView = memo(function SupplierNodeView({ data, selected }: NodeProps<FlowNode>) {
  if (data.kind !== "supplier") return null;
  const s = data.summary;
  return (
    <div
      className={cn(
        "relative h-[68px] w-[240px] cursor-pointer rounded-xl border bg-surface px-3 py-2 shadow-card transition-all hover:shadow-pop",
        selected ? "border-primary ring-2 ring-primary/25" : data.hit ? "border-[var(--c-partial)] ring-2 ring-[var(--c-partial)]/30" : "border-border",
        data.dim && "opacity-35",
      )}
    >
      <Handle type="target" position={Position.Left} className={handle} />
      <div className="flex items-center gap-2">
        <span className="flex size-6 items-center justify-center rounded-md bg-primary-soft text-primary">
          <Boxes className="size-3.5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-text">{data.label}</span>
        <span className="text-[11px] tabular-nums text-muted">{Math.round(s.coverage * 100)}%</span>
      </div>
      <div className="mt-2">
        <DistributionBar segments={ndcSegments(s.ndc)} height={5} />
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-subtle">
        <span>{data.areaCount} categories</span>
        <span>{data.matched === data.total ? `${data.total} features` : `${data.matched}/${data.total} match`}</span>
      </div>
      <ToggleBadge expanded={data.expanded} />
      <Handle type="source" position={Position.Right} className={handle} />
    </div>
  );
});

const AreaNodeView = memo(function AreaNodeView({ data, selected }: NodeProps<FlowNode>) {
  if (data.kind !== "area") return null;
  return (
    <div
      className={cn(
        "relative h-[56px] w-[220px] cursor-pointer rounded-xl border bg-surface-2 px-3 py-2 transition-all hover:shadow-pop",
        selected ? "border-primary ring-2 ring-primary/25" : data.hit ? "border-[var(--c-partial)] ring-2 ring-[var(--c-partial)]/30" : "border-border",
        data.dim && "opacity-35",
      )}
    >
      <Handle type="target" position={Position.Left} className={handle} />
      <div className="flex items-center gap-2">
        <Layers className="size-3.5 shrink-0 text-[var(--c-inferred)]" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-xs font-semibold text-text">{data.label}</span>
        <span className="rounded-full bg-surface px-1.5 text-[10px] tabular-nums text-muted">{data.matched === data.total ? data.total : `${data.matched}/${data.total}`}</span>
      </div>
      <div className="mt-2">
        <DistributionBar segments={ndcSegments(data.summary.ndc)} height={4} />
      </div>
      <ToggleBadge expanded={data.expanded} />
      <Handle type="source" position={Position.Right} className={handle} />
    </div>
  );
});

const FeatureNodeView = memo(function FeatureNodeView({ data, selected }: NodeProps<FlowNode>) {
  if (data.kind !== "feature") return null;
  const f = data.feature;
  return (
    <Tip
      side="right"
      content={
        <span className="block space-y-0.5">
          <span className="block font-semibold">{f.name}</span>
          <span className="block">Supplier support: {f.support.raw || "Not specified"}</span>
          <span className="block">NDC status: {f.ndc.raw || "Not specified"}</span>
          {f.review.raw && <span className="block">Review: {f.review.raw}</span>}
          {f.details && <span className="block opacity-80">{f.details}</span>}
          <span className="block opacity-60">Click for full details</span>
        </span>
      }
    >
      <div
        className={cn(
          "flex h-[50px] w-[260px] cursor-pointer items-center gap-2 rounded-lg border bg-surface px-2.5 transition-all hover:shadow-pop",
          selected ? "border-primary ring-2 ring-primary/25" : data.hit ? "border-[var(--c-partial)] ring-2 ring-[var(--c-partial)]/30" : "border-border",
        )}
        style={{ borderLeft: `4px solid ${NDC_COLOR[f.ndc.kind]}` }}
      >
        <Handle type="target" position={Position.Left} className={handle} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-medium text-text">{f.name}</div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-muted">
            <span
              className={cn("size-2 rounded-full border", f.support.kind === "inferred" && "border-dashed")}
              style={{ borderColor: SUPPORT_COLOR[f.support.kind], background: `color-mix(in srgb, ${SUPPORT_COLOR[f.support.kind]} 35%, transparent)` }}
              aria-hidden
            />
            <span className="truncate">{f.support.raw || "—"}</span>
            <span aria-hidden>·</span>
            <span className="truncate" style={{ color: NDC_TEXT[f.ndc.kind] }}>
              {f.ndc.raw || "—"}
            </span>
          </div>
        </div>
        {f.review.raw && (
          <span className="max-w-20 truncate rounded px-1 text-[9px] font-semibold" style={{ color: REVIEW_TEXT[f.review.kind], background: `color-mix(in srgb, ${REVIEW_COLOR[f.review.kind]} 12%, transparent)` }}>
            {f.review.raw}
          </span>
        )}
      </div>
    </Tip>
  );
});

const nodeTypes = { root: RootNode, supplier: SupplierNodeView, area: AreaNodeView, feature: FeatureNodeView };

function GraphCanvas({ model }: { model: Model }) {
  const params = useSearchParams();
  const focus = params.get("focus");
  const { open: inspect } = useInspector();
  const { fitView, fitBounds } = useReactFlow();
  const { resolvedTheme } = useTheme();
  const wrapRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(focus && model.supplierById.has(focus) ? [sid(focus)] : []));
  const [q, setQ] = useState("");
  const [ndc, setNdc] = useState<NdcKind[]>([]);
  const [support, setSupport] = useState<SupportKind[]>([]);
  const [selected, setSelected] = useState<string | null>(focus ? sid(focus) : null);
  const [notice, setNotice] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [legend, setLegend] = useState(false);
  const [fitTarget, setFitTarget] = useState<string[] | "all" | null>(focus ? [sid(focus)] : "all");

  const visible = useCallback(
    (f: Parameters<typeof matchesQuery>[0]) => (!ndc.length || ndc.includes(f.ndc.kind)) && (!support.length || support.includes(f.support.kind)),
    [ndc, support],
  );
  const query = q.trim();
  const hit = useCallback((f: Parameters<typeof matchesQuery>[0]) => Boolean(query) && matchesQuery(f, query), [query]);
  const filterActive = ndc.length > 0 || support.length > 0;

  const graph = useMemo(
    () =>
      buildGraph({
        suppliers: model.suppliers,
        featuresBySupplier: model.featuresBySupplier,
        expanded,
        visible,
        hit,
        supplierHit: (s) => Boolean(query) && norm(s.name).includes(norm(query)),
        filterActive,
      }),
    [model, expanded, visible, hit, query, filterActive],
  );

  const path = useMemo(() => (selected ? pathTo(selected, (id) => model.featureById.get(id)) : []), [selected, model]);
  const pathSet = useMemo(() => new Set(path), [path]);

  const pos = useMemo(() => treeLayout(graph.nodes, graph.edges), [graph]);
  const { nodes, edges } = useMemo(() => {
    const nodes: FlowNode[] = graph.nodes.map((n) => ({
      id: n.id,
      type: n.data.kind,
      position: pos.get(n.id)!,
      data: n.data as FlowNode["data"],
      width: n.width,
      height: n.height,
      selected: n.id === selected,
      draggable: false,
      connectable: false,
      ariaLabel: `${n.data.kind}: ${n.data.label}`,
    }));
    const edges: Edge[] = graph.edges.map((e) => {
      const on = pathSet.has(e.source) && pathSet.has(e.target);
      return {
        id: e.id,
        source: e.source,
        target: e.target,
        type: "smoothstep",
        animated: on,
        style: { stroke: on ? "var(--primary)" : "var(--border-strong)", strokeWidth: on ? 2 : 1.25 },
      };
    });
    return { nodes, edges };
  }, [graph, pos, selected, pathSet]);

  // Smoothly fit the view to whatever was just expanded (bounds are known from the layout).
  useEffect(() => {
    if (!fitTarget) return;
    const t = setTimeout(() => {
      if (fitTarget === "all") void fitView({ duration: 400, padding: 0.1, maxZoom: 1 });
      else {
        const ids = new Set(fitTarget);
        for (const e of graph.edges) if (ids.has(e.source)) ids.add(e.target);
        const rect = boundsOf(graph.nodes, pos, ids);
        if (rect) void fitBounds(rect, { duration: 450, padding: 0.15 });
      }
      setFitTarget(null);
    }, 60);
    return () => clearTimeout(t);
  }, [fitTarget, graph, pos, fitView, fitBounds]);

  useEffect(() => {
    const onFs = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const toggle = (id: string) => {
    const next = new Set(expanded);
    if (next.has(id)) {
      next.delete(id);
      if (id.startsWith("s:")) for (const k of [...next]) if (k.startsWith(`a:${id.slice(2)}:`)) next.delete(k);
    } else {
      next.add(id);
      if (countNodes(model.suppliers, model.featuresBySupplier, next, visible) > MAX_NODES) {
        setNotice("That would render too many nodes. Collapse some branches or filter first.");
        return;
      }
    }
    setNotice(null);
    setExpanded(next);
    setFitTarget([id]);
  };

  const expandAll = () => {
    const next = new Set<string>();
    for (const s of model.suppliers) {
      next.add(sid(s.id));
      for (const a of s.areas) next.add(aid(s.id, a));
    }
    if (countNodes(model.suppliers, model.featuresBySupplier, next, visible) > MAX_NODES) {
      for (const k of [...next]) if (k.startsWith("a:")) next.delete(k);
      setNotice(`Expanded suppliers and categories. Feature level has more than ${MAX_NODES} nodes — expand categories individually, or filter by status first.`);
    } else setNotice(null);
    setExpanded(next);
    setFitTarget("all");
  };

  const reveal = () => {
    if (!query) return;
    const next = new Set(expanded);
    let n = 0;
    for (const f of model.ds.features) {
      if (!visible(f) || !matchesQuery(f, query)) continue;
      next.add(sid(f.supplierId));
      next.add(aid(f.supplierId, f.area));
      n++;
    }
    if (countNodes(model.suppliers, model.featuresBySupplier, next, visible) > MAX_NODES) {
      setNotice(`${n} matching features – too many to reveal at once. Refine the search.`);
      return;
    }
    setNotice(n ? null : "No features match the search.");
    setExpanded(next);
    setFitTarget("all");
  };

  const matchCount = useMemo(() => (query ? model.ds.features.filter((f) => visible(f) && matchesQuery(f, query)).length : 0), [model, query, visible]);

  const onNodeClick = (_: unknown, node: FlowNode) => {
    setSelected(node.id);
    if (node.data.kind === "supplier" || node.data.kind === "area") toggle(node.id);
    if (node.data.kind === "feature") inspect(node.data.feature.id);
  };

  const crumbs = path.map((id) => {
    if (id === ROOT_ID) return { id, label: "NDC Integration Platform" };
    const n = graph.nodes.find((x) => x.id === id);
    return { id, label: n?.data.label ?? id };
  });

  return (
    <div ref={wrapRef} className="relative h-[calc(100dvh-56px)] w-full bg-bg">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodeClick={onNodeClick}
        onlyRenderVisibleElements
        minZoom={0.05}
        maxZoom={2}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable
        forceColorMode={resolvedTheme === "dark" ? "dark" : "light"}
        proOptions={{ hideAttribution: false }}
        fitView
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="var(--border-strong)" />
        <MiniMap
          pannable
          zoomable
          className="!hidden !rounded-xl !border !border-border !shadow-pop md:!block"
          nodeColor={(n) => {
            const d = n.data as GraphNodeData;
            if (d.kind === "feature") return NDC_COLOR[d.feature.ndc.kind];
            if (d.kind === "root") return "#0b1a3e";
            return d.kind === "supplier" ? "var(--primary)" : "var(--c-inferred)";
          }}
          maskColor="color-mix(in srgb, var(--bg) 70%, transparent)"
        />
        <Controls showInteractive={false} className="!rounded-xl !shadow-pop" />
        <Panel position="top-left" className="!m-3 max-w-[calc(100%-24px)]">
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-surface/95 p-2 shadow-pop backdrop-blur">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                reveal();
              }}
              className="flex items-center gap-1"
            >
              <SearchInput value={q} onChange={setQ} placeholder="Search & highlight…" className="w-48 sm:w-60" />
              <Tip content="Expand the branches that contain matches">
                <Button type="submit" size="icon" variant="outline" disabled={!query} aria-label="Reveal matches">
                  <ScanSearch className="size-4" />
                </Button>
              </Tip>
            </form>
            {query && <span className="text-xs tabular-nums text-muted">{matchCount} matches</span>}
            <MultiSelect<NdcKind>
              label="NDC"
              value={ndc}
              onChange={setNdc}
              options={NDC_ORDER.filter((k) => model.summary.ndc[k] > 0).map((k) => ({ value: k, label: NDC_LABEL[k], color: NDC_COLOR[k], count: model.summary.ndc[k] }))}
            />
            <MultiSelect<SupportKind>
              label="Support"
              value={support}
              onChange={setSupport}
              options={SUPPORT_ORDER.filter((k) => model.summary.support[k] > 0).map((k) => ({ value: k, label: SUPPORT_LABEL[k], color: SUPPORT_COLOR[k], count: model.summary.support[k] }))}
            />
            <span className="mx-1 hidden h-6 w-px bg-border sm:block" aria-hidden />
            <Tip content="Expand all suppliers and categories">
              <Button size="icon" variant="outline" onClick={expandAll} aria-label="Expand all">
                <Expand className="size-4" />
              </Button>
            </Tip>
            <Tip content="Collapse all">
              <Button
                size="icon"
                variant="outline"
                onClick={() => {
                  setExpanded(new Set());
                  setNotice(null);
                  setFitTarget("all");
                }}
                aria-label="Collapse all"
              >
                <Shrink className="size-4" />
              </Button>
            </Tip>
            <Tip content="Fit to screen">
              <Button size="icon" variant="outline" onClick={() => void fitView({ duration: 400, padding: 0.1 })} aria-label="Fit to screen">
                <ScanSearch className="size-4 rotate-90" />
              </Button>
            </Tip>
            <Tip content={legend ? "Hide legend" : "Show legend"}>
              <Button size="icon" variant={legend ? "secondary" : "outline"} onClick={() => setLegend((v) => !v)} aria-label="Toggle legend" aria-pressed={legend}>
                <Info className="size-4" />
              </Button>
            </Tip>
            <Tip content={fullscreen ? "Exit full screen" : "Full screen"}>
              <Button
                size="icon"
                variant="outline"
                onClick={() => (document.fullscreenElement ? void document.exitFullscreen() : void wrapRef.current?.requestFullscreen())}
                aria-label={fullscreen ? "Exit full screen" : "Full screen"}
              >
                {fullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
              </Button>
            </Tip>
          </div>
          {notice && (
            <div role="status" className="mt-2 max-w-md rounded-xl border border-border bg-[var(--s-partial)] px-3 py-2 text-xs text-text shadow-card">
              {notice}
            </div>
          )}
        </Panel>
        {crumbs.length > 0 && (
          <Panel position="bottom-center" className="!mb-4 max-w-[calc(100%-24px)]">
            <nav aria-label="Graph breadcrumb" className="flex flex-wrap items-center gap-1 rounded-full border border-border bg-surface/95 px-3 py-1.5 text-xs shadow-pop backdrop-blur">
              {crumbs.map((c, i) => (
                <span key={c.id} className="flex items-center gap-1">
                  {i > 0 && <ChevronRight className="size-3 text-subtle" aria-hidden />}
                  <button onClick={() => (setSelected(c.id), setFitTarget(c.id === ROOT_ID ? "all" : [c.id]))} className={cn("hover:text-primary", i === crumbs.length - 1 ? "font-semibold text-text" : "text-muted")}>
                    {c.label}
                  </button>
                </span>
              ))}
            </nav>
          </Panel>
        )}
        {legend && (
        <Panel position="top-right" className="!m-3 !mt-20 sm:!mt-3">
          <div className="space-y-1.5 rounded-2xl border border-border bg-surface/95 p-3 shadow-pop backdrop-blur">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-subtle">NDC status (left border)</div>
            <Legend items={(["implemented", "partial", "not_implemented", "unsupported", "unknown"] as const).map((k) => ({ label: NDC_LABEL[k], color: NDC_COLOR[k] }))} />
            <div className="pt-1 text-[11px] font-semibold uppercase tracking-wider text-subtle">Supplier support (dot)</div>
            <Legend items={(["supported", "inferred", "unsupported", "unknown"] as const).map((k) => ({ label: SUPPORT_LABEL[k], color: SUPPORT_COLOR[k] }))} />
            <div className="pt-1 text-[11px] text-muted">Click a supplier or category to expand · click a feature for details</div>
          </div>
        </Panel>
        )}
      </ReactFlow>
    </div>
  );
}

export function GraphExplorer({ model }: { model: Model }) {
  return (
    <ReactFlowProvider>
      <GraphCanvas model={model} />
    </ReactFlowProvider>
  );
}
