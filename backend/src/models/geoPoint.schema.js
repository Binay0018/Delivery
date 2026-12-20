import mongoose from 'mongoose';

/**
 * GeoJSON Point stored as [longitude, latitude] — the order MongoDB's
 * 2dsphere index expects (note: longitude first).
 */
export const geoPointSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ['Point'],
      default: 'Point',
      required: true,
    },
    coordinates: {
      type: [Number],
      required: true,
      validate: {
        validator: (value) =>
          Array.isArray(value) && value.length === 2 && value.every(Number.isFinite),
        message: 'Coordinates must be [lng, lat]',
      },
    },
  },
  { _id: false },
);
