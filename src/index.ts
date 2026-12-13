import dotenv from "dotenv";
dotenv.config();
import "@config/env";
import express from "express"
import connectDB from "@config/db";
import { errorHandler, notFound } from "@shared/middlewares/error.middleware";
import cookieParser from "cookie-parser"
import cors from "cors"
import { logger } from "@shared/middlewares/logger.middleware"
import { xss } from "express-xss-sanitizer"
import rateLimit from "express-rate-limit"
import hpp from "hpp"
import helmet from "helmet"


// routes
import authRoute from "@modules/auth/auth.routes"
import passwordRoute from "@modules/auth/password.routes"
import recipeRoute from "@modules/recipes/recipe.routes"
import commentRoute from "@modules/comments/comment.routes"
import profileRoute from "@modules/users/profile.routes"
import activityRoute from "@modules/activity/activity.routes"
import statsRoute from "@modules/stats/stats.routes"
import usersRoute from "@modules/users/users.routes"
import paymentsRoute from "@modules/billing/billing.routes"
import { webhookHandler } from "@modules/billing/billing.controller";



const app = express();
const PORT = process.env.PORT || 3000;
const options = {
    allowedTags: []
}


// Render (and the Vercel /api proxy in front of it) sit between the client and this app.
// TRUST_PROXY_HOPS controls how many proxies are trusted so req.ip is the real client IP.
app.set("trust proxy", Number(process.env.TRUST_PROXY_HOPS ?? 1));

// CORS policy — CLIENT_DOMAIN may be a comma-separated list of allowed origins
const allowedOrigins = process.env.CLIENT_DOMAIN!.split(",").map((origin) => origin.trim());
app.use(cors({
    origin: allowedOrigins,
    credentials: true,
}))

// Health check (used by Render and keep-alive pings); registered before the rate limiter
app.get("/api/health", (req, res) => {
    res.status(200).json({ ok: true, ip: req.ip });
});

app.post("/api/webhooks/stripe", express.raw({ type: "application/json" }), webhookHandler);


app.use(express.json());
app.use(cookieParser()); 


app.use(helmet());
app.use(hpp());
 

app.use(xss(options));

app.use(rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 300
}))


app.use(logger);
app.use("/api/auth", authRoute)
app.use("/api/password", passwordRoute)
app.use("/api/recipes", recipeRoute)
app.use("/api/comments", commentRoute)
app.use("/api/profile", profileRoute)
app.use("/api/activities", activityRoute)
app.use("/api/stats", statsRoute)
app.use("/api/users", usersRoute)
app.use("/api/payments", paymentsRoute)

app.use(notFound)
app.use(errorHandler)



const start = async () => {
    await connectDB();
    app.listen(PORT, () => {
        console.log(`Server is running on port ${PORT} in ${process.env.NODE_ENV} mode`);
    });
};

start();


