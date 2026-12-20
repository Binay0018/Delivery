import { createQuote as createQuoteService } from '../services/pricing.service.js';

export async function createQuote(req, res) {
  const quote = await createQuoteService({
    customerId: req.user._id,
    input: req.validated.body,
  });

  return res.status(201).json({
    success: true,
    data: { quote },
  });
}
