import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Header } from "@/components/Header";
import { Providers } from "@/components/Providers";
import { CLUSTER } from "@/lib/config";
import "./wallet-modal.css";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Tidepool", template: "%s · Tidepool" },
  description: "An automated market maker on Solana. Demo tokens only.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>
          <p className="border-b border-line bg-soft px-4 py-2 text-center text-sm">
            Demo on Solana {CLUSTER}. Tokens have no value and the program is unaudited.
          </p>
          <Header />
          <main className="mx-auto max-w-5xl px-4 py-8">{children}</main>
        </Providers>
      </body>
    </html>
  );
}
