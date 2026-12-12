import type { ReactNode } from "react";
import { fontVariables } from "../live/_lib/fonts";
import styles from "../live/live.module.css";

export const metadata = {
  title: "Dashboard · Santa Protocol",
  description: "Read-only game counts from the database. Mock previews are labelled MOCK."
};

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return <div className={`${fontVariables} ${styles.shell}`}>{children}</div>;
}
