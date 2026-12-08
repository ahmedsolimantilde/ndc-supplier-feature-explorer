import type { Metadata } from "next";
import { ExplorerView } from "@/components/views/explorer";

export const metadata: Metadata = { title: "Supplier Explorer" };

export default function Page() {
  return <ExplorerView />;
}
