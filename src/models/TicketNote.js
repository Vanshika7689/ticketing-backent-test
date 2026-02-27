import mongoose from "mongoose";

const ticketNoteSchema = new mongoose.Schema(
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
    text: {
      type: String,
      required: function () {
        // Text is only required if there are no attachments
        return !this.attachments || this.attachments.length === 0;
      },
    },
    isInternal: {
      type: Boolean,
      default: false, // Default to public? Or internal?
      // User diag has "Internal Note" and "Public Note".
      // Let's default to false (Public) as per typical helpdesk, user fills it.
      // But for employees, maybe default Internal?
      // Let's just require it or default false.
    },
    attachments: [
      {
        name: String,
        path: String,
        type: { type: String },
      },
    ],
  },
  { timestamps: true },
);

ticketNoteSchema.index({ ticket: 1, createdAt: 1 });

export default mongoose.model("TicketNote", ticketNoteSchema);
