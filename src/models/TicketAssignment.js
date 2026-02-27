import mongoose from "mongoose";

const ticketAssignmentSchema = new mongoose.Schema(
  {
    ticket: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Ticket",
      required: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    assignedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    assignedAt: {
      type: Date,
      default: Date.now,
      required: true,
    },
    removedAt: {
      type: Date,
      default: null,
    },
    status: {
      type: String,
      enum: ["assigned", "in_progress", "resolved"],
      default: "assigned",
    },
  },
  { timestamps: true },
);

// Indexes for performance
// Indexes for performance
ticketAssignmentSchema.index(
  { ticket: 1, user: 1, removedAt: 1 },
  { unique: true },
); // Allows multiple assignments for same user ONLY if removedAt is different (or null).
// Ideally, we want unique ONLY when removedAt is null.
// But mongo partial index is best:
// ticketAssignmentSchema.index({ ticket: 1, user: 1 }, { unique: true, partialFilterExpression: { removedAt: null } });

ticketAssignmentSchema.index({ ticket: 1 });
ticketAssignmentSchema.index({ user: 1 });
ticketAssignmentSchema.index({ user: 1, removedAt: 1 }); // For finding active tickets for a user

export default mongoose.model("TicketAssignment", ticketAssignmentSchema);
