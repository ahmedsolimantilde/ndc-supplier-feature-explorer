import type { Metadata } from "next";
import { SyncView } from "@/components/views/sync";

export const metadata: Metadata = { title: "Data Synchronization" };

export default function Page() {
  return <SyncView />;
}
