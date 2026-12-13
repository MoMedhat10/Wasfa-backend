import { Router } from "express";
import { createCheckoutSession, createPortalSession, getPrices } from "./billing.controller";
import { protectedRoute } from "@shared/middlewares/auth.middleware";

const router = Router();

router.get("/prices", getPrices);

router.get("/create-portal-session", protectedRoute, createPortalSession);


router.post("/checkout-session", protectedRoute, createCheckoutSession);

export default router;



