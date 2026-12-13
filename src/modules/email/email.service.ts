import { sendEmail } from "./email.client";
import { generateResetPasswordEmailTemplate, generateVerificationEmailTemplate } from "./email.templates";


/** Who an account email goes to. */
export interface EmailRecipient {
    email: string;
    username: string;
    userId: string;
}


/** The "verify your email" message with its one-time link. */
export const sendVerificationEmail = (to: EmailRecipient, token: string) =>
    sendEmail({
        userEmail: to.email,
        subject: "Verify your email",
        htmlContent: generateVerificationEmailTemplate({ username: to.username, id: to.userId }, token),
        senderName: "Wasfa"
    });


/** The "reset your password" message with its one-time link. */
export const sendPasswordResetEmail = (to: EmailRecipient, token: string) =>
    sendEmail({
        userEmail: to.email,
        subject: "Reset Password",
        htmlContent: generateResetPasswordEmailTemplate({ username: to.username, id: to.userId }, token),
        senderName: "Wasfa"
    });
