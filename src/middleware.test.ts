import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";
import type { CookieMethodsServer } from "@supabase/ssr";
import { createServerClient } from "@supabase/ssr";
import { middleware } from "./middleware";

vi.mock("@supabase/ssr", () => ({ createServerClient: vi.fn() }));

afterEach(() => vi.resetAllMocks());

function simulerSession(getUser: (cookies: CookieMethodsServer) => Promise<unknown>) {
  vi.mocked(createServerClient).mockImplementation((_url, _key, options) => ({
    auth: { getUser: () => getUser(options.cookies) },
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: { prenom: null } }) }),
      }),
    }),
  } as unknown as ReturnType<typeof createServerClient>));
}

it.each(["/profile", "/tournois"])("conserve tous les cookies et les en-têtes sur %s", async (path) => {
  simulerSession(async (cookies) => {
    await cookies.setAll!([
      { name: "sb-session", value: "", options: { maxAge: 0 } },
      { name: "sb-session.0", value: "partie1", options: { path: "/" } },
    ], { "Cache-Control": "private, no-store", Pragma: "no-cache" });
    await cookies.setAll!([
      { name: "sb-session.1", value: "partie2", options: { path: "/" } },
    ], {});
    return { data: { user: { id: "joueur" } } };
  });
  const req = new NextRequest("https://example.org" + path, { headers: { cookie: "sb-session=ancien" } });
  const res = await middleware(req);
  expect(req.cookies.has("sb-session")).toBe(false);
  expect(res.cookies.get("sb-session")?.maxAge).toBe(0);
  for (const [i, value] of ["partie1", "partie2"].entries()) {
    expect(req.cookies.get("sb-session." + i)?.value).toBe(value);
    expect(res.cookies.get("sb-session." + i)?.value).toBe(value);
  }
  expect(res.headers.get("cache-control")).toBe("private, no-store");
  expect(res.headers.get("pragma")).toBe("no-cache");
  if (path === "/profile") expect(res.status).toBe(200);
  else expect(res.headers.get("location")).toBe("https://example.org/profile?next=%2Ftournois");
});

it("reste accessible après une erreur de décodage de session", async () => {
  simulerSession(async () => { throw new Error("Invalid UTF-8 sequence"); });
  const res = await middleware(new NextRequest("https://example.org/", {
    headers: { cookie: "sb-session=illisible; theme=clair" },
  }));
  expect(res.status).toBe(200);
  expect(res.cookies.get("sb-session")?.value).toBe("");
  expect(res.cookies.has("theme")).toBe(false);
});
