import { Request, Response } from "express";
import asyncHandler from "express-async-handler";
import * as billingService from "./billing.service";



export const getPrices = async (req: Request, res: Response) => {
  const prices = await billingService.listStripePrices();
  res.json(prices);
};



export const createCheckoutSession = asyncHandler(async (req: Request<{}, {}, { priceId: string }>, res: Response) => {
  const url = await billingService.createCheckoutSession(req.user?._id.toString()!, req.body.priceId);
  res.json({
    url,
  });
});



/** Billing portal session; see billingService.createPortalSession for the ?plan= and ?return= options. */
export const createPortalSession = asyncHandler(async (req: Request, res: Response) => {
  const url = await billingService.createPortalSession(req.user?._id.toString()!, { plan: req.query.plan, return: req.query.return });
  res.json({
    url,
  });
});
