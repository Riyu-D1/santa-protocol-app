"use client";

import { formatMinor, paymentLabel } from "../_lib/format";
import type { PublicPayment } from "../_lib/public-view";
import styles from "../live.module.css";

function Face({
  payment,
  label,
  paid,
  back
}: {
  payment: PublicPayment;
  label: string;
  paid?: boolean;
  back?: boolean;
}) {
  return (
    <div className={back ? `${styles.face} ${styles.back}` : styles.face}>
      <div className={styles.chipRow}>
        <span className={paid ? `${styles.chip} ${styles.paidChip}` : styles.chip}>{label}</span>
        {payment.mock ? <span className={`${styles.chip} ${styles.chipMock}`}>Mock</span> : null}
      </div>
      <div>
        <p className={styles.amount}>{formatMinor(payment.amountMinor, payment.currency)}</p>
        <p>{payment.playerLabel}</p>
      </div>
    </div>
  );
}

export function PaymentCard({ payment, flip }: { payment: PublicPayment; flip: boolean }) {
  if (payment.status !== "succeeded") {
    return (
      <article className={styles.card} aria-label={`${payment.playerLabel} payment`}>
        <div className={styles.chipRow}>
          <span className={styles.chip}>{paymentLabel(payment.status)}</span>
          {payment.mock ? <span className={`${styles.chip} ${styles.chipMock}`}>Mock</span> : null}
        </div>
        <p className={styles.amount}>{formatMinor(payment.amountMinor, payment.currency)}</p>
        <p>{payment.playerLabel}</p>
      </article>
    );
  }

  return (
    <article className={styles.scene} aria-label={`${payment.playerLabel} payment`}>
      <div className={`${styles.flip} ${flip ? styles.flipPlay : styles.flipRest}`}>
        <Face payment={payment} label="Requested" />
        <Face payment={payment} label="Paid" paid back />
      </div>
    </article>
  );
}
