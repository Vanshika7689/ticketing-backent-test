import mongoose from "mongoose";

const ticketCategorySchema = new mongoose.Schema(
  {
    project: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Project",
      // Optional: If null, it's a GLOBAL category
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      default: "",
    },
    status: {
      type: String,
      default: "active",
      enum: ["active", "inactive"],
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  { timestamps: { createdAt: "createdAt", updatedAt: false } },
);

// Unique category name per project
ticketCategorySchema.index({ project: 1, name: 1 }, { unique: true });

export default mongoose.model("TicketCategory", ticketCategorySchema);
