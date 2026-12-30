import { timingSafeEqual } from "node:crypto";
import type { Scope } from "../dal/scope.js";
import type { Access, Token, TokenDAL } from "../dal/token-dal.js";
import { hashToken } from "../lib/crypto.js";
import { forbidden, unauthorized } from "../lib/errors.js";

type Deps = { tokenDAL: TokenDAL; adminToken: string };

// Who is asking, and which part of the project they may touch.
export type Actor = Scope & { token: Token };

// Each level can also do everything before it.
const LEVELS: Access[] = ["read", "write", "owner"];

export const authServiceFactory = ({ tokenDAL, adminToken }: Deps) => {
  const adminHash = hashToken(adminToken);

  return {
    checkAdmin(token: string) {
      if (!timingSafeEqual(hashToken(token), adminHash)) {
        throw unauthorized("This call needs the admin token");
      }
    },

    // 401: we don't know this token. 403: we know it, but it may not do this.
    async authorize(rawToken: string, needed: Access): Promise<Actor> {
      const token = await tokenDAL.findByHash(hashToken(rawToken));
      if (!token) throw unauthorized("Unknown or cancelled project token");
      if (LEVELS.indexOf(token.access) < LEVELS.indexOf(needed)) {
        throw forbidden(`This needs a token with ${needed} access. Yours has ${token.access}.`);
      }
      return { projectId: token.project_id, environmentId: token.environment_id, token };
    },
  };
};

export type AuthService = ReturnType<typeof authServiceFactory>;
