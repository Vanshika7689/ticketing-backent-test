import mongoose from "mongoose";

const ticketEscalationSchema = new mongoose.Schema(
  {
    ticket: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Ticket",
      required: true,
    },
    escalatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    escalatedTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User", // Optional: direct user or maybe a role level?
      // User diag says "To whom". So likely a user.
    },
    reason: {
      type: String,
      required: true,
    },
    level: {
      type: Number, // 1, 2, 3?
      default: 1,
    },
    status: {
      type: String,
      enum: [
        "pending",
        "pending_admin",
        "approved",
        "rejected",
        "rejected_by_tl",
        "resolved",
      ],
      default: "pending",
    },
    resolvedAt: Date,
    resolvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
  },
  { timestamps: true },
);

ticketEscalationSchema.index({ ticket: 1 });

export default mongoose.model("TicketEscalation", ticketEscalationSchema);
