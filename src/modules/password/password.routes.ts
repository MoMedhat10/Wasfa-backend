import { getResetPasswordLink, resetPassword, sentResetPasswordLink } from "./password.controller";
import express from "express";
import { validateBody } from "@shared/middlewares/validate.middleware";
import { emailSchema, newPasswordSchema } from "./password.validation";
const router = express.Router();


router.post("/reset-link", validateBody(emailSchema), sentResetPasswordLink);

router.route("/reset-password/:userId/:token")
   .get(getResetPasswordLink)
   .post(validateBody(newPasswordSchema), resetPassword);

export default router;
