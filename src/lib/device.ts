/**
 * Client device detection utilities (mobile vs desktop).
 */

export type ClientDeviceType = "mobile" | "desktop";

export const DESKTOP_MIN_WIDTH = 768;

const MOBILE_USER_AGENT_REGEX = /Android.*Mobile|webOS|iPhone|iPod|BlackBerry|IEMobile|Opera Mini/i;

/**
 * Checks whether the current client environment is mobile or desktop
 * based on user agent and viewport width.
 * Safe to call during SSR (defaults to "mobile").
 */
export function getClientDeviceType(viewportWidth?: number, userAgent?: string): ClientDeviceType {
  if (typeof window === "undefined" && viewportWidth === undefined) {
    return "mobile";
  }

  const ua =
    userAgent !== undefined
      ? userAgent
      : typeof navigator !== "undefined"
        ? navigator.userAgent
        : "";

  if (MOBILE_USER_AGENT_REGEX.test(ua)) {
    return "mobile";
  }

  const width = viewportWidth !== undefined ? viewportWidth : window.innerWidth;
  return width >= DESKTOP_MIN_WIDTH ? "desktop" : "mobile";
}

/**
 * Convenience helper returning true when the client is on desktop.
 */
export function isDesktopClient(viewportWidth?: number, userAgent?: string): boolean {
  return getClientDeviceType(viewportWidth, userAgent) === "desktop";
}
