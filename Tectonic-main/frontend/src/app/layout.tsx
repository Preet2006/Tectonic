import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Tectonic — Closed-Loop AIOps & IaC Self-Healing Console",
  description:
    "Multi-agent Infrastructure-as-Code repair, Docker horizontal auto-scaling, Nagios active monitoring, and empirical evaluation studio.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} dark`}>
      <body className="min-h-screen bg-canvas text-fg antialiased selection:bg-accent/30 selection:text-fg-strong">
        {children}
      </body>
    </html>
  );
}
