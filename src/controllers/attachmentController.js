import TicketAttachment from "../models/TicketAttachment.js";
import Ticket from "../models/Ticket.js";

// POST /tickets/:id/attachments
// Assumes Multer middleware has already processed the file and put it in req.file
export const uploadAttachment = async (req, res) => {
  try {
    const { id: ticketId } = req.params;
    const { noteId } = req.body; // Optional: Link to a specific note
    const userId = req.user.id;

    if (!req.file) {
      return res.status(400).json({ message: "No file uploaded" });
    }

    // 1. Validate Ticket
    const ticket = await Ticket.findById(ticketId);
    if (!ticket) {
      return res.status(404).json({ message: "Ticket not found" });
    }

    // 2. Create Attachment Record
    const attachment = await TicketAttachment.create({
      ticket: ticketId,
      note: noteId || null,
      uploader: userId,
      filename: req.file.originalname,
      fileType: req.file.mimetype,
      fileSize: req.file.size,
      url: req.file.path, // Local path for now. In prod, this would be S3 URL.
    });

    res.status(201).json({ message: "File uploaded successfully", attachment });
  } catch (error) {
    console.error("Upload Error:", error);
    res
      .status(500)
      .json({ message: "Server error uploading file", error: error.message });
  }
};
