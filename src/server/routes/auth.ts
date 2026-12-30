import type { FastifyRequest } from "fastify";
import { unauthorized } from "../lib/errors.js";

export const bearerToken = (request: FastifyRequest): string => {
  const [, token] = /^Bearer (\S+)$/i.exec(request.headers.authorization ?? "") ?? [];
  if (!token) throw unauthorized('Send a token in the header "Authorization: Bearer <token>"');
  return token;
};
