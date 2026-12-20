import mongoose from 'mongoose';

const messageOutboxSchema = new mongoose.Schema(
  {
    channel: { type: String, enum: ['sms', 'email', 'push'], required: true },
    provider: { type: String, default: 'mock' },
    to: { type: String, default: null },
    subject: { type: String, default: null },
    body: { type: String, required: true },
    meta: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  {
    timestamps: true,
    versionKey: false,
    toJSON: {
      transform(_doc, ret) {
        ret.id = ret._id.toString();
        delete ret._id;
        return ret;
      },
    },
  },
);

messageOutboxSchema.index({ channel: 1, createdAt: -1 });

export const MessageOutbox = mongoose.model('MessageOutbox', messageOutboxSchema);
