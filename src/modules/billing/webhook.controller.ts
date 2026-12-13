import { Request, Response } from "express";
import { stripe } from "./stripe.client";
import { handleStripeEvent } from "./billing.service";


/** Stripe webhook: checks the signature on the raw body, then records the event. */
export const webhookHandler = async (
  req: Request,
  res: Response
) => {
  const sig = req.headers["stripe-signature"];
  req.log.debug({ hasSignature: !!sig, rawBody: Buffer.isBuffer(req.body) }, "Stripe webhook received");

  if (!sig) {
    req.log.warn("Stripe webhook without a signature");
    return res.status(400).send("Missing signature");
  }

  let event;

  try {
    event = stripe.webhooks.constructEvent(
      req.body,
      sig,
      process.env.STRIPE_WEBHOOK_SECRET!
    );
  } catch (err: any) {
    req.log.warn({ err }, "Stripe webhook signature check failed");
    return res.status(400).send(`Webhook Error`);
  }

  await handleStripeEvent(event);

  res.json({ received: true });
};
