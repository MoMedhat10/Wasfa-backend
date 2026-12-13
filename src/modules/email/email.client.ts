import * as brevo from '@getbrevo/brevo';
import { logger } from "@shared/utils/logger";

export interface EmailOptions {
    userEmail: string;
    subject: string;
    htmlContent: string;
    senderName?: string;
}

/** One Brevo client for the process, created on first send. */
let api: brevo.TransactionalEmailsApi | null = null;

const getApi = () => {
    if (!api) {
        api = new brevo.TransactionalEmailsApi();
        api.setApiKey(
            brevo.TransactionalEmailsApiApiKeys.apiKey,
            process.env.BREVO_API_KEY!
        );
    }
    return api;
};


/** Send one transactional email through Brevo. */
export const sendEmail = async (options: EmailOptions): Promise<void> => {
    // Validate environment variables
    if (!process.env.BREVO_API_KEY) {
        throw new Error('BREVO_API_KEY environment variable is not set');
    }
    
    if (!process.env.APP_EMAIL_ADDRESS) {
        throw new Error('APP_EMAIL_ADDRESS environment variable is not set');
    }

    try {
        
        const apiInstance = getApi();

        const sendSmtpEmail = new brevo.SendSmtpEmail();
        
        sendSmtpEmail.sender = { 
            email: process.env.APP_EMAIL_ADDRESS,
            name: options.senderName || 'Wasfa'
        };
        sendSmtpEmail.to = [{ email: options.userEmail }];
        sendSmtpEmail.subject = options.subject;
        sendSmtpEmail.htmlContent = options.htmlContent;

        const response = await apiInstance.sendTransacEmail(sendSmtpEmail);
        logger.info({ messageId: response.body.messageId, subject: options.subject }, "Email sent");
        
    } catch (error: any) {
        logger.error(
            { err: error, statusCode: error.status, response: error.response?.body },
            "Brevo email send failed"
        );
        
        
        if (error.status === 401) {
            throw new Error("Authentication failed. Please check your Brevo API key.");
        } else if (error.status === 400) {
            throw new Error("Bad request. Check your email parameters.");
        } else if (error.status === 403) {
            throw new Error("Permission denied. Verify your API key permissions.");
        } else {
            throw new Error("Failed to send email: " + error.message);
        }
    }
}