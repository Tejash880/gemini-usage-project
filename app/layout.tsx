import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { Toaster } from "sonner";
import { PwaRegister } from "@/components/layout/pwa-register";
import { en } from "@/lib/i18n/en";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const jetbrainsMono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains-mono", display: "swap" });

export const metadata: Metadata = {
  title: `${en.brand.name} — Trading Journal & AI Performance Coach`,
  description: "Log trades in under 30 seconds, analyze your performance, and get AI coaching on your trading patterns.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: en.brand.name },
};

export const viewport: Viewport = {
  themeColor: "#0B0E14",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`dark ${inter.variable} ${jetbrainsMono.variable}`}>
      <body className="min-h-screen bg-bg font-sans text-text-primary antialiased">
        <PwaRegister />
        {children}
        <Toaster
          theme="dark"
          position="top-right"
          toastOptions={{
            style: { background: "#1A2030", border: "1px solid #242C3D", color: "#E6EAF2" },
          }}
        />
      </body>
    </html>
  );
}
