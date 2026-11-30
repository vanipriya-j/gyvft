import "server-only";
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from "node:crypto";
export function operationsValueKey(purpose: string) {
  const secret = process.env.SETUP_SECRET?.trim();
  if (!secret || secret.length < 11)
    throw Error("Operations access is not configured.");
  return createHmac("sha256", secret).update(purpose).digest();
}
export function sealOperationsValue(value: string, purpose: string) {
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", operationsValueKey(purpose), iv);
  const ciphertext = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);
  return Buffer.concat([iv, ciphertext, cipher.getAuthTag()]).toString(
    "base64url",
  );
}
export function openOperationsValue(value: string, purpose: string) {
  const bytes = Buffer.from(value, "base64url");
  if (bytes.length < 29) throw Error("Invalid encrypted value.");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    operationsValueKey(purpose),
    bytes.subarray(0, 12),
  );
  decipher.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([
    decipher.update(bytes.subarray(12, -16)),
    decipher.final(),
  ]).toString("utf8");
}
