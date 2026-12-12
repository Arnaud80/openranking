import { afterEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";

vi.mock("@/lib/batch", () => ({ runAllBatches: vi.fn(async () => ({ resultats: [] })) }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("journalise la version Node uniquement pour le cron autorisé en production", async () => {
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("CRON_SECRET", "test");
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  const url = "http://localhost/api/cron";
  expect((await GET(new NextRequest(url))).status).toBe(401);
  expect(log).not.toHaveBeenCalled();
  const response = await GET(new NextRequest(url, { headers: { authorization: "Bearer test" } }));
  expect(log).toHaveBeenCalledWith("[cron] Node.js", process.version);
  expect(await response.json()).toEqual({ ok: true, dryRun: false, resultats: [] });
});
