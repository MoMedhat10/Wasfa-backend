/**
 * LEVEL 1 — unit tests for the zod schemas that guard register and login.
 *
 * schema.safeParse(input) never throws. It returns
 *   { success: true,  data }   when the input is valid
 *   { success: false, error }  when it isn't (error.issues lists what went wrong)
 *
 * Tip: start from one valid body and change ONE field per test, so each test
 * checks exactly one rule.
 */
import { describe, it, expect } from "vitest";
import { registerSchema, loginSchema } from "@modules/auth/auth.validation";

const validRegister = {
    username: "mo_medhat",
    email: "mo@example.com",
    password: "Passw0rd!",
};

describe("registerSchema", () => {
    // ✅ Worked example
    it("accepts a valid body", () => {
        const result = registerSchema.safeParse(validRegister);
        expect(result.success).toBe(true);
    });

    it.todo("rejects a password shorter than 8 characters");
    it.todo("rejects a password with no special character");
    it.todo("rejects a username with a space in it");
    it.todo("rejects a 21-character username");
    it.todo("rejects an invalid email");

    // 🔎 Discovery exercise: decide what SHOULD happen, write the test, and see if the code agrees.
    it.todo("an email with spaces around it, like '  mo@example.com  ' — accepted (and trimmed) or rejected?");
});

describe("loginSchema", () => {
    it.todo("accepts a valid email and password");
    it.todo("does NOT trim the password (a leading space is kept as typed)");
});
