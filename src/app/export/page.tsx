import type { Metadata } from "next";
import { ExportView } from "@/components/views/export";

export const metadata: Metadata = { title: "Excel Export" };

export default function Page() {
  return <ExportView />;
}
