import {
  acceptOffer as acceptOfferService,
  declineOffer as declineOfferService,
  listDriverOffers as listDriverOffersService,
} from '../services/dispatch.service.js';
import {
  downloadDriverDocument as downloadDriverDocumentService,
  getMyDriverProfile as getMyDriverProfileService,
  updateDriverAvailability as updateDriverAvailabilityService,
  updateDriverProfile as updateDriverProfileService,
  uploadDriverDocument as uploadDriverDocumentService,
} from '../services/driver.service.js';

function sendDocument(res, document) {
  if (document.redirectUrl) {
    return res.redirect(302, document.redirectUrl);
  }
  const asciiName = document.originalName.replace(/[^A-Za-z0-9._ -]/g, '_') || 'document';
  res.setHeader('Content-Type', document.mimeType);
  res.setHeader('Content-Length', String(document.buffer.length));
  res.setHeader(
    'Content-Disposition',
    `inline; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(document.originalName)}`,
  );
  res.setHeader('Cache-Control', 'private, no-store');
  return res.status(200).send(document.buffer);
}

export async function getMyProfile(req, res) {
  const profile = await getMyDriverProfileService({ actor: req.user });

  return res.status(200).json({
    success: true,
    data: { profile },
  });
}

export async function updateMyProfile(req, res) {
  const profile = await updateDriverProfileService({
    actor: req.user,
    input: req.validated.body,
  });

  return res.status(200).json({
    success: true,
    data: { profile },
  });
}

export async function uploadMyDocument(req, res) {
  const result = await uploadDriverDocumentService({
    actor: req.user,
    input: req.validated.body,
  });

  return res.status(201).json({
    success: true,
    data: result,
  });
}

export async function downloadMyDocument(req, res) {
  const document = await downloadDriverDocumentService({
    actor: req.user,
    documentId: req.validated.params.documentId,
  });

  return sendDocument(res, document);
}

export async function updateMyAvailability(req, res) {
  const profile = await updateDriverAvailabilityService({
    actor: req.user,
    input: req.validated.body,
  });

  return res.status(200).json({
    success: true,
    data: { profile },
  });
}

export async function listMyOffers(req, res) {
  const offers = await listDriverOffersService({
    actor: req.user,
    filters: req.validated.query,
  });

  return res.status(200).json({
    success: true,
    data: { offers },
  });
}

export async function acceptOffer(req, res) {
  const { offer, order } = await acceptOfferService({
    actor: req.user,
    offerId: req.validated.params.offerId,
  });

  return res.status(200).json({
    success: true,
    data: { offer, order },
  });
}

export async function declineOffer(req, res) {
  const offer = await declineOfferService({
    actor: req.user,
    offerId: req.validated.params.offerId,
    reason: req.validated.body.reason,
  });

  return res.status(200).json({
    success: true,
    data: { offer },
  });
}

export { sendDocument };
