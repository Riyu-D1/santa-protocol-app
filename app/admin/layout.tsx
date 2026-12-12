import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Doto, Geist, Geist_Mono } from "next/font/google";
import styles from "./admin.module.css";

const doto = Doto({ subsets: ["latin"], weight: "500", display: "swap", variable: "--font-doto" });
const geist = Geist({ subsets: ["latin"], weight: ["400", "500", "600"], display: "swap", variable: "--font-geist" });
const geistMono = Geist_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  display: "swap",
  variable: "--font-geist-mono"
});

export const metadata: Metadata = {
  title: "Admin · Santa Protocol",
  description: "Demo controls for Santa Protocol.",
  robots: { index: false, follow: false }
};

export default function AdminLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <div className={`${doto.variable} ${geist.variable} ${geistMono.variable} ${styles.shell}`}>{children}</div>;
}
