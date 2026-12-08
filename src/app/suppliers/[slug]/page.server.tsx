import type { Metadata } from "next";
import { SupplierView } from "@/components/views/supplier";

export const metadata: Metadata = { title: "Supplier" };

export default function Page() {
  return <SupplierView />;
}
