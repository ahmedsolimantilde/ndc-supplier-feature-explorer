import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import { Providers } from "@/lib/client/providers";
import { AppShell } from "@/components/shell/app-shell";
import { PageSkeleton } from "@/components/shell/data-gate";
import { PasswordGate } from "@/components/shell/password-gate";
import { AUTHOR } from "@/lib/brand";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "NDC Supplier Feature Coverage Explorer", template: "%s · NDC Coverage Explorer" },
  description: "Internal, read-only explorer of supplier capabilities and NDC implementation status.",
  robots: { index: false, follow: false },
  authors: [{ name: AUTHOR }],
  creator: AUTHOR,
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f6fb" },
    { media: "(prefers-color-scheme: dark)", color: "#080d1c" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full">
        <Providers>
          <Suspense
            fallback={
              <div className="p-6">
                <PageSkeleton />
              </div>
            }
          >
            <PasswordGate>
              <AppShell>{children}</AppShell>
            </PasswordGate>
          </Suspense>
        </Providers>
      </body>
    </html>
  );
}
