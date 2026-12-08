import type { Metadata } from "next";
import { GapsView } from "@/components/views/gaps";

export const metadata: Metadata = { title: "Gap Analysis" };

export default function Page() {
  return <GapsView />;
}
