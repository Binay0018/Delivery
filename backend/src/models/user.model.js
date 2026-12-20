import mongoose from 'mongoose';
import { ALL_ROLES, ROLES } from '../constants/roles.js';

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      minlength: [2, 'Name must be at least 2 characters'],
      maxlength: [80, 'Name must be at most 80 characters'],
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: [254, 'Email must be at most 254 characters'],
    },
    passwordHash: {
      type: String,
      required: [true, 'Password hash is required'],
      // Never returned by queries unless explicitly selected with .select('+passwordHash')
      select: false,
    },
    role: {
      type: String,
      enum: {
        values: ALL_ROLES,
        message: 'Role must be one of: {VALUES}',
      },
      default: ROLES.CUSTOMER,
      required: true,
    },
    savedAddresses: {
      type: [
        new mongoose.Schema(
          {
            label: { type: String, trim: true, maxlength: 40, default: '' },
            address: { type: String, trim: true, maxlength: 240, required: true },
            lat: { type: Number, min: -90, max: 90 },
            lng: { type: Number, min: -180, max: 180 },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
  },
  {
    timestamps: true,
    versionKey: false,
    toJSON: {
      transform(_doc, ret) {
        ret.id = ret._id.toString();
        delete ret._id;
        delete ret.passwordHash;
        return ret;
      },
    },
  },
);

// Speeds up the admin user list when filtering by role and sorting by newest.
userSchema.index({ role: 1, createdAt: -1 });

export const User = mongoose.model('User', userSchema);
