import type { Metadata } from "next";
import { GraphView } from "@/components/views/graph";

export const metadata: Metadata = { title: "Interactive Graph" };

export default function Page() {
  return <GraphView />;
}
