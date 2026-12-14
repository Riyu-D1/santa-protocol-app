import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

export const alt = "Santa Protocol. Secret Santa run by AI elves over text message.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OpenGraphImage() {
  const file = await readFile(join(process.cwd(), "app/(site)/fonts/Fraunces-600.woff"));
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
          backgroundColor: "#F4F2EF",
          color: "#111111",
          padding: "72px"
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div style={{ width: 16, height: 16, borderRadius: 999, backgroundColor: "#C8102E" }} />
          <div style={{ fontFamily: "Fraunces", fontSize: 28, color: "#6B6B6B" }}>NORTH POLE TERMINAL</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", fontFamily: "Fraunces", fontSize: 108, lineHeight: 0.95 }}>
          <div>SANTA</div>
          <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
            <div>PROTOCOL</div>
            <div style={{ width: 24, height: 24, borderRadius: 999, backgroundColor: "#C8102E" }} />
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ fontFamily: "Fraunces", fontSize: 32, color: "#111111" }}>NO APP. TEXT JOIN.</div>
          <div style={{ fontFamily: "Fraunces", fontSize: 24, color: "#6B6B6B" }}>
            SECRET SANTA BY AI ELVES OVER TEXT MESSAGE
          </div>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [{ name: "Fraunces", data: font, weight: 600, style: "normal" }]
    }
  );
}
