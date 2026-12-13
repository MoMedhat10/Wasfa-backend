import express from "express";
import { registerUser, loginUser, refreshToken, logoutUser, verifyUser, resendVerificationToken } from "./auth.controller";
import { validateBody } from "@shared/middlewares/validate.middleware";
import { loginSchema, registerSchema } from "./auth.validation";
const router = express.Router();


router.post("/register", validateBody(registerSchema), registerUser);
router.post("/login", validateBody(loginSchema), loginUser);
router.post("/refresh-token", refreshToken);
router.post("/logout", logoutUser);
router.get("/users/:userId/verify/:token", verifyUser);
router.post("/users/:userId/resend-verification-token", resendVerificationToken);

export default router;