import { describe, it, expect } from "vitest";
import { ingredientName, isStaple, sanitizeTerms, termPattern } from "@modules/recipes/ingredients";

describe("ingredientName", () => {
    // ✅ Worked example
    it("strips the quantity, unit, notes in brackets and anything after a comma", () => {
        const line = "2 cups basmati rice (rinsed), drained"; // Arrange
        const name = ingredientName(line);                    // Act
        expect(name).toBe("basmati rice");                    // Assert
    });

    it("leaves a line with no quantity alone (but lowercased)", () => {
        const line = "Fresh Parsley"; // capitals, so the test can see the lowercasing
        const name = ingredientName(line);
        expect(name).toBe("fresh parsley");
    });

    it("handles unicode fractions like '½ tsp salt'", () => {
        expect(ingredientName("½ tsp salt")).toBe("salt");
    });

    it("handles ranges like '2-3 cloves garlic'", () => {
        expect(ingredientName("2-3 cloves garlic")).toBe("garlic");
    });
});

describe("isStaple", () => {
    it("is true for a pantry basic like 'salt'", () => {
        expect(isStaple("salt")).toBe(true);
    });

    it("is false for a real ingredient like 'chicken breast'", () => {
        expect(isStaple("chicken breast")).toBe(false);
    });

    it("is true for 'freshly ground black pepper' (filler words don't count)", () => {
        expect(isStaple("freshly ground black pepper")).toBe(true);
    });

    it("is false when there are only filler words and no staple", () => {
        expect(isStaple("freshly ground")).toBe(false);
    });
});

describe("sanitizeTerms", () => {
    it("splits a comma-separated string, trims and lowercases each term", () => {
        expect(sanitizeTerms("  Rice , EGGS,Tomato  ")).toEqual(["rice", "eggs", "tomato"]);
    });

    it("removes duplicates", () => {
        expect(sanitizeTerms("rice, Rice, RICE, eggs")).toEqual(["rice", "eggs"]);
    });

    it("keeps at most `max` terms", () => {
        expect(sanitizeTerms("rice, eggs, tomato, onion", 2)).toEqual(["rice", "eggs"]);
    });

    it("returns an empty array for undefined", () => {
        expect(sanitizeTerms(undefined)).toEqual([]);
    });

    it("accepts an array as well as a string", () => {
        expect(sanitizeTerms([" Rice", "eggs "])).toEqual(["rice", "eggs"]);
    });

    it("drops empty terms and terms longer than 40 characters", () => {
        const tooLong = "a".repeat(41);
        expect(sanitizeTerms(`rice,, ,${tooLong}`)).toEqual(["rice"]);
    });
});

describe("termPattern", () => {
    const matches = (term: string, text: string) => new RegExp(termPattern(term), "i").test(text);

    it("'egg' matches 'eggs'", () => {
        expect(matches("egg", "2 large eggs")).toBe(true);
    });

    it("'rice' does NOT match 'licorice' (whole words only)", () => {
        expect(matches("rice", "licorice")).toBe(false);
    });

    it("'tomatoes' matches the singular 'tomato'", () => {
        expect(matches("tomatoes", "1 tomato, diced")).toBe(true);
    });
});
