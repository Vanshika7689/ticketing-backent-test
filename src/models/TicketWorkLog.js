import mongoose from "mongoose";

const ticketWorkLogSchema = new mongoose.Schema(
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
    date: {
      type: Date,
      required: true,
    },
    hours: {
      type: Number,
      required: true,
      min: 0,
    },
    description: {
      type: String,
      required: true,
    },
  },
  { timestamps: true },
);

// Indexes
ticketWorkLogSchema.index({ ticket: 1, date: -1 });
ticketWorkLogSchema.index({ user: 1, date: -1 });

export default mongoose.model("TicketWorkLog", ticketWorkLogSchema);
