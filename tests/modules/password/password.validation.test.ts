/**
 * The password rule shared by register and reset, and the two password-route schemas.
 */
import { describe, it, expect, test } from "vitest";
import { strongPassword, emailSchema, newPasswordSchema } from "@modules/password/password.validation";

const STRENGTH_MESSAGE =
    "Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character";

describe("strongPassword", () => {
    test.each([
        ["starts with a letter", "Passw0rd!"],
        ["starts with a special character", "!Passw0rd"],
        ["starts with a character outside @$!%*?&", "#Passw0rd!"],
        ["contains a space", "Pass w0rd!"],
        ["is long", "Correct-Horse-Battery-Stapl3!"],
    ])("accepts a strong password that %s", (_why, password) => {
        expect(strongPassword.safeParse(password).success).toBe(true);
    });

    it("rejects a 7-character password, even a strong one", () => {
        const result = strongPassword.safeParse("Pa0!wrd");

        expect(result.error?.issues.map((i) => i.message)).toContain("Password must be at least 8 characters long");
    });

    test.each([
        ["no uppercase letter", "passw0rd!"],
        ["no lowercase letter", "PASSW0RD!"],
        ["no number", "Password!"],
        ["no special character", "Passw0rdd"],
        ["only a special character outside @$!%*?&", "Passw0rd#"],
    ])("rejects a password with %s", (_why, password) => {
        const result = strongPassword.safeParse(password);

        expect(result.error?.issues.map((i) => i.message)).toContain(STRENGTH_MESSAGE);
    });

    it("keeps the password exactly as typed (no trimming)", () => {
        expect(strongPassword.parse(" Passw0rd! ")).toBe(" Passw0rd! ");
    });
});

describe("newPasswordSchema", () => {
    it("accepts { password } with a strong password", () => {
        expect(newPasswordSchema.safeParse({ password: "Passw0rd!" }).success).toBe(true);
    });

    it("rejects a weak password", () => {
        expect(newPasswordSchema.safeParse({ password: "password" }).success).toBe(false);
    });

    it("rejects a missing password", () => {
        expect(newPasswordSchema.safeParse({}).success).toBe(false);
    });
});

describe("emailSchema", () => {
    it("trims and lowercases the email, like register and login", () => {
        const result = emailSchema.safeParse({ email: "  Mo@Example.com " });

        expect(result.success).toBe(true);
        expect(result.data?.email).toBe("mo@example.com");
    });

    it("rejects an invalid email", () => {
        const result = emailSchema.safeParse({ email: "not-an-email" });

        expect(result.error?.issues[0].message).toBe("Invalid email address");
    });
});
