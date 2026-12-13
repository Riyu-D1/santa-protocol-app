import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { buildSantaVCard, escapeVCardText } from "./vcard";

const lineNumber = "+447700900123";

afterEach(() => {
  vi.unstubAllEnvs();
});

function stubContactEnv(): void {
  vi.stubEnv("LINQ_FROM_NUMBER", lineNumber);
  vi.stubEnv("NEXT_PUBLIC_JOIN_NUMBER", "+447700900999");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://santa.example");
}

describe("GET /api/contact.vcf", () => {
  it("returns a valid vCard 3.0 with the Santa line number", async () => {
    stubContactEnv();
    const response = await GET();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/vcard");
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="santa.vcf"');

    const body = await response.text();
    expect(body.startsWith("BEGIN:VCARD\r\n")).toBe(true);
    expect(body).toContain("VERSION:3.0\r\n");
    expect(body).toContain("N:;Santa;;;\r\n");
    expect(body).toContain("FN:Santa\r\n");
    expect(body).toContain("ORG:Santa Protocol\r\n");
    expect(body).toContain("TEL;TYPE=CELL,VOICE:+447700900999\r\n");
    expect(body).toContain("URL:https://santa.example/\r\n");
    expect(body.endsWith("END:VCARD\r\n")).toBe(true);
    expect(body.replaceAll("\r\n", "")).not.toMatch(/[\r\n]/);

    for (const line of body.slice(0, -2).split("\r\n")) {
      expect(Buffer.byteLength(line, "utf8")).toBeLessThanOrEqual(75);
    }
  });

  it("serialises URL as a URI value rather than escaped text", async () => {
    vi.stubEnv("MESSAGING_PROVIDER", "linq");
    vi.stubEnv("LINQ_FROM_NUMBER", lineNumber);
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://santa.example/a,b;c?x=1,2;3");

    const response = await GET();
    const body = await response.text();
    expect(response.status).toBe(200);
    expect(body).toContain("URL:https://santa.example/a,b;c?x=1,2;3\r\n");
    expect(body).not.toContain("a\\,b\\;c");
  });

  it("uses the public join number as a fallback and never leaks secret values", async () => {
    vi.stubEnv("MESSAGING_PROVIDER", "linq");
    vi.stubEnv("LINQ_FROM_NUMBER", "not-a-phone");
    vi.stubEnv("NEXT_PUBLIC_JOIN_NUMBER", "+447700900999");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://santa.example");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-secret-value");
    vi.stubEnv("LINQ_API_KEY", "linq-secret-value");

    const response = await GET();
    const body = await response.text();
    expect(response.status).toBe(200);
    expect(body).toContain("TEL;TYPE=CELL,VOICE:+447700900999\r\n");
    expect(body).not.toContain("service-role-secret-value");
    expect(body).not.toContain("linq-secret-value");
  });

  it("returns 503 rather than inventing a phone number", async () => {
    vi.stubEnv("LINQ_FROM_NUMBER", "");
    vi.stubEnv("NEXT_PUBLIC_JOIN_NUMBER", "");
    vi.stubEnv("MESSAGING_PROVIDER", "linq");
    const response = await GET();
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ error: "santa_line_not_configured" });
  });
});

describe("buildSantaVCard", () => {
  it("embeds and folds a base64 photo without changing the logical line", () => {
    const photoData = Buffer.alloc(160, 65);
    const body = buildSantaVCard({
      phone: lineNumber,
      photo: { data: photoData, type: "JPEG" }
    });
    const unfolded = body.replace(/\r\n /g, "");
    const photoLine = unfolded.split("\r\n").find((line) => line.startsWith("PHOTO;"));

    expect(photoLine).toBe(`PHOTO;ENCODING=b;TYPE=JPEG:${photoData.toString("base64")}`);
    expect(Buffer.from(photoLine!.slice(photoLine!.indexOf(":") + 1), "base64")).toEqual(photoData);
    for (const line of body.slice(0, -2).split("\r\n")) {
      expect(Buffer.byteLength(line, "utf8")).toBeLessThanOrEqual(75);
    }
  });

  it("escapes vCard text values", () => {
    expect(escapeVCardText("a,b;c\\d\ne")).toBe("a\\,b\\;c\\\\d\\ne");
  });
});
