import { randomBytes, timingSafeEqual } from "node:crypto";
import type { TokenDAL } from "../dal/token-dal.js";
import type { Tx } from "../db/connection.js";
import { hashToken } from "../lib/crypto.js";
import { unauthorized } from "../lib/errors.js";

type Deps = { tokenDAL: TokenDAL; adminToken: string };

export const authServiceFactory = ({ tokenDAL, adminToken }: Deps) => {
  const adminHash = hashToken(adminToken);

  return {
    checkAdmin(token: string) {
      if (!timingSafeEqual(hashToken(token), adminHash)) {
        throw unauthorized("This call needs the admin token");
      }
    },

    // Returns the project that the token belongs to.
    async checkProjectToken(token: string): Promise<string> {
      const projectId = await tokenDAL.findProjectId(hashToken(token));
      if (!projectId) throw unauthorized("Unknown project token");
      return projectId;
    },

    // Only the hash is stored, so this return value is the one chance to see the token.
    async issueToken(projectId: string, tx: Tx): Promise<string> {
      const token = `mv_${randomBytes(32).toString("base64url")}`;
      await tokenDAL.create({ projectId, tokenHash: hashToken(token) }, tx);
      return token;
    },
  };
};

export type AuthService = ReturnType<typeof authServiceFactory>;
