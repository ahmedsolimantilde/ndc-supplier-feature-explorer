import type { Metadata } from "next";
import { SupplierView } from "@/components/views/supplier";

export const metadata: Metadata = { title: "Supplier" };

/**
 * Supplier page addressed by query string (`/supplier/?id=<id>`). Used by the static GitHub Pages
 * build, which cannot generate one file per supplier without publishing supplier names as paths.
 */
export default function Page() {
  return <SupplierView />;
}
