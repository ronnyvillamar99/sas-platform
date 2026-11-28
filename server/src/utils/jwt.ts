import crypto from "crypto";
import jwt, { type SignOptions } from "jsonwebtoken";
import { env } from "../config/env";

export interface JwtUser {
  id: string;
  email: string;
  name: string;
  role: "admin" | "operator";
}

export type AuthenticatedUser = JwtUser & { iat: number; exp: number };

/** Sign a short-lived access token (15 min by default). */
export function signAccessToken(user: JwtUser): string {
  return jwt.sign(user, env.jwt.accessSecret, {
    expiresIn: env.jwt.accessTtl as SignOptions["expiresIn"],
  });
}

/** Sign a refresh token; the `jti` claim identifies it for revocation. */
export function signRefreshToken(user: JwtUser): { token: string; jti: string } {
  const jti = crypto.randomUUID();
  const token = jwt.sign({ ...user, jti }, env.jwt.refreshSecret, {
    expiresIn: env.jwt.refreshTtl as SignOptions["expiresIn"],
  });
  return { token, jti };
}

export function verifyAccessToken(token: string): AuthenticatedUser {
  return jwt.verify(token, env.jwt.accessSecret) as AuthenticatedUser;
}

export type VerifiedRefreshToken = AuthenticatedUser & { jti: string };

export function verifyRefreshToken(token: string): VerifiedRefreshToken {
  return jwt.verify(token, env.jwt.refreshSecret) as VerifiedRefreshToken;
}
