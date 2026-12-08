import type { Metadata } from "next";
import { CompareView } from "@/components/views/compare";

export const metadata: Metadata = { title: "Supplier Comparison" };

export default function Page() {
  return <CompareView />;
}
