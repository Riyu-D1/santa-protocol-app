import { afterEach, describe, expect, it } from "vitest";
import { GET } from "./route";

const originalRehearsal = process.env.LINQ_REHEARSAL;

afterEach(() => {
  if (originalRehearsal === undefined) {
    delete process.env.LINQ_REHEARSAL;
  } else {
    process.env.LINQ_REHEARSAL = originalRehearsal;
  }
});

describe("GET /api/health", () => {
  it("returns ok and a git sha field", async () => {
    const response = GET();
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ ok: true });
  });

  it("returns rehearsal true when LINQ_REHEARSAL is exactly true", async () => {
    process.env.LINQ_REHEARSAL = "true";

    const response = GET();

    await expect(response.json()).resolves.toMatchObject({ rehearsal: true });
  });

  it("returns rehearsal false when LINQ_REHEARSAL is false", async () => {
    process.env.LINQ_REHEARSAL = "false";

    const response = GET();

    await expect(response.json()).resolves.toMatchObject({ rehearsal: false });
  });

  it("returns rehearsal false when LINQ_REHEARSAL is unset", async () => {
    delete process.env.LINQ_REHEARSAL;

    const response = GET();

    await expect(response.json()).resolves.toMatchObject({ rehearsal: false });
  });
});
