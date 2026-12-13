import type { Metadata, Viewport } from "next";
import { Doto, Geist, Geist_Mono } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

const geist = Geist({
  subsets: ["latin"],
  variable: "--font-geist",
  display: "swap"
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
  display: "swap"
});

const doto = Doto({
  subsets: ["latin"],
  weight: "variable",
  variable: "--font-doto",
  display: "swap",
  fallback: ["ui-monospace", "monospace"]
});

function metadataBase(): URL | undefined {
  const configured = process.env.NEXT_PUBLIC_APP_URL;
  if (configured) {
    try {
      const url = new URL(configured);
      if (url.protocol === "http:" || url.protocol === "https:") return url;
    } catch {
      return undefined;
    }
  }

  const vercel = process.env.VERCEL_URL;
  if (!vercel) return undefined;
  try {
    return new URL(`https://${vercel}`);
  } catch {
    return undefined;
  }
}

const description = "Secret Santa run entirely over text messages. No app, no sign-up: just text JOIN. Works on iPhone and Android.";

export const metadata: Metadata = {
  metadataBase: metadataBase(),
  title: {
    default: "Santa Protocol",
    template: "%s · Santa Protocol"
  },
  description,
  applicationName: "Santa Protocol",
  openGraph: {
    title: "Santa Protocol",
    description,
    type: "website",
    locale: "en_GB",
    siteName: "Santa Protocol"
  },
  twitter: {
    card: "summary_large_image",
    title: "Santa Protocol",
    description
  }
};

export const dynamic = "force-dynamic";

export const viewport: Viewport = {
  themeColor: "#ffffff",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  colorScheme: "light"
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en-GB" className={`${geist.variable} ${geistMono.variable} ${doto.variable}`}>
      <body className="bg-snow font-sans text-base text-ink antialiased">{children}</body>
    </html>
  );
}
