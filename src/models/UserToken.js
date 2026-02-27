import mongoose from "mongoose";

const userTokenSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    token: {
      type: String,
      required: true,
    },
    type: {
      type: String,
      enum: ["refresh", "reset_password", "email_verification"],
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    isBlacklisted: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true },
);

userTokenSchema.index({ token: 1 });
userTokenSchema.index({ user: 1, type: 1 });
userTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 }); // Auto-delete expired tokens

export default mongoose.model("UserToken", userTokenSchema);
