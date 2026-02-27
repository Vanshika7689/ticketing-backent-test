import express from "express";
import {
  createTicket,
  getTickets,
  getTicketById,
} from "../controllers/ticketController.js";
import authMiddleware from "../middleware/authMiddleware.js";
import projectAccessMiddleware from "../middleware/projectAccessMiddleware.js";

import upload from "../middleware/uploadMiddleware.js";

const router = express.Router();

router.use(authMiddleware); // All routes require auth

// Create Ticket
router.post("/", upload.array("attachments", 5), createTicket); // Allow up to 5 attachments

// Get Tickets (RBAC filtered)
router.get("/", getTickets);
router.get("/:id", getTicketById);

import {
  updateStatus,
  deleteTicket,
  updateAssignmentStatus,
} from "../controllers/ticketController.js";
router.patch("/:id/status", authMiddleware, updateStatus);
router.patch("/:id/assignment-status", authMiddleware, updateAssignmentStatus);
router.delete("/:id", authMiddleware, deleteTicket);

import {
  assignTicket,
  unassignTicket,
} from "../controllers/ticketController.js";
router.post("/:id/assign", authMiddleware, assignTicket);
router.post("/:id/unassign", authMiddleware, unassignTicket);

import {
  addWorkLog,
  getWorkLogs,
  addNote,
  getNotes,
  getActivityLogs,
} from "../controllers/ticketController.js";
router.post("/:id/work-logs", authMiddleware, addWorkLog);
router.get("/:id/work-logs", authMiddleware, getWorkLogs);
router.get("/:id/activity-logs", authMiddleware, getActivityLogs);

router.post(
  "/:id/notes",
  authMiddleware,
  upload.array("attachments", 5),
  addNote,
);
router.get("/:id/notes", authMiddleware, getNotes);

import {
  escalateTicket,
  approveEscalation,
} from "../controllers/ticketEscalationController.js";
router.post("/:id/escalate", authMiddleware, escalateTicket);
router.post("/escalations/:id/approve", authMiddleware, approveEscalation);

import { uploadAttachment } from "../controllers/attachmentController.js";
router.post(
  "/:id/attachments",
  authMiddleware,
  upload.single("file"),
  uploadAttachment,
);

export default router;
