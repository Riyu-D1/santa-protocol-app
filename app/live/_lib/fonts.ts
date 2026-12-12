import { Doto, Geist, Geist_Mono } from "next/font/google";

export const doto = Doto({
  subsets: ["latin"],
  weight: "variable",
  variable: "--font-doto",
  display: "swap"
});

export const geist = Geist({
  subsets: ["latin"],
  variable: "--font-geist",
  display: "swap"
});

export const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
  display: "swap"
});

export const fontVariables = `${doto.variable} ${geist.variable} ${geistMono.variable}`;
