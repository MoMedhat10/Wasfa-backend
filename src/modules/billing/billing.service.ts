import { stripe } from "./stripe.client";
import Subscription from "./subscription.model";
import User from "@modules/users/user.model";


export const getOrCreateStripeCustomer = async (userId: string) => {
  const user = await User.findById(userId);

  if (!user) {
    throw new Error("User not found");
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
 * When the current billing period ends (the renewal date). Since API version
 * 2025-03-31 Stripe keeps the period on each subscription item rather than on
 * the subscription itself; `ended_at` is null while a subscription is active.
 */
const periodEnd = (subscription: any): Date | undefined => {
  const end =
    subscription.items?.data?.[0]?.current_period_end ??
    subscription.current_period_end;
  return typeof end === "number" ? new Date(end * 1000) : undefined;
};


/** Our Subscription fields, read off a Stripe subscription object. */
const subscriptionFields = (subscription: any) => ({
  stripePriceId: subscription.items?.data?.[0]?.price?.id,
  status: subscription.status,
  currentPeriodStart: new Date(subscription.start_date * 1000),
  currentPeriodEnd: periodEnd(subscription),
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
