import { describe, expect, it } from "vitest";
import { decrypt, DecryptionError, encrypt, generateKey } from "../src/server/lib/crypto.js";

const key = generateKey();
const secret = Buffer.from("postgres://user:pässword@db 🔑");

describe("encryption", () => {
  it("gives back what was encrypted, including an empty value", () => {
    expect(decrypt(encrypt(secret, key), key)).toEqual(secret);
    expect(decrypt(encrypt(Buffer.alloc(0), key), key)).toEqual(Buffer.alloc(0));
  });

  it("uses a new 12-byte IV every time", () => {
    const results = Array.from({ length: 1000 }, () => encrypt(secret, key));
    expect(results[0]!.iv).toHaveLength(12);
    expect(new Set(results.map((r) => r.iv.toString("hex"))).size).toBe(1000);
  });

  it.each(["ciphertext", "iv", "authTag"] as const)("rejects any changed byte in %s", (part) => {
    const good = encrypt(secret, key);
    for (let i = 0; i < good[part].length; i++) {
      const changed = Buffer.from(good[part]);
      changed[i]! ^= 1;
      expect(() => decrypt({ ...good, [part]: changed }, key)).toThrow(DecryptionError);
    }
  });

  it("rejects a shortened auth tag", () => {
    const good = encrypt(secret, key);
    expect(() => decrypt({ ...good, authTag: good.authTag.subarray(0, 4) }, key)).toThrow(
      DecryptionError,
    );
  });

  it("rejects the wrong key", () => {
    expect(() => decrypt(encrypt(secret, key), generateKey())).toThrow(DecryptionError);
  });
});
