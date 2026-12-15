/**
 * Daily limits reset at midnight in Cairo, daylight saving included.
 * Egypt: UTC+2 in winter, UTC+3 from the last Friday of April to the last Thursday of October.
 */
import { describe, it, expect } from "vitest";
import { cairoDay, nextCairoMidnight } from "@shared/utils/cairoDay";

const at = (iso: string) => new Date(iso);

describe("cairoDay", () => {
    it("turns over at 22:00 UTC in winter (UTC+2)", () => {
        expect(cairoDay(at("2026-12-15T21:59:59Z"))).toBe("2026-12-15");
        expect(cairoDay(at("2026-12-15T22:00:00Z"))).toBe("2026-12-16");
    });

    it("turns over at 21:00 UTC in summer (UTC+3)", () => {
        expect(cairoDay(at("2026-07-10T20:59:59Z"))).toBe("2026-07-10");
        expect(cairoDay(at("2026-07-10T21:00:00Z"))).toBe("2026-07-11");
    });

    it("defaults to now", () => {
        expect(cairoDay()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });
});

describe("nextCairoMidnight", () => {
    it("is the next local midnight in winter", () => {
        expect(nextCairoMidnight(at("2026-12-15T10:00:00Z")).toISOString()).toBe("2026-12-15T22:00:00.000Z");
    });

    it("is the next local midnight in summer", () => {
        expect(nextCairoMidnight(at("2026-07-10T10:00:00Z")).toISOString()).toBe("2026-07-10T21:00:00.000Z");
    });

    // Around both daylight-saving switches the instant returned is always the first one of the next day.
    it.each([
        "2026-04-23T12:00:00Z", "2026-04-24T12:00:00Z", "2026-04-25T12:00:00Z",
        "2026-10-28T12:00:00Z", "2026-10-29T12:00:00Z", "2026-10-30T12:00:00Z",
    ])("starts the next day exactly, around a DST switch (%s)", (iso) => {
        const now = at(iso);
        const reset = nextCairoMidnight(now);

        expect(cairoDay(reset)).not.toBe(cairoDay(now));
        expect(cairoDay(new Date(reset.getTime() - 1))).toBe(cairoDay(now));
    });

    it("defaults to now", () => {
        expect(nextCairoMidnight().getTime()).toBeGreaterThan(Date.now());
    });
});
