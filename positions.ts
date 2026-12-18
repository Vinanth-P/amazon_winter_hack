export type Fix = { lat: number; lng: number; accuracy: number; at: number };
const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const decode = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const makeSecret = () =>
  encode(crypto.getRandomValues(new Uint8Array(32)));
const key = (secret: string) =>
  crypto.subtle.importKey("raw", decode(secret), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
const utf = new TextEncoder();
export async function seal(secret: string, id: string, fix: Fix) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const c = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: utf.encode(id) },
    await key(secret),
    utf.encode(JSON.stringify(fix)),
  );
  return encode(new Uint8Array([...iv, ...new Uint8Array(c)]));
}
export async function unseal(
  secret: string,
  id: string,
  data: string,
): Promise<Fix> {
  const raw = decode(data);
  const fix = JSON.parse(
    new TextDecoder().decode(
      await crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: raw.slice(0, 12),
          additionalData: utf.encode(id),
        },
        await key(secret),
        raw.slice(12),
      ),
    ),
  );
  if (
    ![fix.lat, fix.lng, fix.accuracy, fix.at].every(Number.isFinite) ||
    Math.abs(fix.lat) > 90 ||
    Math.abs(fix.lng) > 180
  )
    throw Error("Invalid position");
  return fix;
}
