const E164 = /^\+[1-9]\d{1,14}$/;
const MAX_LINE_OCTETS = 75;

export interface SantaVCardInput {
  phone: string;
  url?: string | null;
  photo?: {
    data: Buffer;
    type: "JPEG" | "PNG";
  } | null;
}

export function escapeVCardText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

export function foldVCardLine(line: string): string[] {
  const folded: string[] = [];
  let current = "";
  let currentOctets = 0;

  for (const char of line) {
    const charOctets = Buffer.byteLength(char, "utf8");
    if (currentOctets + charOctets > MAX_LINE_OCTETS) {
      folded.push(current);
      current = ` ${char}`;
      currentOctets = 1 + charOctets;
    } else {
      current += char;
      currentOctets += charOctets;
    }
  }

  folded.push(current);
  return folded;
}

export function serialiseVCardLines(lines: string[]): string {
  return `${lines.flatMap((line) => foldVCardLine(line)).join("\r\n")}\r\n`;
}

export function buildSantaVCard(input: SantaVCardInput): string {
  if (!E164.test(input.phone)) throw new Error("Santa line number is not valid E.164");

  const lines = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    "N:;Santa;;;",
    "FN:Santa",
    "ORG:Santa Protocol",
    `TEL;TYPE=CELL,VOICE:${input.phone}`
  ];

  if (input.url) lines.push(`URL:${escapeVCardText(input.url)}`);
  if (input.photo) {
    lines.push(`PHOTO;ENCODING=b;TYPE=${input.photo.type}:${input.photo.data.toString("base64")}`);
  }
  lines.push("END:VCARD");

  return serialiseVCardLines(lines);
}
