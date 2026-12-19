import "server-only";

import { randomInt } from "node:crypto";

/** A one-time password: 12 characters from a set without look-alikes (no 0/O, 1/l/I), cryptographically random. */
export function generateTempPassword(length = 12): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  let pw = "";
  for (let i = 0; i < length; i++) pw += chars[randomInt(chars.length)];
  return pw;
}
