import Stripe from "stripe";
import { stripe } from "./stripe.client";
import Subscription from "./subscription.model";
import User from "@modules/users/user.model";
import { HttpError } from "@shared/errors/HttpError";
import { clientUrl } from "@shared/utils/client-url";
import { getCurrentSubscription, LIVE_STATUSES, PLAN_PRICES } from "./plans";


/** Client pages the billing portal may send the user back to. */
const PORTAL_RETURNS: Record<string, string> = { plans: "/plans", profile: "/profile" };


export const listStripePrices = async () => {
  return await stripe.prices.list({
    active: true,
  });
};


export const getOrCreateStripeCustomer = async (userId: string) => {
  const user = await User.findById(userId);

  if (!user) {
    throw new HttpError(404, "User not found");
  }

  if (user.stripeCustomerId) {
    return user.stripeCustomerId;
  }

  const customer = await stripe.customers.create({
    email: user.email,
    metadata: {
      userId: user._id.toString(),
    },
  });

  user.stripeCustomerId = customer.id;
  await user.save();

  return customer.id;
};





/**
 * The current billing period's start or end (the end is the renewal date). Since API version
 * 2025-03-31 Stripe keeps the period on each subscription item rather than on the subscription
 * itself; older versions had it on the subscription.
 */
const periodDate = (subscription: any, edge: "start" | "end"): Date | undefined => {
  const field = `current_period_${edge}`;
  const value = subscription.items?.data?.[0]?.[field] ?? subscription[field];
  return typeof value === "number" ? new Date(value * 1000) : undefined;
};


/** Our Subscription fields, read off a Stripe subscription object. */
const subscriptionFields = (subscription: any) => ({
  stripePriceId: subscription.items?.data?.[0]?.price?.id,
  status: subscription.status,
  // start_date is when the subscription first began, not this period: only a fallback.
  currentPeriodStart: periodDate(subscription, "start") ?? new Date(subscription.start_date * 1000),
  currentPeriodEnd: periodDate(subscription, "end"),
  // Current API versions record "cancel at end of period" (e.g. from the portal) as a
  // `cancel_at` date and leave `cancel_at_period_end` false; either means the plan is ending.
  cancelAtPeriodEnd: !!subscription.cancel_at_period_end || subscription.cancel_at != null,
});


/** Store a Stripe subscription as the user's current one. */
const saveNewSubscription = async (userId: string, subscription: any) => {
  const sub = await Subscription.findOneAndUpdate(
    { stripeSubscriptionId: subscription.id },
    { user: userId, stripeSubscriptionId: subscription.id, ...subscriptionFields(subscription) },
    { upsert: true, new: true }
  );

  await User.findByIdAndUpdate(userId, {
    subscription: sub._id,
  });
};


export const handleCheckoutCompleted = async (session: any) => {
  if (!session.subscription || !session.customer) return;

  const subscription =
    await stripe.subscriptions.retrieve(
      session.subscription
    );

  const userId = subscription.metadata.userId;

  if (!userId) return;

  await saveNewSubscription(userId, subscription);
};


export const handleSubscriptionUpdated = async (
  subscription: any
) => {
  // A plan switch in the billing portal swaps the item's price; the fields carry it so the tier follows.
  await Subscription.findOneAndUpdate(
    {
      stripeSubscriptionId: subscription.id,
    },
    subscriptionFields(subscription)
  );
};


export const handleSubscriptionDeleted = async (subscription: any) => {
 const sub =  await Subscription.findOneAndUpdate(
    {
      stripeSubscriptionId: subscription.id,
    },
    {
      status: "canceled",
    }

  );
   
  await User.findByIdAndUpdate(sub?.user, { favoriteRecipes: [] });
  
};


/** Apply a verified Stripe webhook event to our subscription records. */
export const handleStripeEvent = async (event: Stripe.Event) => {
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
};


/** A Stripe Checkout URL for a new subscription to one of our plans. */
export const createCheckoutSession = async (userId: string, priceId: string) => {
  if (!priceId) {
    throw new HttpError(400, "Price ID is required");
  }

  const allowedPrices = [process.env.STRIPE_BASIC_PLAN_PRICE_ID, process.env.STRIPE_PRO_PLAN_PRICE_ID];
  if (!allowedPrices.includes(priceId)) {
    throw new HttpError(400, "Unknown plan");
  }

  const current = await getCurrentSubscription(userId, "status");
  if (current && LIVE_STATUSES.includes(current.status)) {
    throw new HttpError(409, "You already have a subscription. Manage it from billing.");
  }

  const customerId = await getOrCreateStripeCustomer(userId);

  const session = await stripe.checkout.sessions.create({
    payment_method_types: ["card"],
    line_items: [{
      price: priceId,
      quantity: 1,
    }],
    mode: "subscription",
    customer: customerId,


    metadata: {
      userId,
      priceId,
    },

    subscription_data: {
      metadata: {
        userId,
      },
    },

    success_url: clientUrl("/success?session_id={CHECKOUT_SESSION_ID}"),
    cancel_url: clientUrl("/cancel"),
  });

  return session.url;
};


/**
 * Billing portal session. With plan BASIC|PRO|FREE and a live subscription it
 * opens straight on Stripe's confirm screen for that switch (FREE: the cancel
 * flow); otherwise the portal home. The webhook records whatever changes.
 */
export const createPortalSession = async (userId: string, options: { plan?: unknown; return?: unknown }) => {
  const customerId = await getOrCreateStripeCustomer(userId);
  const returnUrl = clientUrl(PORTAL_RETURNS[String(options.return)] ?? "/");
  const plan = String(options.plan ?? "").toUpperCase();

  let flow_data: Stripe.BillingPortal.SessionCreateParams.FlowData | undefined;
  if (plan === "FREE" || PLAN_PRICES[plan]) {
    const current = await getCurrentSubscription(userId, "stripeSubscriptionId status cancelAtPeriodEnd");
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

  return session.url;
};
