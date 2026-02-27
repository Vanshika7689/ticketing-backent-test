import mongoose from "mongoose";

const ticketAttachmentSchema = new mongoose.Schema(
  {
    ticket: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Ticket",
      required: true,
    },
    note: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "TicketNote",
      // Optional: if attached to a specific note
    },
    uploader: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    filename: {
      type: String,
      required: true,
    },
    originalName: {
      type: String,
      required: true,
    },
    mimeType: {
      type: String,
    },
    sizeBytes: {
      type: Number,
    },
    path: {
      type: String,
      required: true, // S3 URL or local path
    },
  },
  { timestamps: true },
);

ticketAttachmentSchema.index({ ticket: 1 });

export default mongoose.model("TicketAttachment", ticketAttachmentSchema);
