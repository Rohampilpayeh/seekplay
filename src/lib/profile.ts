const PIN_ITERATIONS = 150_000;
const PIN_BYTES = 32;
const SALT_BYTES = 16;
const UNLOCK_KEY = "seekplay.profileUnlocked";

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

export function newPinSalt(): string {
  const salt = new Uint8Array(SALT_BYTES);
  crypto.getRandomValues(salt);
  return toBase64(salt);
}

export async function hashPin(pin: string, salt: string): Promise<string> {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pin),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: fromBase64(salt),
      iterations: PIN_ITERATIONS,
      hash: "SHA-256",
    },
    material,
    PIN_BYTES * 8,
  );
  return toBase64(new Uint8Array(bits));
}

export async function createPinRecord(pin: string): Promise<{ pinHash: string; pinSalt: string }> {
  const pinSalt = newPinSalt();
  return { pinSalt, pinHash: await hashPin(pin, pinSalt) };
}

export function markProfileUnlocked() {
  sessionStorage.setItem(UNLOCK_KEY, "1");
}

export function isProfileUnlocked(): boolean {
  return sessionStorage.getItem(UNLOCK_KEY) === "1";
}

export function lockProfile() {
  sessionStorage.removeItem(UNLOCK_KEY);
}
