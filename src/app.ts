import express from "express"
import cookieParser from "cookie-parser"
import cors from "cors"
import { xss } from "express-xss-sanitizer"
import rateLimit from "express-rate-limit"
import hpp from "hpp"
import helmet from "helmet"
import { errorHandler, notFound } from "@shared/middlewares/error.middleware";
import { httpLogger } from "@shared/middlewares/logger.middleware"


// module routers
import authRoute from "@modules/auth/auth.routes"
import passwordRoute from "@modules/password/password.routes"
import recipeRoute from "@modules/recipes/recipe.routes"
import commentRoute from "@modules/comments/comment.routes"
import profileRoute from "@modules/users/profile.routes"
import activityRoute from "@modules/activity/activity.routes"
import statsRoute from "@modules/stats/stats.routes"
import usersRoute from "@modules/users/users.routes"
import paymentsRoute from "@modules/billing/billing.routes"
import seoRoute from "@modules/seo/seo.routes"
import shoppingRoute from "@modules/shopping/shopping.routes"
import { webhookHandler } from "@modules/billing/webhook.controller";



const app = express();
const options = {
    allowedTags: []
}


// Render (and the Vercel /api proxy in front of it) sit between the client and this app.
// TRUST_PROXY_HOPS controls how many proxies are trusted so req.ip is the real client IP.
app.set("trust proxy", Number(process.env.TRUST_PROXY_HOPS ?? 1));

// Request logging comes first so every route, the Stripe webhook included, is logged.
app.use(httpLogger);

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

// Stripe needs the raw body to check the signature, so this sits before express.json()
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


app.use("/api/auth", authRoute)
app.use("/api/password", passwordRoute)
app.use("/api/recipes", recipeRoute)
app.use("/api/comments", commentRoute)
app.use("/api/profile", profileRoute)
app.use("/api/activities", activityRoute)
app.use("/api/stats", statsRoute)
app.use("/api/users", usersRoute)
app.use("/api/payments", paymentsRoute)
app.use("/api/shopping-list", shoppingRoute)
// Link previews, sitemap.xml and robots.txt (the frontend serves them at its own root through Vercel rewrites)
app.use("/api", seoRoute)

app.use(notFound)
app.use(errorHandler)


export default app;
