import { describe, it, expect } from "vitest";
import { DESKTOP_MIN_WIDTH, getClientDeviceType, isDesktopClient } from "./device";

describe("device detection helpers", () => {
  it("returns desktop when viewport width is at least DESKTOP_MIN_WIDTH and user agent is desktop", () => {
    const desktopUA =
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

    expect(getClientDeviceType(DESKTOP_MIN_WIDTH, desktopUA)).toBe("desktop");
    expect(getClientDeviceType(1280, desktopUA)).toBe("desktop");
    expect(isDesktopClient(1280, desktopUA)).toBe(true);
  });

  it("returns mobile when viewport width is below DESKTOP_MIN_WIDTH", () => {
    const desktopUA =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

    expect(getClientDeviceType(DESKTOP_MIN_WIDTH - 1, desktopUA)).toBe("mobile");
    expect(getClientDeviceType(375, desktopUA)).toBe("mobile");
    expect(isDesktopClient(375, desktopUA)).toBe(false);
  });

  it("returns mobile when user agent is a mobile phone even on wider landscape viewports", () => {
    const iphoneUA =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
    const androidPhoneUA =
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";

    expect(getClientDeviceType(844, iphoneUA)).toBe("mobile");
    expect(isDesktopClient(844, iphoneUA)).toBe(false);
    expect(getClientDeviceType(900, androidPhoneUA)).toBe("mobile");
    expect(isDesktopClient(900, androidPhoneUA)).toBe(false);
  });
});
