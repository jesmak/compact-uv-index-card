import { describe, expect, it } from "vitest";

import { isTappable } from "../src/actions";

describe("isTappable", () => {
    it("takes a tap by default, and a hold or a double tap while the tap does nothing", () => {
        expect(isTappable({})).toBe(true);
        expect(isTappable({ tap_action: { action: "none" } })).toBe(false);
        expect(isTappable({ tap_action: { action: "none" }, hold_action: { action: "more-info" } })).toBe(true);
        expect(isTappable({ tap_action: { action: "none" }, double_tap_action: { action: "toggle" } })).toBe(true);
        expect(isTappable({ tap_action: { action: "none" }, hold_action: { action: "none" } })).toBe(false);
    });
});
