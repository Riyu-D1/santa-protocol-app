import type { ReactNode } from "react";
import { fontVariables } from "./_lib/fonts";
import styles from "./live.module.css";

export const metadata = {
  title: "Live · Santa Protocol",
  description: "Read-only Secret Santa board. Phone numbers are masked. Assignments stay hidden until reveal."
};

const LIGHT_COUNT = 15;

export default function LiveLayout({ children }: { children: ReactNode }) {
  return (
    <div className={`${fontVariables} ${styles.shell}`}>
      <div className={styles.lights} aria-hidden="true">
        {Array.from({ length: LIGHT_COUNT }, (_, index) => (
          <span
            key={index}
            className={index % 3 === 0 ? `${styles.bulb} ${styles.bulbRed}` : styles.bulb}
          />
        ))}
      </div>
      {children}
    </div>
  );
}
