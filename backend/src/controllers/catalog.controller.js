import { getServiceCatalog } from '../services/pricing.service.js';

export async function getServices(_req, res) {
  return res.status(200).json({
    success: true,
    data: getServiceCatalog(),
  });
}
