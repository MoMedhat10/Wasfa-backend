import { z } from "zod";
import { strongPassword } from "@modules/password/password.validation";


export const registerSchema = z.object({
    username: z.string()
        .min(2, "Username must be at least 2 characters long")
        .max(20, "Username cannot exceed 20 characters")
        .regex(/^[a-zA-Z0-9_]+$/, "Username can only contain letters, numbers, and underscores")
        .trim(),

    // Trimmed and lowercased BEFORE the format check: one address is one account,
    // whatever spaces or capitals come with it.
    email: z.string()
        .trim()
        .toLowerCase()
        .email("Invalid email address"),

    password: strongPassword,
});


export const loginSchema = z.object({
    email: z.string().trim().toLowerCase().email("Invalid email address"),
    // No .trim(): compared against the hash as typed.
    password: z.string().min(8, "Password must be at least 8 characters long"),
})


/** The ID token (JWT) Google Identity Services hands the frontend after the user picks an account. */
export const googleLoginSchema = z.object({
    credential: z.string().min(1, "Google credential is required").max(4096, "Invalid Google credential"),
})


export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type GoogleLoginInput = z.infer<typeof googleLoginSchema>;
