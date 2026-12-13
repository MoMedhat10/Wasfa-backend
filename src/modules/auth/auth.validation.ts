import { z } from "zod";


export const registerSchema = z.object({
    username: z.string()
        .min(2, "Username must be at least 2 characters long")
        .max(20, "Username cannot exceed 20 characters")
        .regex(/^[a-zA-Z0-9_]+$/, "Username can only contain letters, numbers, and underscores")
        .trim(),

    email: z.string()
        .email("Invalid email address")
        .trim(),

    password: z.string()
        .min(8, "Password must be at least 8 characters long")
        .regex(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/, {
            message: "Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character"
        })
        .trim()
});


export const loginSchema = z.object({
    email: z.string().email("Invalid email address").trim(),
    password: z.string().min(8, "Password must be at least 8 characters long").trim(),
})


export const emailSchema = z.object({
    email: z.string().email("Invalid email address").trim(),
})


export const newPasswordSchema = z.object({
    password: z.string()
        .min(8, "Password must be at least 8 characters long")
        .regex(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/, {
            message: "Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character"
        })
        .trim()
})
