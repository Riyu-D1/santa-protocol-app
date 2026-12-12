import type { ReactNode } from "react";
import { fontVariables } from "../live/_lib/fonts";
import styles from "./dashboard.module.css";

export const metadata = {
  title: "Dashboard · Santa Protocol",
  description: "Real counts from the database. The house is quiet until someone texts in."
};

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return <div className={`${fontVariables} ${styles.shell}`}>{children}</div>;
}
