import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { canJoinGame, readInviteGame } from "./invite-data";

export const alt = "Join a Secret Santa game with Santa Protocol.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const dynamic = "force-dynamic";

let fontPromise: Promise<ArrayBuffer> | null = null;

function readDisplayFont(): Promise<ArrayBuffer> {
  fontPromise ??= readFile(join(process.cwd(), "app/(site)/fonts/Fraunces-600.woff")).then((file) =>
    file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer
  );
  return fontPromise;
}

export default async function InviteOpenGraphImage({
  params
}: {
  params: Promise<{ code: string }>;
}) {
  const { code: routeCode } = await params;
  const result = await readInviteGame(routeCode);
  let command = "JOIN SANTA";
  if (result.status === "found") {
    if (canJoinGame(result.game.state)) command = `JOIN ${result.game.code}`;
    else if (result.game.state === "DRAFT") command = "GAME NOT OPEN";
    else command = "JOINING CLOSED";
  }
  const font = await readDisplayFont();

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#F4F2EF",
          color: "#111111",
          padding: "64px"
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div style={{ width: 16, height: 16, borderRadius: 999, backgroundColor: "#C8102E" }} />
          <div style={{ fontFamily: "Fraunces", fontSize: 30, color: "#6B6B6B" }}>SANTA PROTOCOL</div>
        </div>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            border: "1px solid #111111",
            borderRadius: 32,
            backgroundColor: "#FFFFFF",
            padding: "48px 56px"
          }}
        >
          <div style={{ fontFamily: "Fraunces", fontSize: 34, color: "#6B6B6B" }}>YOU ARE INVITED</div>
          <div style={{ display: "flex", fontFamily: "Fraunces", fontSize: 106, lineHeight: 0.95, marginTop: 20 }}>
            {command}
          </div>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ fontFamily: "Fraunces", fontSize: 32, color: "#6B6B6B" }}>TEXT SANTA TO PLAY</div>
          <div style={{ width: 20, height: 20, borderRadius: 999, backgroundColor: "#C8102E" }} />
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [{ name: "Fraunces", data: font, weight: 600, style: "normal" }]
    }
  );
}
