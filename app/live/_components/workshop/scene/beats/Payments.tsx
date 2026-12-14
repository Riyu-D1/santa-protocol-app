"use client";

import { useEffect, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import type { Group } from "three";
import { SCENE_BEAT_MS, type SceneBeat, type SceneSnapshot } from "../../../../_lib/beats";
import { STATIONS, type Vec3 } from "../layout";
import { TILL_TOP } from "../env/Stations";
import { useSceneRuntime } from "../runtime";
import { clampDelta, damp, easeOutCubic, squash, stampPress, STAMP_DOWN_S, STAMP_TOTAL_S } from "./motion";
import { GEO, MAT, Tag, useBeatTimer } from "./shared";
import styles from "./beats.module.css";

/**
 * Treasurer's till: one ticket per payment (latest few) on the clear left of the till top. One label card
 * lists them in the same left-to-right order (Paid or Requested, "Test payment" when mock); separate cards per
 * ticket overlapped at this spacing.
 * When a payment beat stamps a ticket, the red stamp drops, holds 60 ms with a squash and lifts;
 * the ticket's mark and "Paid" appear at the moment of contact.
 */

const MAX_TICKETS = 4;
const till = STATIONS.treasurer.position;
// Tickets rest on the red countertop slab (TILL_TOP plus half its 0.07 thickness).
const TOP = TILL_TOP + 0.04;
/** Clear left part of the till top (the register sits back-right). */
const ROW_X = till[0] - 0.32;
const ROW_Z = till[2] + 0.2;
const SPACING = 0.2;
const TICKET_H = 0.01;
const CONTACT_Y = TOP + TICKET_H;
const REST: Vec3 = [till[0] - 0.9, TOP + 0.5, ROW_Z];
const LEAD_S = 0.35;
const PUFF = 4;
const PUFF_S = 0.35;

export interface PaymentsProps {
  beat: SceneBeat | null;
  snapshot: SceneSnapshot;
}

function ticketX(index: number, count: number): number {
  return ROW_X + (index - (count - 1) / 2) * SPACING;
}

export function Payments({ beat, snapshot }: PaymentsProps) {
  const runtime = useSceneRuntime();
  const shown = snapshot.payments.slice(-MAX_TICKETS);
  const stampedKey = shown.filter((p) => p.stamped).map((p) => p.id).join("|");

  // Find the ticket stamped since the previous render and remember which beat it belongs to.
  const [mountBeat] = useState(beat?.id ?? null);
  const [prev, setPrev] = useState(stampedKey);
  const [fresh, setFresh] = useState<{ id: string; beatId: string | null } | null>(null);
  if (prev !== stampedKey) {
    const before = new Set(prev.split("|").filter(Boolean));
    const added = stampedKey.split("|").filter((id) => id && !before.has(id));
    const id = added[added.length - 1];
    setFresh(id ? { id, beatId: beat?.id ?? null } : null);
    setPrev(stampedKey);
  }
  // Set once per beat by the stamp at contact (not per frame).
  const [contact, setContact] = useState<string | null>(null);

  // While a payment beat is actively speaking, the bubble carries the same sentence and the two
  // overlays overlap, so the card steps aside for the beat's duration plus a short tail. Once the
  // moment passes — including when the queue empties and the last beat is retained — the ticket
  // details come back: they are the persistent state viewers need.
  const [speechDone, setSpeechDone] = useState<string | null>(null);
  useEffect(() => {
    if (beat?.kind !== "payment" || speechDone === beat.id) return;
    const t = setTimeout(() => setSpeechDone(beat.id), SCENE_BEAT_MS.payment + 800);
    return () => clearTimeout(t);
  }, [beat?.id, beat?.kind, speechDone]);
  const speechHidesCard = beat?.kind === "payment" && speechDone !== beat.id;

  const pressing =
    !runtime.reducedMotion &&
    beat?.kind === "payment" &&
    beat.id !== mountBeat &&
    fresh !== null &&
    fresh.beatId === beat.id;
  const targetIndex = pressing ? shown.findIndex((p) => p.id === fresh.id) : -1;
  const pendingId = pressing && contact !== beat.id ? fresh.id : null;

  return (
    <group>
      {shown.map((payment, i) => (
        <Ticket
          key={payment.id}
          position={[ticketX(i, shown.length), TOP + TICKET_H / 2, ROW_Z - (i % 2) * 0.03]}
          yaw={(i % 2 === 0 ? -1 : 1) * 0.08}
          stamped={payment.stamped && payment.id !== pendingId}
        />
      ))}
      {/* While a payment beat is speaking, the card hides: the speech bubble carries the
          same sentence and the two overlays would overlap. Otherwise it sits clear-left of the till. */}
      {shown.length > 0 && !speechHidesCard && (
        <Tag position={[ROW_X - 1.15, TOP + 0.5, ROW_Z + 0.55]}>
          <div className={styles.poll}>
            {shown.map((payment) => {
              const paid = payment.stamped && payment.id !== pendingId;
              return (
                <div key={payment.id} className={styles.ticket}>
                  <span>{payment.label}</span>
                  {payment.mock ? (
                    <span className={styles.demo}>{payment.statusLabel}</span>
                  ) : paid ? (
                    <span className={styles.stamp}>Paid</span>
                  ) : (
                    <span className={styles.requested}>Requested</span>
                  )}
                </div>
              );
            })}
          </div>
        </Tag>
      )}
      <Stamp
        beatId={beat?.id ?? null}
        target={targetIndex >= 0 ? ticketX(targetIndex, shown.length) : null}
        onContact={() => {
          if (beat) setContact(beat.id);
        }}
      />
    </group>
  );
}

function Ticket({ position, yaw, stamped }: { position: Vec3; yaw: number; stamped: boolean }) {
  return (
    <group position={position} rotation={[0, yaw, 0]}>
      <mesh geometry={GEO.box} material={MAT.snow} scale={[0.18, TICKET_H, 0.26]} />
      <mesh geometry={GEO.box} material={MAT.line} position={[0, TICKET_H / 2 + 0.001, -0.08]} scale={[0.13, 0.002, 0.016]} />
      {stamped && (
        <mesh geometry={GEO.box} material={MAT.red} position={[0, TICKET_H / 2 + 0.002, 0.03]} rotation={[0, 0.2, 0]} scale={[0.09, 0.003, 0.09]} />
      )}
    </group>
  );
}

/** The red stamp. Hovers beside the row; with a target it moves over it and presses once. */
function Stamp({ beatId, target, onContact }: { beatId: string | null; target: number | null; onContact: () => void }) {
  const runtime = useSceneRuntime();
  const root = useRef<Group>(null);
  const head = useRef<Group>(null);
  const puff = useRef<Group>(null);
  const timer = useBeatTimer(beatId);
  const contacted = useRef<string | null>(null);
  const puffAge = useRef(PUFF_S);
  const time = useRef(0);

  useFrame((_, rawDelta) => {
    const g = root.current;
    const h = head.current;
    if (!g || !h) return;
    const delta = clampDelta(rawDelta);
    time.current += delta;
    const e = timer.current - LEAD_S;
    const active = target !== null && e < STAMP_TOTAL_S + 0.2;
    const x = active ? target : REST[0];
    const z = active ? ROW_Z : REST[2];

    if (runtime.reducedMotion) {
      g.position.set(REST[0], REST[1], REST[2]);
      h.scale.set(1, 1, 1);
    } else {
      g.position.x = damp(g.position.x, x, 14, delta);
      g.position.z = damp(g.position.z, z, 14, delta);
      const press = active && e > 0 ? stampPress(e) : 0;
      const idle = active ? 0 : Math.sin(time.current * 1.8) * 0.02;
      g.position.y = REST[1] + idle + (CONTACT_Y - REST[1]) * press;
      // Squash only near contact, back to exactly 1 at rest.
      const [xz, y] = squash(press > 0.85 ? (press - 0.85) / 0.15 : 0, 0.3);
      h.scale.set(xz, y, xz);
      // Contact by elapsed time, so a slow frame that skips the 60 ms hold still lands the stamp.
      if (target !== null && e >= STAMP_DOWN_S && beatId && contacted.current !== beatId) {
        contacted.current = beatId;
        puffAge.current = 0;
        onContact();
      }
    }

    const p = puff.current;
    if (p) {
      puffAge.current += delta;
      const t = puffAge.current / PUFF_S;
      p.visible = t < 1;
      if (p.visible) {
        p.position.set(g.position.x, CONTACT_Y, g.position.z);
        const spread = easeOutCubic(t) * 0.18;
        p.children.forEach((child, i) => {
          const a = (i / PUFF) * Math.PI * 2 + 0.4;
          child.position.set(Math.cos(a) * spread, 0.02 + spread * 0.3, Math.sin(a) * spread);
          child.scale.setScalar(0.022 * (1 - t));
        });
      }
    }
  });

  return (
    <group>
      <group ref={root} position={REST}>
        {/* Origin sits at the bottom of the head so contact lands exactly on the ticket. */}
        <group ref={head}>
          <mesh geometry={GEO.puck} material={MAT.redDeep} position={[0, 0.025, 0]} scale={[0.09, 0.05, 0.09]} />
        </group>
        <mesh geometry={GEO.cylinder} material={MAT.ink} position={[0, 0.12, 0]} scale={[0.025, 0.14, 0.025]} />
        <mesh geometry={GEO.sphere} material={MAT.red} position={[0, 0.22, 0]} scale={0.05} />
      </group>
      <group ref={puff} visible={false}>
        {Array.from({ length: PUFF }, (_, i) => (
          <mesh key={i} geometry={GEO.sphereLow} material={MAT.redDeep} scale={0} />
        ))}
      </group>
    </group>
  );
}
