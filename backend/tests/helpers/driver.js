import mongoose from 'mongoose';
import { DRIVER_APPROVAL_STATUS } from '../../src/constants/driver.js';
import { DriverProfile } from '../../src/models/driverProfile.model.js';

export async function ensureApprovedDriverProfile(driverId, { vehicleType = 'two_wheeler' } = {}) {
  if (!mongoose.isValidObjectId(driverId)) return null;
  return DriverProfile.findOneAndUpdate(
    { user: driverId },
    {
      $set: {
        user: driverId,
        approvalStatus: DRIVER_APPROVAL_STATUS.APPROVED,
        vehicleType,
        vehicleNumber: `TEST-${String(driverId).slice(-6).toUpperCase()}`,
        isOnline: false,
      },
      $setOnInsert: {
        documents: [],
      },
    },
    { upsert: true, returnDocument: 'after', runValidators: true },
  );
}
