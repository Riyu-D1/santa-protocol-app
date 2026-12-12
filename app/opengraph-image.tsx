import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

export const alt = "Santa Protocol. Seven agents run your Secret Santa in iMessage.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OpenGraphImage() {
  const file = await readFile(join(process.cwd(), "app/(site)/fonts/Doto-500.ttf"));
  const font = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#0A0A0A",
          color: "#FFFFFF",
          padding: "72px"
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div style={{ width: 16, height: 16, borderRadius: 999, backgroundColor: "#C8102E" }} />
          <div style={{ fontFamily: "Doto", fontSize: 28, color: "#A3A3A3" }}>NORTH POLE TERMINAL</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", fontFamily: "Doto", fontSize: 108, lineHeight: 0.95 }}>
          <div>SANTA</div>
          <div>PROTOCOL</div>
        </div>
        <div style={{ fontSize: 32, color: "#A3A3A3", fontFamily: "sans-serif" }}>
          Seven agents run your Secret Santa in iMessage.
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [{ name: "Doto", data: font, weight: 500, style: "normal" }]
    }
  );
}
