import { SignJWT, jwtVerify } from "jose";
import { env } from "../config/env.js";
const secret = new TextEncoder().encode(env.JWT_SECRET);

export type AuthTokenPayload = {
  userId: string;
  role: "FAN" | "ADMIN";
};

export async function createAccessToken(
  payload: AuthTokenPayload,
): Promise<string> {
  return new SignJWT({
    role: payload.role,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.userId)
    .setIssuedAt()
    .setExpirationTime(env.JWT_EXPIRES_IN)
    .sign(secret);
}

export async function verifyAccessToken(
  token: string,
): Promise<AuthTokenPayload> {
  const { payload } = await jwtVerify(token, secret, {
    algorithms: ["HS256"],
  });

  if (
    typeof payload.sub !== "string" ||
    (payload.role !== "FAN" && payload.role !== "ADMIN")
  ) {
    throw new Error("Invalid authentication token");
  }

  return {
    userId: payload.sub,
    role: payload.role,
  };
}