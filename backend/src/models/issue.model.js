import mongoose from 'mongoose';

const issueSchema = new mongoose.Schema(
  {
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    reporter: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    reporterRole: { type: String, enum: ['customer', 'driver', 'admin'], required: true },
    type: { type: String, enum: ['sos', 'payment', 'driver_behaviour', 'other'], required: true },
    message: { type: String, required: true, trim: true, maxlength: 500 },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    status: { type: String, enum: ['open', 'resolved'], default: 'open', index: true },
    resolutionNote: { type: String, default: null, trim: true, maxlength: 500 },
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    resolvedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

issueSchema.index({ status: 1, createdAt: -1 });

export const Issue = mongoose.model('Issue', issueSchema);