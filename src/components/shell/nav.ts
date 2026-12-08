import { Activity, FileSpreadsheet, GitCompareArrows, LayoutDashboard, ListTree, Table2, TriangleAlert, Workflow, type LucideIcon } from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  description: string;
}

export const NAV: NavItem[] = [
  { href: "/", label: "Overview", icon: LayoutDashboard, description: "KPIs and coverage analytics" },
  { href: "/explorer", label: "Supplier Explorer", icon: ListTree, description: "Expandable supplier → area → feature tree" },
  { href: "/graph", label: "Interactive Graph", icon: Workflow, description: "XSD-style node graph" },
  { href: "/features", label: "Feature Coverage", icon: Table2, description: "Each feature across all suppliers" },
  { href: "/compare", label: "Supplier Comparison", icon: GitCompareArrows, description: "Side-by-side capability matrix" },
  { href: "/gaps", label: "Gap Analysis", icon: TriangleAlert, description: "Gaps, verification and review flags" },
  { href: "/export", label: "Excel Export", icon: FileSpreadsheet, description: "Download data, items to update and statistics" },
  { href: "/sync", label: "Data Synchronization", icon: Activity, description: "Sync health and reconciliation" },
];
