import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://roofmax-ai.pages.dev"),
  title: "Roofmax AI | Roofing intelligence, measured",
  description: "AI-powered roof measurement, estimating, proposals, CRM and field operations for modern roofing teams.",
  icons: { icon: "/roofmax-icon.png", apple: "/roofmax-icon.png" },
  openGraph: { title: "Roofmax AI", description: "Roofing intelligence, measured.", images: ["/og.png"] },
  twitter: { card: "summary_large_image", title: "Roofmax AI", description: "Roofing intelligence, measured.", images: ["/og.png"] },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
