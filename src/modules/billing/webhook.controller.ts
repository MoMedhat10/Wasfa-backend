import { Request, Response } from "express";
import { stripe } from "./stripe.client";
import { handleStripeEvent } from "./billing.service";


/** Stripe webhook: checks the signature on the raw body, then records the event. */
export const webhookHandler = async (
  req: Request,
  res: Response
) => {
  console.log("Webhook Received");
  const sig = req.headers["stripe-signature"];
  console.log("Signature:", sig ? "Present" : "Missing");
  console.log("Body Type:", typeof req.body);
  console.log("Is Buffer:", Buffer.isBuffer(req.body));

  if (!sig) {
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
    console.error("Webhook error:", err.message);
    return res.status(400).send(`Webhook Error`);
  }

  await handleStripeEvent(event);

  res.json({ received: true });
};
