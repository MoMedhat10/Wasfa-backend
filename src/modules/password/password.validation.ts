import { z } from "zod";


/** The password rule for new accounts and for resets. */
export const strongPassword = z.string()
    .min(8, "Password must be at least 8 characters long")
    .regex(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/, {
        message: "Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character"
    })
    .trim();


export const emailSchema = z.object({
    email: z.string().email("Invalid email address").trim(),
})


export const newPasswordSchema = z.object({
    password: strongPassword,
})
