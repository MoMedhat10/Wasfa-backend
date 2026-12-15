/**
 * Unit tests for the zod schemas that guard register and login.
 * One valid base body, ONE change per test, so each test checks exactly one rule.
 */
import { describe, it, expect, test } from "vitest";
import { registerSchema, loginSchema, googleLoginSchema } from "@modules/auth/auth.validation";

const validRegister = {
    username: "mo_medhat",
    email: "mo@example.com",
    password: "Passw0rd!",
};

/** The messages zod reported, for a body that should be invalid. */
const messagesFor = (body: unknown) => {
    const result = registerSchema.safeParse(body);
    if (result.success) throw new Error("expected the body to be invalid");
    return result.error.issues.map((issue) => issue.message);
};

describe("registerSchema", () => {
    it("accepts a valid body", () => {
        expect(registerSchema.safeParse(validRegister).success).toBe(true);
    });

    describe("password", () => {
        it("rejects a password shorter than 8 characters", () => {
            expect(messagesFor({ ...validRegister, password: "Pa0!" })).toContain(
                "Password must be at least 8 characters long",
            );
        });

        it("accepts a password of exactly 8 characters", () => {
            expect(registerSchema.safeParse({ ...validRegister, password: "Passw0r!" }).success).toBe(true);
        });

        test.each([
            ["no special character", "Passw0rdd"],
            ["no number", "Password!"],
            ["no uppercase letter", "passw0rd!"],
            ["no lowercase letter", "PASSW0RD!"],
        ])("rejects a password with %s", (_rule, password) => {
            expect(messagesFor({ ...validRegister, password })).toContain(
                "Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character",
            );
        });

        it("does not trim the password (it is hashed exactly as typed)", () => {
            const result = registerSchema.safeParse({ ...validRegister, password: "Passw0rd! " });

            expect(result.success).toBe(true);
            expect(result.data?.password).toBe("Passw0rd! ");
        });
    });

    describe("username", () => {
        it("rejects a username with a space in it", () => {
            expect(messagesFor({ ...validRegister, username: "mo medhat" })).toContain(
                "Username can only contain letters, numbers, and underscores",
            );
        });

        it("rejects a 21-character username", () => {
            expect(messagesFor({ ...validRegister, username: "a".repeat(21) })).toContain(
                "Username cannot exceed 20 characters",
            );
        });

        it("accepts a 20-character username", () => {
            expect(registerSchema.safeParse({ ...validRegister, username: "a".repeat(20) }).success).toBe(true);
        });

        it("rejects a 1-character username", () => {
            expect(messagesFor({ ...validRegister, username: "a" })).toContain(
                "Username must be at least 2 characters long",
            );
        });
    });

    describe("email", () => {
        it("rejects an invalid email", () => {
            expect(messagesFor({ ...validRegister, email: "not-an-email" })).toContain("Invalid email address");
        });

        it("accepts an email with spaces around it, and trims them", () => {
            // Spaces sneak in from copy-paste; the address itself is fine.
            const result = registerSchema.safeParse({ ...validRegister, email: "  mo@example.com  " });

            expect(result.success).toBe(true);
            expect(result.data?.email).toBe("mo@example.com");
        });

        it("lowercases the email, so one address is one account whatever its casing", () => {
            const result = registerSchema.safeParse({ ...validRegister, email: "Mo@Example.COM" });

            expect(result.data?.email).toBe("mo@example.com");
        });
    });

    it("removes fields the schema doesn't list (no registering as an admin)", () => {
        const result = registerSchema.safeParse({ ...validRegister, isAdmin: true, isVerified: true });

        expect(result.data).toEqual({ username: "mo_medhat", email: "mo@example.com", password: "Passw0rd!" });
    });
});

describe("loginSchema", () => {
    it("accepts a valid email and password", () => {
        expect(loginSchema.safeParse({ email: "mo@example.com", password: "Passw0rd!" }).success).toBe(true);
    });

    it("does NOT trim the password (a leading space is kept as typed)", () => {
        const result = loginSchema.safeParse({ email: "mo@example.com", password: " Passw0rd!" });

        expect(result.data?.password).toBe(" Passw0rd!");
    });

    it("trims and lowercases the email, like registerSchema", () => {
        const result = loginSchema.safeParse({ email: "  Mo@Example.com ", password: "Passw0rd!" });

        expect(result.success).toBe(true);
        expect(result.data?.email).toBe("mo@example.com");
    });

    it("only checks the password length, not its strength (old passwords must still log in)", () => {
        expect(loginSchema.safeParse({ email: "mo@example.com", password: "weakpassword" }).success).toBe(true);
    });

    it("rejects a password shorter than 8 characters", () => {
        expect(loginSchema.safeParse({ email: "mo@example.com", password: "short" }).success).toBe(false);
    });
});

describe("googleLoginSchema", () => {
    it("accepts a credential", () => {
        expect(googleLoginSchema.safeParse({ credential: "eyJhbGciOi.payload.sig" }).success).toBe(true);
    });

    it.each([{}, { credential: "" }, { credential: "x".repeat(4097) }, { credential: 42 }])("rejects %j", (body) => {
        expect(googleLoginSchema.safeParse(body).success).toBe(false);
    });
});
