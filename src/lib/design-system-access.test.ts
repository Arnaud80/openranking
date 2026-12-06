import {describe, expect, it} from "vitest";
import {designSystemLocal} from "./design-system-access";

describe("accès au catalogue interne", () => {
  it("autorise uniquement la stack locale explicite", () => {
    expect(designSystemLocal({NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1:54321"})).toBe(true);
    expect(designSystemLocal({NEXT_PUBLIC_SUPABASE_URL:"http://localhost:54321",VERCEL_ENV:"development"})).toBe(true);
    expect(designSystemLocal({})).toBe(false);
    expect(designSystemLocal({NEXT_PUBLIC_SUPABASE_URL:"https://example.supabase.co"})).toBe(false);
  });
  it.each(["production", "preview"])("refuse Vercel %s même avec une URL locale", VERCEL_ENV => {
    expect(designSystemLocal({VERCEL_ENV,NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1:54321"})).toBe(false);
  });
  it("refuse tout autre environnement Vercel", () => {
    expect(designSystemLocal({VERCEL:"1",VERCEL_ENV:"development",NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1:54321"})).toBe(false);
  });
});
