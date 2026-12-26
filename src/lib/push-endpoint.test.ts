import { describe, expect, it } from "vitest";
import { endpointPushValide, normaliserEndpointPush } from "./push-endpoint";

describe("endpoints Web Push", () => {
  it("accepte les fournisseurs utilisés par les navigateurs", () => {
    expect(endpointPushValide("https://fcm.googleapis.com/fcm/send/abc:def")).toBe(true);
    expect(endpointPushValide("https://web.push.apple.com/Qx123")).toBe(true);
    expect(endpointPushValide("https://updates.push.services.mozilla.com/wpush/v2/abc")).toBe(true);
    expect(endpointPushValide("https://csn1.notify.windows.com/w/?token=abc")).toBe(true);
    expect(endpointPushValide("https://android.googleapis.com/gcm/send/abc")).toBe(true);
  });

  it("refuse les cibles arbitraires et les variantes d'URL", () => {
    expect(endpointPushValide("https://example.com/fcm/send/abc")).toBe(false);
    expect(endpointPushValide("http://fcm.googleapis.com/fcm/send/abc")).toBe(false);
    expect(endpointPushValide("https://fcm.googleapis.com.evil.test/fcm/send/abc")).toBe(false);
    expect(endpointPushValide("https://fcm.googleapis.com@evil.test/fcm/send/abc")).toBe(false);
    expect(endpointPushValide("https://fcm.googleapis.com:444/fcm/send/abc")).toBe(false);
    expect(endpointPushValide("https://web.push.apple.com/Qx123#fragment")).toBe(false);
    expect(endpointPushValide("https://notify.windows.com.evil.test/w/")).toBe(false);
    expect(endpointPushValide("https://web.push.apple.com\\@attacker.example:8443/foo")).toBe(false);
    expect(endpointPushValide("https://web.push.apple.com%5c@attacker.example:8443/foo")).toBe(false);
    expect(endpointPushValide("https://web.push.apple.com/foo bar")).toBe(false);
  });

  it("normalise le port HTTPS par défaut et borne la longueur", () => {
    expect(normaliserEndpointPush("https://fcm.googleapis.com:443/fcm/send/abc")).toBe(
      "https://fcm.googleapis.com/fcm/send/abc"
    );
    expect(endpointPushValide(`https://web.push.apple.com/${"a".repeat(2000)}`)).toBe(false);
  });
});
