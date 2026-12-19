import { convertFileSrc } from "@tauri-apps/api/core";
import { isDesktop } from "@/services/bridge";

const REMOTE = /^(https?|data|blob):/i;
const WINDOWS_PATH = /^[a-zA-Z]:[\\/]/;

/**
 * Turns a stored local path into something the webview can render. The asset protocol is scoped to
 * the app data folder, which is where imported avatars and artwork live. Remote and inline URLs are
 * passed through unchanged so preview fixtures keep working.
 */
export function localAssetUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  if (REMOTE.test(value)) return value;
  if (!isDesktop) return null;
  if (!WINDOWS_PATH.test(value) && !value.startsWith("\\\\") && !value.startsWith("/")) return null;
  try {
    return convertFileSrc(value);
  } catch {
    return null;
  }
}
