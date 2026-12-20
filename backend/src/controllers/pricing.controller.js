import { createQuote as createQuoteService, estimateFare as estimateFareService } from '../services/pricing.service.js';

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


export async function estimateFare(req, res) {
  const result = await estimateFareService(req.validated.body);
  return res.status(200).json({ success: true, data: result });
}
