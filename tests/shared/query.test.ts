/**
 * Helpers that turn query-string values (anything a client can type in a URL) into safe
 * MongoDB filters and pagination.
 */
import { describe, it, expect, test } from "vitest";
import { containsText, pagination } from "@shared/utils/query";

describe("containsText", () => {
    it("builds a case-insensitive 'contains' filter", () => {
        expect(containsText("koshari")).toEqual({ $regex: "koshari", $options: "i" });
    });

    it("trims the text", () => {
        expect(containsText("  koshari ")).toEqual({ $regex: "koshari", $options: "i" });
    });

    it("escapes regex characters, so they're matched literally", () => {
        const filter = containsText("a.c (1)")!;

        expect(filter.$regex).toBe("a\\.c \\(1\\)");
        expect(new RegExp(filter.$regex, "i").test("abc (1)")).toBe(false); // "." isn't a wildcard
        expect(new RegExp(filter.$regex, "i").test("A.C (1)")).toBe(true);
    });

    test.each([
        ["undefined", undefined],
        ["an empty string", ""],
        ["only spaces", "   "],
        ["an array (?search=a&search=b)", ["a", "b"]],
        ["an object (?search[$ne]=x)", { $ne: "x" }],
    ])("returns undefined (no filter) for %s", (_what, value) => {
        expect(containsText(value)).toBeUndefined();
    });
});

describe("pagination", () => {
    it("reads page and limit and computes how many to skip", () => {
        expect(pagination({ page: "3", limit: "20" })).toEqual({ page: 3, limit: 20, skip: 40 });
    });

    it("defaults to page 1 and the default limit", () => {
        expect(pagination({}, { defaultLimit: 6 })).toEqual({ page: 1, limit: 6, skip: 0 });
    });

    test.each([["0"], ["-2"], ["abc"], ["1.7"]])("turns page=%s into a valid page (≥ 1, whole)", (page) => {
        const { page: result } = pagination({ page });

        expect(Number.isInteger(result)).toBe(true);
        expect(result).toBeGreaterThanOrEqual(1);
    });

    it("caps the limit, so nobody can download the whole collection at once", () => {
        expect(pagination({ limit: "100000" }, { maxLimit: 100 }).limit).toBe(100);
    });

    test.each([["0"], ["-5"], ["abc"]])("uses the default limit for limit=%s", (limit) => {
        expect(pagination({ limit }, { defaultLimit: 10 }).limit).toBe(10);
    });
});
