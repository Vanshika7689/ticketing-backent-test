import mongoose from "mongoose";

const ticketSLASchema = new mongoose.Schema(
  {
    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "TicketCategory",
      required: true,
    },
    priority: {
      type: String,
      enum: ["low", "medium", "high", "urgent"],
      required: true,
    },
    responseTimeHours: {
      type: Number,
      required: true,
      min: 0,
    },
    resolutionTimeHours: {
      type: Number,
      required: true,
      min: 0,
    },
  },
  { timestamps: true },
);

// UNIQUE (category, priority)
ticketSLASchema.index({ category: 1, priority: 1 }, { unique: true });

export default mongoose.model("TicketSLA", ticketSLASchema);
