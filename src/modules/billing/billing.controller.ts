import { stripe } from "./stripe.client";
import Stripe from "stripe";
import { Request, Response } from "express";
import asyncHandler from "express-async-handler";
import { getOrCreateStripeCustomer, handleCheckoutCompleted, handleSubscriptionDeleted, handleSubscriptionUpdated } from "./billing.service";
import User from "@modules/users/user.model";
import Subscription from "./subscription.model";

/** Subscription states that still hold a plan; a new checkout would create a second subscription. */
const LIVE_STATUSES = ["active", "trialing", "past_due"];

/** Client pages the billing portal may send the user back to. */
const PORTAL_RETURNS: Record<string, string> = { plans: "/plans", profile: "/profile" };

/** Plans a portal session can be opened on; FREE means cancelling. */
const PLAN_PRICES: Record<string, string | undefined> = {
  BASIC: process.env.STRIPE_BASIC_PLAN_PRICE_ID,
  PRO: process.env.STRIPE_PRO_PLAN_PRICE_ID,
};



export const listStripePrices = async () => {
  return await stripe.prices.list({
    active: true,
  });
};



export const getPrices = async (req: Request, res: Response) => {
  const prices = await listStripePrices();
  res.json(prices);
};



export const createCheckoutSession = asyncHandler(async (req: Request<{}, {}, { priceId: string }>, res: Response) => {
  const { priceId } = req.body;

  if (!priceId) {
    res.status(400).json({
      message: "Price ID is required",
    });
    return;
  }

  const allowedPrices = [process.env.STRIPE_BASIC_PLAN_PRICE_ID, process.env.STRIPE_PRO_PLAN_PRICE_ID];
  if (!allowedPrices.includes(priceId)) {
    res.status(400).json({
      message: "Unknown plan",
    });
    return;
  }

  const user = await User.findById(req.user?._id).select("subscription");
  const current = user?.subscription ? await Subscription.findById(user.subscription).select("status") : null;
  if (current && LIVE_STATUSES.includes(current.status)) {
    res.status(409).json({
      message: "You already have a subscription. Manage it from billing.",
    });
    return;
  }

  const customerId = await getOrCreateStripeCustomer(req.user?._id.toString()!);

  const session = await stripe.checkout.sessions.create({
    payment_method_types: ["card"],
    line_items: [{
      price: priceId,
      quantity: 1,
    }],
    mode: "subscription",
    customer: customerId,


    metadata: {
      userId: req.user?._id.toString()!,
      priceId,
    },

    subscription_data: {
      metadata: {
        userId: req.user?._id.toString()!,
      },
    },

    success_url: `${process.env.CLIENT_DOMAIN}/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${process.env.CLIENT_DOMAIN}/cancel`,
  });



  res.json({
    url: session.url,
  });

});



/**
 * Billing portal session. With `?plan=BASIC|PRO|FREE` and a live subscription it
 * opens straight on Stripe's confirm screen for that switch (FREE: the cancel
 * flow); otherwise the portal home. The webhook records whatever changes.
 */
export const createPortalSession = asyncHandler(async (req: Request, res: Response) => {
  const userId = req.user?._id.toString()!;
  const customerId = await getOrCreateStripeCustomer(userId);
  const returnUrl = `${process.env.CLIENT_DOMAIN}${PORTAL_RETURNS[String(req.query.return)] ?? "/"}`;
  const plan = String(req.query.plan ?? "").toUpperCase();

  let flow_data: Stripe.BillingPortal.SessionCreateParams.FlowData | undefined;
  if (plan === "FREE" || PLAN_PRICES[plan]) {
    const user = await User.findById(userId).select("subscription");
    const current = user?.subscription ? await Subscription.findById(user.subscription).select("stripeSubscriptionId status cancelAtPeriodEnd") : null;
    // A subscription already set to end can't take a switch or a second cancel; Stripe would
    // reject the flow, so those users get the portal home, where they can renew first.
    if (current && LIVE_STATUSES.includes(current.status) && !current.cancelAtPeriodEnd) {
      const after_completion = { type: "redirect" as const, redirect: { return_url: returnUrl } };
      if (plan === "FREE") {
        flow_data = { type: "subscription_cancel", subscription_cancel: { subscription: current.stripeSubscriptionId }, after_completion };
      } else {
        const subscription = await stripe.subscriptions.retrieve(current.stripeSubscriptionId);
        const item = subscription.items.data[0];
        if (item && item.price.id !== PLAN_PRICES[plan] && !subscription.cancel_at_period_end && !subscription.cancel_at) {
          flow_data = {
            type: "subscription_update_confirm",
            subscription_update_confirm: {
              subscription: subscription.id,
              items: [{ id: item.id, price: PLAN_PRICES[plan]!, quantity: 1 }],
            },
            after_completion,
          };
        }
      }
    }
  }

  const session = await stripe.billingPortal.sessions.create({
    customer: customerId,
    return_url: returnUrl,
    ...(process.env.STRIPE_PORTAL_CONFIGURATION_ID ? { configuration: process.env.STRIPE_PORTAL_CONFIGURATION_ID } : {}),
    ...(flow_data ? { flow_data } : {}),
  });

  res.json({
    url: session.url,
  });
});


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

  // Handle events
  switch (event.type) {
    case "checkout.session.completed":
      await handleCheckoutCompleted(event.data.object);
      break;

    case "customer.subscription.updated":
      await handleSubscriptionUpdated(event.data.object);
      break;

    case "customer.subscription.deleted":
      await handleSubscriptionDeleted(event.data.object);
      break;
  }

  res.json({ received: true });
};