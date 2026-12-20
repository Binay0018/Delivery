import crypto from 'node:crypto';
import path from 'node:path';
import {
  ALLOWED_DRIVER_DOCUMENT_MIME_TYPES,
  DRIVER_APPROVAL_STATUS,
  MAX_DRIVER_DOCUMENT_BYTES,
  REQUIRED_DRIVER_DOCUMENT_TYPES,
} from '../constants/driver.js';
import { ROLES } from '../constants/roles.js';
import { DRIVER_EVENT_NAMES, orderEvents } from '../events/orderEvents.js';
import { DriverProfile } from '../models/driverProfile.model.js';
import { ApiError } from '../utils/ApiError.js';
import { idOf, sameId } from '../utils/ids.js';
import { deleteObject, readObject, storeObject } from './storage.service.js';
import { dispatchOrder, cancelPendingOffersForDriver } from './dispatch.service.js';
import { ORDER_STATUS } from '../constants/orderStatus.js';
import { Order } from '../models/order.model.js';

function assertDriver(actor) {
  if (actor?.role !== ROLES.DRIVER) {
    throw ApiError.forbidden('FORBIDDEN', 'Only drivers can access driver endpoints');
  }
}

function serializeDocument(doc) {
  return {
    id: doc._id.toString(),
    kind: doc.kind,
    originalName: doc.originalName,
    mimeType: doc.mimeType,
    sizeBytes: doc.sizeBytes,
    storageProvider: doc.storageProvider ?? 'local',
    fallbackUsed: Boolean(doc.fallbackUsed),
    uploadedAt: doc.uploadedAt ? new Date(doc.uploadedAt).toISOString() : null,
  };
}

export function serializeDriverProfile(profile) {
  const documents = (profile.documents || []).map(serializeDocument);
  const presentDocumentKinds = new Set(documents.map((doc) => doc.kind));
  const missingDocuments = REQUIRED_DRIVER_DOCUMENT_TYPES.filter(
    (kind) => !presentDocumentKinds.has(kind),
  );

  const missingFields = [];
  if (!profile.vehicleType) missingFields.push('vehicleType');
  if (!profile.vehicleNumber) missingFields.push('vehicleNumber');
  if (!profile.licenseNumber) missingFields.push('licenseNumber');

  const profileComplete = missingFields.length === 0;
  const canGoOnline =
    profile.approvalStatus === DRIVER_APPROVAL_STATUS.APPROVED &&
    profileComplete &&
    missingDocuments.length === 0;

  const userId = idOf(profile.user);
  const populatedUser =
    profile.user && typeof profile.user === 'object' && profile.user.email
      ? {
          id: userId,
          name: profile.user.name,
          email: profile.user.email,
          role: profile.user.role,
        }
      : null;

  const [lng, lat] = profile.location?.coordinates ?? [];

  return {
    id: profile._id.toString(),
    userId,
    ...(populatedUser ? { user: populatedUser } : {}),
    vehicleType: profile.vehicleType ?? null,
    vehicleNumber: profile.vehicleNumber ?? null,
    licenseNumber: profile.licenseNumber ?? null,
    approvalStatus: profile.approvalStatus,
    rejectionReason: profile.rejectionReason ?? null,
    submittedAt: profile.submittedAt ? new Date(profile.submittedAt).toISOString() : null,
    reviewedAt: profile.reviewedAt ? new Date(profile.reviewedAt).toISOString() : null,
    reviewedBy: idOf(profile.reviewedBy),
    documents,
    missingFields,
    missingDocuments,
    profileComplete,
    canGoOnline,
    isOnline: Boolean(profile.isOnline),
    onlineSince: profile.onlineSince ? new Date(profile.onlineSince).toISOString() : null,
    location:
      Number.isFinite(lat) && Number.isFinite(lng)
        ? { lat, lng }
        : null,
    locationUpdatedAt: profile.locationUpdatedAt
      ? new Date(profile.locationUpdatedAt).toISOString()
      : null,
    accuracyMeters: profile.accuracyMeters ?? null,
    activeOrderId: idOf(profile.activeOrder),
    createdAt: profile.createdAt ? new Date(profile.createdAt).toISOString() : null,
    updatedAt: profile.updatedAt ? new Date(profile.updatedAt).toISOString() : null,
  };
}

function emitDriverUpdated(action, profile, extra = {}) {
  orderEvents.emit(DRIVER_EVENT_NAMES.UPDATED, {
    action,
    driver: serializeDriverProfile(profile),
    driverId: idOf(profile.user),
    ...extra,
  });
}

async function ensureDriverProfile(userId) {
  try {
    return await DriverProfile.findOneAndUpdate(
      { user: userId },
      {
        $setOnInsert: {
          user: userId,
          approvalStatus: DRIVER_APPROVAL_STATUS.PENDING,
        },
      },
      {
        upsert: true,
        returnDocument: 'after',
        runValidators: true,
        setDefaultsOnInsert: true,
      },
    );
  } catch (error) {
    if (error?.code === 11000) {
      const existing = await DriverProfile.findOne({ user: userId });
      if (existing) return existing;
    }
    throw error;
  }
}

export async function getMyDriverProfile({ actor }) {
  assertDriver(actor);
  const profile = await ensureDriverProfile(actor._id);
  return serializeDriverProfile(profile);
}

export async function updateDriverProfile({ actor, input }) {
  assertDriver(actor);
  const profile = await ensureDriverProfile(actor._id);

  if (profile.approvalStatus === DRIVER_APPROVAL_STATUS.APPROVED) {
    throw ApiError.conflict(
      'DRIVER_PROFILE_LOCKED',
      'Your driver profile is locked after approval. Contact an admin to make changes.',
    );
  }

  const now = new Date();
  profile.vehicleType = input.vehicleType;
  profile.vehicleNumber = input.vehicleNumber.trim().toUpperCase();
  profile.licenseNumber = input.licenseNumber.trim().toUpperCase();
  profile.submittedAt = now;

  if (profile.approvalStatus === DRIVER_APPROVAL_STATUS.REJECTED) {
    profile.approvalStatus = DRIVER_APPROVAL_STATUS.PENDING;
    profile.rejectionReason = null;
    profile.reviewedBy = null;
    profile.reviewedAt = null;
  }

  await profile.save();
  emitDriverUpdated('profile_submitted', profile);
  return serializeDriverProfile(profile);
}

function extensionForMimeType(mimeType) {
  switch (mimeType) {
    case 'application/pdf':
      return 'pdf';
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    default:
      return 'bin';
  }
}

function matchesMimeSignature(buffer, mimeType) {
  if (mimeType === 'application/pdf') {
    return buffer.length >= 5 && buffer.subarray(0, 5).toString('latin1') === '%PDF-';
  }
  if (mimeType === 'image/jpeg') {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      buffer.length >= 8 &&
      buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    );
  }
  return false;
}

function sanitizeFileName(fileName) {
  const base = path.basename(String(fileName || 'document'));
  const cleaned = base.replace(/[^A-Za-z0-9._ ()-]/g, '_').trim();
  return (cleaned || 'document').slice(0, 160);
}

export async function uploadDriverDocument({ actor, input }) {
  assertDriver(actor);
  const profile = await ensureDriverProfile(actor._id);

  if (profile.approvalStatus === DRIVER_APPROVAL_STATUS.APPROVED) {
    throw ApiError.conflict(
      'DRIVER_PROFILE_LOCKED',
      'Documents cannot be changed after approval. Contact an admin to make changes.',
    );
  }

  if (!ALLOWED_DRIVER_DOCUMENT_MIME_TYPES.includes(input.mimeType)) {
    throw ApiError.badRequest(
      'UNSUPPORTED_DOCUMENT_TYPE',
      'Documents must be PDF, JPEG or PNG files',
    );
  }

  const compactBase64 = input.contentBase64.replace(/\s+/g, '');
  if (!compactBase64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(compactBase64)) {
    throw ApiError.badRequest('INVALID_DOCUMENT_FILE', 'Document contents must be valid base64');
  }

  const body = Buffer.from(compactBase64, 'base64');
  if (body.length === 0) {
    throw ApiError.badRequest('INVALID_DOCUMENT_FILE', 'Document file is empty');
  }
  if (body.length > MAX_DRIVER_DOCUMENT_BYTES) {
    throw ApiError.badRequest(
      'DOCUMENT_TOO_LARGE',
      `Documents must be at most ${Math.round(MAX_DRIVER_DOCUMENT_BYTES / (1024 * 1024))} MB`,
    );
  }
  if (!matchesMimeSignature(body, input.mimeType)) {
    throw ApiError.badRequest(
      'INVALID_DOCUMENT_FILE',
      'File contents do not match the declared document type',
    );
  }

  const now = new Date();
  const extension = extensionForMimeType(input.mimeType);
  const storageKey = `drivers/${actor._id}/${input.kind}-${crypto.randomUUID()}.${extension}`;
  const stored = await storeObject({
    key: storageKey,
    body,
    contentType: input.mimeType,
  });

  const existing = profile.documents.find((doc) => doc.kind === input.kind);
  const oldStorageKey = existing?.storageKey ?? null;
  const metadata = {
    kind: input.kind,
    storageKey,
    originalName: sanitizeFileName(input.fileName),
    mimeType: input.mimeType,
    sizeBytes: body.length,
    storageProvider: stored.provider,
    fallbackUsed: stored.fallbackUsed,
    uploadedAt: now,
  };

  if (existing) {
    existing.set(metadata);
  } else {
    profile.documents.push(metadata);
  }

  profile.submittedAt = now;
  if (profile.approvalStatus === DRIVER_APPROVAL_STATUS.REJECTED) {
    profile.approvalStatus = DRIVER_APPROVAL_STATUS.PENDING;
    profile.rejectionReason = null;
    profile.reviewedBy = null;
    profile.reviewedAt = null;
  }

  await profile.save();

  if (oldStorageKey && oldStorageKey !== storageKey) {
    await deleteObject({ key: oldStorageKey }).catch(() => {});
  }

  emitDriverUpdated('document_uploaded', profile);
  const savedDocument = profile.documents.find((doc) => doc.kind === input.kind);

  return {
    profile: serializeDriverProfile(profile),
    document: serializeDocument(savedDocument),
  };
}

export async function downloadDriverDocument({ actor, driverId = null, documentId }) {
  let profile;

  if (driverId) {
    if (actor?.role !== ROLES.ADMIN) {
      throw ApiError.forbidden('FORBIDDEN', 'Only admins can download another driver documents');
    }
    profile = await DriverProfile.findOne({ user: driverId });
  } else {
    assertDriver(actor);
    profile = await DriverProfile.findOne({ user: actor._id });
  }

  const document = profile?.documents?.find((item) => sameId(item._id, documentId));
  if (!document) {
    throw ApiError.notFound('DRIVER_DOCUMENT_NOT_FOUND', 'Driver document not found');
  }

  // For S3, prefer a signed/redirect URL when adapter supports it.
  if ((document.storageProvider || 'local') === 's3') {
    try {
      const { getProvider } = await import('../providers/index.js');
      const provider = getProvider('storage');
      if (provider?.adapter?.getSignedDownloadUrl) {
        const url = await provider.adapter.getSignedDownloadUrl({ key: document.storageKey });
        if (url) return { redirectUrl: url, mimeType: document.mimeType, originalName: document.originalName };
      }
    } catch {}
  }

  let stored;
  try {
    stored = await readObject({ key: document.storageKey });
  } catch {
    throw ApiError.notFound(
      'DRIVER_DOCUMENT_UNAVAILABLE',
      'The stored driver document file could not be loaded',
    );
  }

  return {
    buffer: stored.body,
    mimeType: document.mimeType,
    originalName: document.originalName,
    sizeBytes: stored.body.length,
  };
}

export async function updateDriverAvailability({ actor, input }) {
  assertDriver(actor);
  const profile = await ensureDriverProfile(actor._id);
  const now = new Date();

  if (input.isOnline) {
    const onlineSince =
      profile.isOnline && profile.onlineSince ? profile.onlineSince : now;

    const updated = await DriverProfile.findOneAndUpdate(
      {
        _id: profile._id,
        approvalStatus: DRIVER_APPROVAL_STATUS.APPROVED,
      },
      {
        $set: {
          isOnline: true,
          onlineSince,
          location: {
            type: 'Point',
            coordinates: [input.lng, input.lat],
          },
          locationUpdatedAt: now,
          accuracyMeters: input.accuracyMeters ?? null,
        },
      },
      { returnDocument: 'after', runValidators: true },
    );

    if (!updated) {
      throw ApiError.forbidden(
        'DRIVER_NOT_APPROVED',
        'Your driver profile must be approved before you can go online',
        { approvalStatus: profile.approvalStatus },
      );
    }

    emitDriverUpdated('availability', updated);

    // Best-effort: when a driver comes online, try dispatching pending orders that
    // previously exhausted their candidate pool.
    void (async () => {
      try {
        const pending = await Order.find({ status: ORDER_STATUS.PENDING, driver: null })
          .select('_id')
          .sort({ createdAt: 1 })
          .limit(10);
        for (const order of pending) {
          try {
            await dispatchOrder({ orderId: order._id });
          } catch {
            // ignore per-order dispatch failures
          }
        }
      } catch (error) {
        console.warn('[dispatch] online trigger failed:', error?.message || error);
      }
    })();

    return serializeDriverProfile(updated);
  }

  const updated = await DriverProfile.findByIdAndUpdate(
    profile._id,
    {
      $set: {
        isOnline: false,
        onlineSince: null,
      },
    },
    { returnDocument: 'after', runValidators: true },
  );

  await cancelPendingOffersForDriver({
    driverId: actor._id,
    reason: 'Driver went offline',
    now,
  }).catch((error) => {
    console.warn('[dispatch] failed to cancel offers on offline:', error?.message || error);
  });

  emitDriverUpdated('availability', updated);
  return serializeDriverProfile(updated);
}

export async function listDriversForAdmin({ filters }) {
  const query = {};
  if (filters.approvalStatus) query.approvalStatus = filters.approvalStatus;
  if (filters.online !== undefined) query.isOnline = filters.online;

  const skip = (filters.page - 1) * filters.limit;
  const [profiles, total] = await Promise.all([
    DriverProfile.find(query)
      .sort({ submittedAt: -1, createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(filters.limit)
      .populate({ path: 'user', select: 'name email role' }),
    DriverProfile.countDocuments(query),
  ]);

  return {
    drivers: profiles.map(serializeDriverProfile),
    meta: {
      page: filters.page,
      limit: filters.limit,
      total,
      totalPages: Math.ceil(total / filters.limit),
    },
  };
}

export async function reviewDriver({ actor, driverId, status, reason }) {
  if (actor?.role !== ROLES.ADMIN) {
    throw ApiError.forbidden('FORBIDDEN', 'Only admins can review drivers');
  }

  const profile = await DriverProfile.findOne({ user: driverId }).populate({
    path: 'user',
    select: 'name email role',
  });

  if (!profile) {
    throw ApiError.notFound('DRIVER_NOT_FOUND', 'Driver profile not found');
  }

  const serialized = serializeDriverProfile(profile);

  if (status === DRIVER_APPROVAL_STATUS.APPROVED) {
    if (!serialized.profileComplete || serialized.missingDocuments.length > 0) {
      throw ApiError.conflict(
        'DRIVER_PROFILE_INCOMPLETE',
        'Driver profile is missing required fields or documents',
        {
          missingFields: serialized.missingFields,
          missingDocuments: serialized.missingDocuments,
        },
      );
    }
  }

  const now = new Date();
  const update =
    status === DRIVER_APPROVAL_STATUS.APPROVED
      ? {
          approvalStatus: DRIVER_APPROVAL_STATUS.APPROVED,
          rejectionReason: null,
          reviewedBy: actor._id,
          reviewedAt: now,
        }
      : {
          approvalStatus: DRIVER_APPROVAL_STATUS.REJECTED,
          rejectionReason:
            reason?.trim() || 'Application rejected by admin',
          reviewedBy: actor._id,
          reviewedAt: now,
          isOnline: false,
          onlineSince: null,
        };

  const updated = await DriverProfile.findByIdAndUpdate(
    profile._id,
    { $set: update },
    { returnDocument: 'after', runValidators: true },
  ).populate({ path: 'user', select: 'name email role' });

  const previousStatus = profile.approvalStatus;
  if (previousStatus !== status) {
    emitDriverUpdated(status === DRIVER_APPROVAL_STATUS.APPROVED ? 'approved' : 'rejected', updated, {
      previousStatus,
    });
  }

  return serializeDriverProfile(updated);
}
