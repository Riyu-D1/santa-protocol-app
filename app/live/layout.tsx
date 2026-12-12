import type { ReactNode } from "react";
import { fontVariables } from "./_lib/fonts";
import styles from "./live.module.css";

export const metadata = {
  title: "Live · Santa Protocol",
  description: "Read-only Secret Santa board. Phone numbers are masked. Assignments stay hidden until reveal."
};

export default function LiveLayout({ children }: { children: ReactNode }) {
  return <div className={`${fontVariables} ${styles.shell} ${styles.light}`}>{children}</div>;
}
