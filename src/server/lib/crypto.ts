import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;

export type Encrypted = { ciphertext: Buffer; iv: Buffer; authTag: Buffer };

export class DecryptionError extends Error {
  constructor() {
    super("Could not decrypt: the data was changed or the key is wrong");
  }
}

export const generateKey = () => randomBytes(KEY_BYTES);

export const encrypt = (plaintext: Buffer, key: Buffer): Encrypted => {
  // A new IV every time. Reusing one with the same key breaks GCM.
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return { ciphertext, iv, authTag: cipher.getAuthTag() };
};

export const decrypt = ({ ciphertext, iv, authTag }: Encrypted, key: Buffer): Buffer => {
  try {
    const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
    decipher.setAuthTag(authTag);
    // final() throws if the auth tag doesn't match.
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new DecryptionError();
  }
};

// A plain hash is enough for tokens: they are 32 random bytes, so unlike
// passwords they can't be guessed and don't need a slow hash.
export const hashToken = (token: string) => createHash("sha256").update(token).digest();
