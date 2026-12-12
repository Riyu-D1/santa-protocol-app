import { describe, expect, it } from "vitest";
import { GET } from "./route";

describe("GET /api/dashboard/stream", () => {
  it("streams a masked MOCK snapshot", async () => {
    const response = await GET(new Request("http://localhost/api/dashboard/stream?game=MOCK&moment=block"));
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    const reader = response.body?.getReader();
    expect(reader).toBeTruthy();
    const { value } = await reader!.read();
    const text = new TextDecoder().decode(value);
    expect(text).toContain("G1");
    expect(text).not.toContain("+447700900111");
    await reader!.cancel();
  });
});
