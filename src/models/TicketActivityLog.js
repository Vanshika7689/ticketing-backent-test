import mongoose from "mongoose";

const ticketActivityLogSchema = new mongoose.Schema(
  {
    ticket: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Ticket",
      required: true,
    },
    changedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    fieldChanged: { type: String, required: true }, // e.g., "status", "priority", "creation"
    oldValue: { type: String, default: "" },
    newValue: { type: String, default: "" },
  },
  { timestamps: { createdAt: "createdAt", updatedAt: false } },
);

export default mongoose.model("TicketActivityLog", ticketActivityLogSchema);
