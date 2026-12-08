import type { Metadata } from "next";
import { FeaturesView } from "@/components/views/features";

export const metadata: Metadata = { title: "Feature Coverage" };

export default function Page() {
  return <FeaturesView />;
}
