import { z } from "zod";
import { strongPassword } from "@modules/password/password.validation";


export const registerSchema = z.object({
    username: z.string()
        .min(2, "Username must be at least 2 characters long")
        .max(20, "Username cannot exceed 20 characters")
        .regex(/^[a-zA-Z0-9_]+$/, "Username can only contain letters, numbers, and underscores")
        .trim(),

    email: z.string()
        .email("Invalid email address")
        .trim(),

    password: strongPassword,
});


export const loginSchema = z.object({
    email: z.string().email("Invalid email address").trim(),
    // No .trim(): compared against the hash as typed.
    password: z.string().min(8, "Password must be at least 8 characters long"),
})


export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
