import { useEffect, useState } from "react";
import { useAppStore } from "@/store/app";

function hexToHsl(hex: string): [number, number, number] | null {
  const value = hex.trim().replace("#", "");
  const normalized =
    value.length === 3
      ? value
          .split("")
          .map((part) => part + part)
          .join("")
      : value;
  if (!/^[0-9a-f]{6}$/i.test(normalized)) return null;
  const red = parseInt(normalized.slice(0, 2), 16) / 255;
  const green = parseInt(normalized.slice(2, 4), 16) / 255;
  const blue = parseInt(normalized.slice(4, 6), 16) / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const lightness = (max + min) / 2;
  const delta = max - min;
  if (delta === 0) return [0, 0, Math.round(lightness * 100)];
  const saturation = delta / (1 - Math.abs(2 * lightness - 1));
  let hue: number;
  if (max === red) hue = ((green - blue) / delta) % 6;
  else if (max === green) hue = (blue - red) / delta + 2;
  else hue = (red - green) / delta + 4;
  hue = (hue * 60 + 360) % 360;
  return [Math.round(hue), Math.round(saturation * 100), Math.round(lightness * 100)];
}

export function useAppearance() {
  const appearance = useAppStore((state) => state.snapshot.settings.appearance);
  const [systemDark, setSystemDark] = useState(() =>
    typeof window === "undefined"
      ? true
      : window.matchMedia("(prefers-color-scheme: dark)").matches,
  );

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  const resolved =
    appearance.theme === "system" ? (systemDark ? "dark" : "light") : appearance.theme;

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("light", resolved === "light");
    root.classList.toggle("dark", resolved === "dark");
    root.classList.toggle("reduce-motion", appearance.reduceMotion);
    root.dataset.density = appearance.density;
    root.style.colorScheme = resolved;

    const accent = hexToHsl(appearance.accent);
    if (accent) {
      const [hue, saturation, lightness] = accent;
      const adjustedLightness = resolved === "light" ? Math.min(lightness, 58) : lightness;
      root.style.setProperty("--accent", `${hue} ${saturation}% ${adjustedLightness}%`);
      root.style.setProperty("--ring", `${hue} ${saturation}% ${adjustedLightness}%`);
      const strongLightness =
        resolved === "light"
          ? Math.max(26, Math.round(adjustedLightness * 0.64))
          : Math.max(42, adjustedLightness - 10);
      root.style.setProperty("--accent-strong", `${hue} ${saturation}% ${strongLightness}%`);
      root.style.setProperty(
        "--accent-soft",
        `${hue} ${Math.max(24, Math.round(saturation * 0.45))}% ${resolved === "light" ? 93 : 22}%`,
      );
    } else {
      root.style.removeProperty("--accent");
      root.style.removeProperty("--ring");
      root.style.removeProperty("--accent-strong");
      root.style.removeProperty("--accent-soft");
    }
  }, [appearance.accent, appearance.density, appearance.reduceMotion, resolved]);

  return { resolved, systemDark };
}
