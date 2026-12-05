/**
 * Motion tiers (plan: "Animation and 3D architecture").
 * reduced — prefers-reduced-motion or Save-Data: no load choreography, no parallax.
 * lite    — touch phones and low-memory devices: light reveals, no WebGL.
 * full    — capable desktops and tablets.
 */
export type MotionTier = "reduced" | "lite" | "full";

interface NavigatorHints {
  connection?: { saveData?: boolean };
  deviceMemory?: number;
}

export function detectMotionTier(win: Window = window): MotionTier {
  const nav = win.navigator as Navigator & NavigatorHints;
  if (win.matchMedia("(prefers-reduced-motion: reduce)").matches) return "reduced";
  if (nav.connection?.saveData) return "reduced";
  const coarse = win.matchMedia("(pointer: coarse)").matches;
  const narrow = win.matchMedia("(max-width: 767px)").matches;
  const lowMemory = typeof nav.deviceMemory === "number" && nav.deviceMemory <= 4;
  if ((coarse && narrow) || lowMemory) return "lite";
  return "full";
}

/** Inline, pre-hydration script: marks <html> so reveal targets start hidden. */
export const MOTION_BOOT_SCRIPT = `(()=>{try{var d=document.documentElement;var m=window.matchMedia('(prefers-reduced-motion: reduce)').matches;var s=navigator.connection&&navigator.connection.saveData;if(!m&&!s){d.classList.add('motion-ok');setTimeout(function(){d.classList.remove('motion-ok')},2500);}}catch(e){}})();`;
