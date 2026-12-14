/**
 * The password rule shared by register and reset, and the reset-link email schema.
 * (Started in step 3 because register uses strongPassword; step 4 adds the rest.)
 */
import { describe, it, expect, test } from "vitest";
import { strongPassword, emailSchema } from "@modules/password/password.validation";

describe("strongPassword", () => {
    test.each([
        ["starts with a letter", "Passw0rd!"],
        ["starts with a special character", "!Passw0rd"],
        ["starts with a character outside @$!%*?&", "#Passw0rd!"],
        ["contains a space", "Pass w0rd!"],
    ])("accepts a strong password that %s", (_why, password) => {
        expect(strongPassword.safeParse(password).success).toBe(true);
    });
});

describe("emailSchema", () => {
    it("trims and lowercases the email, like register and login", () => {
        const result = emailSchema.safeParse({ email: "  Mo@Example.com " });

        expect(result.success).toBe(true);
        expect(result.data?.email).toBe("mo@example.com");
    });
});
