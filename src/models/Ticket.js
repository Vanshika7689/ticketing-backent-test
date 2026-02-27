import mongoose from "mongoose";

const ticketSchema = new mongoose.Schema(
  {
    ticketSerialId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },

    // Core Info
    title: {
      type: String,
      required: true,
      trim: true,
    },

    description: {
      type: String,
      required: true,
    },

    attachments: [
      {
        name: String,
        path: String,
        type: { type: String },
      },
    ],

    project: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Project",
      required: true,
      index: true,
    },

    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "TicketCategory",
      required: true,
      index: true,
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    priority: {
      type: String,
      enum: ["low", "medium", "high", "urgent"],
      required: true,
    },

    status: {
      type: String,
      enum: ["open", "in_progress", "waiting_for_info", "resolved", "closed"],
      default: "open",
      index: true,
    },

    // SLA Snapshot (IMMUTABLE)
    responseTimeHoursAtCreation: {
      type: Number,
      required: true,
      immutable: true,
    },

    resolutionTimeHoursAtCreation: {
      type: Number,
      required: true,
      immutable: true,
    },

    // Due Dates (IMMUTABLE)
    responseDueAt: {
      type: Date,
      required: true,
      index: true,
      immutable: true,
    },

    resolutionDueAt: {
      type: Date,
      required: true,
      index: true,
      immutable: true,
    },

    // Runtime SLA tracking
    firstResponseAt: {
      type: Date,
    },

    firstRespondedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },

    responseSLABreached: {
      type: Boolean,
      default: false,
      index: true,
    },

    resolutionSLABreached: {
      type: Boolean,
      default: false,
      index: true,
    },

    responseDelayMs: {
      type: Number,
      default: 0,
    },

    resolutionDelayMs: {
      type: Number,
      default: 0,
    },

    // Pause logic
    slaPausedAt: {
      type: Date,
    },

    totalPauseDurationMs: {
      type: Number,
      default: 0,
    },

    reopenedCount: {
      type: Number,
      default: 0,
    },

    resolvedAt: Date,
    closedAt: Date,
  },
  { timestamps: true },
);

export default mongoose.model("Ticket", ticketSchema);
