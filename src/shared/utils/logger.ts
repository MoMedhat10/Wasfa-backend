import pino from "pino";

const isProduction = process.env.NODE_ENV === "production";


export const logger = pino({
    level: process.env.LOG_LEVEL ?? (isProduction ? "info" : "debug"),
    redact: {
        paths: [
            "req.headers.authorization",
            "req.headers.cookie",
            'res.headers["set-cookie"]',
            "*.password",
            "*.token",
            "*.refreshToken",
            "*.credential",
        ],
        censor: "[Redacted]",
    },
    ...(isProduction
        ? {}
        : {
              transport: {
                  target: "pino-pretty",
                  options: { colorize: true, translateTime: "SYS:HH:MM:ss", ignore: "pid,hostname,req,res,responseTime" },
              },
          }),
});
