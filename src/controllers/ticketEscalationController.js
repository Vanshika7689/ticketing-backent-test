import TicketEscalation from "../models/TicketEscalation.js";
import Ticket from "../models/Ticket.js";
import Notification from "../models/Notification.js";
import TicketActivityLog from "../models/TicketActivityLog.js";
import ProjectMember from "../models/ProjectMember.js";
import User from "../models/User.js";
import { getIO } from "../socket.js";

// POST /tickets/:id/escalate
export const escalateTicket = async (req, res) => {
  try {
    const { id: ticketId } = req.params;
    const { reason, level = 1 } = req.body;
    const userId = req.user.id;
    const userRole = req.user.role;

    // 1. Validate Ticket
    const ticket = await Ticket.findById(ticketId);
    if (!ticket) return res.status(404).json({ message: "Ticket not found" });

    // Logic:
    // If Employee -> Status = "pending", Notify Team Lead only.
    // If Team Lead -> Status = "approved", Notify Admin.

    let initialStatus = "pending";
    if (userRole === "team_lead" || userRole === "admin") {
      initialStatus = "approved"; // If TL/Admin escalate, it's pre-approved
    }

    // 2. Create Escalation Record
    const escalation = await TicketEscalation.create({
      ticket: ticketId,
      escalatedBy: userId,
      reason,
      level,
      status: initialStatus,
    });

    // 3. Log Activity
    const levelStr = level === 2 ? "Admin" : "Team Lead";
    await TicketActivityLog.create({
      ticket: ticketId,
      changedBy: userId,
      fieldChanged: "escalation",
      oldValue: "normal",
      newValue: `Escalation requested to ${levelStr} (${initialStatus}): ${reason}`,
    });

    // 4. Notify Relevant People
    let recipients = [];

    if (initialStatus === "pending") {
      // Directed to Team Leads (Even for Admin level 2, it must pass TL first)
      const teamLeads = await ProjectMember.find({
        project: ticket.project,
        roleInProject: "team_lead",
      });
      recipients = teamLeads.map((m) => m.user);
    } else {
      // Status is approved (or direct escalation from TL), notify Admins
      const admins = await User.find({ role: "admin" });
      recipients = admins.map((u) => u._id);
    }

    const uniqueRecipients = [
      ...new Set(recipients.map((id) => id.toString())),
    ];

    const notificationsToInsert = uniqueRecipients.map((recipientId) => ({
      user: recipientId,
      ticket: ticketId,
      type: "escalation_request",
      message:
        initialStatus === "pending"
          ? `Escalation REQUEST for ticket ${ticket.ticketSerialId} to ${levelStr}. Reason: ${reason}`
          : `Ticket ${ticket.ticketSerialId} has been ESCALATED. Reason: ${reason}`,
      data: { escalationId: escalation._id },
    }));

    if (notificationsToInsert.length > 0) {
      const createdNotifications = await Notification.insertMany(
        notificationsToInsert,
      );

      // Emit socket event to each recipient
      try {
        const io = getIO();
        createdNotifications.forEach((notif) => {
          io.to(notif.user.toString()).emit("newNotification", notif);
        });
      } catch (err) {
        console.error("Socket emit notification error:", err);
      }
    }

    res.status(201).json({ message: "Escalation processed", escalation });
  } catch (error) {
    console.error("Escalation Error:", error);
    res.status(500).json({ message: "Server error", error: error.message });
  }
};

// POST /escalations/:id/approve
export const approveEscalation = async (req, res) => {
  try {
    const { id: escalationId } = req.params; // This is the ESCALATION ID, not Ticket ID
    const { action } = req.body; // 'approve' or 'reject'
    const userId = req.user.id;

    const escalation =
      await TicketEscalation.findById(escalationId).populate("ticket");
    if (!escalation)
      return res.status(404).json({ message: "Escalation not found" });

    if (
      escalation.status !== "pending" &&
      escalation.status !== "pending_admin"
    ) {
      return res.status(400).json({ message: "Escalation is not pending" });
    }

    // Verify user is authorized to approve this escalation level based on current status
    if (escalation.status === "pending_admin") {
      if (req.user.role !== "admin") {
        return res
          .status(403)
          .json({ message: "This escalation requires Admin approval" });
      }
    } else {
      // status is "pending", which means it's awaiting Team Lead
      const membership = await ProjectMember.findOne({
        project: escalation.ticket.project,
        user: userId,
        roleInProject: "team_lead",
      });

      if (!membership && req.user.role !== "admin") {
        return res.status(403).json({
          message: "Not authorized to approve escalations for this project",
        });
      }
    }

    if (action === "approve") {
      let notificationsToInsert = [];

      if (escalation.status === "pending" && escalation.level === 2) {
        // TL approves an Admin-bound escalation. Move to next step:
        escalation.status = "pending_admin";

        const admins = await User.find({ role: "admin" });
        notificationsToInsert = admins.map((u) => ({
          user: u._id,
          ticket: escalation.ticket._id,
          type: "escalation_request",
          message: `Escalation to Admin for Ticket ${escalation.ticket.ticketSerialId} APPROVED by Team Lead. Awaiting your approval.`,
          data: { escalationId: escalation._id },
        }));

        await TicketActivityLog.create({
          ticket: escalation.ticket._id,
          changedBy: userId,
          fieldChanged: "escalation_status",
          oldValue: "pending",
          newValue: "pending_admin",
        });
      } else {
        // Otherwise, it's a final approval (either Level 1 by TL, or final Level 2 by Admin)
        escalation.status = "approved";

        // Notify Admins that a TL approved a Level 1 SLA escalation (FYI)
        if (escalation.level === 1) {
          const admins = await User.find({ role: "admin" });
          notificationsToInsert = admins.map((u) => ({
            user: u._id,
            ticket: escalation.ticket._id,
            type: "sla_breach",
            message: `Ticket ${escalation.ticket.ticketSerialId} ESCALATION APPROVED by TL. Reason: ${escalation.reason}`,
            data: { escalationId: escalation._id },
          }));
        }

        // Notify the requester that their escalation was approved fully
        notificationsToInsert.push({
          user: escalation.escalatedBy,
          ticket: escalation.ticket._id,
          type: "info",
          message: `Your escalation request for ${escalation.ticket.ticketSerialId} was fully APPROVED.`,
        });

        await TicketActivityLog.create({
          ticket: escalation.ticket._id,
          changedBy: userId,
          fieldChanged: "escalation_status",
          oldValue: escalation.status,
          newValue: "approved",
        });
      }

      // Handle socket emitting for notifications generated above
      if (notificationsToInsert.length > 0) {
        const createdNotifications = await Notification.insertMany(
          notificationsToInsert,
        );
        try {
          const io = getIO();
          createdNotifications.forEach((notif) => {
            io.to(notif.user.toString()).emit("newNotification", notif);
          });
        } catch (err) {
          console.error("Socket emit notification error:", err);
        }
      }
    } else if (action === "reject") {
      if (escalation.status === "pending" && escalation.level === 2) {
        escalation.status = "rejected_by_tl";
      } else {
        escalation.status = "rejected";
      }

      // Notify the requester (employee)
      const notif = await Notification.create({
        user: escalation.escalatedBy,
        ticket: escalation.ticket._id,
        type: "info",
        message: `Your escalation request for ${escalation.ticket.ticketSerialId} was REJECTED.`,
      });

      try {
        getIO()
          .to(escalation.escalatedBy.toString())
          .emit("newNotification", notif);
      } catch (err) {
        console.error("Socket emit notification error:", err);
      }

      await TicketActivityLog.create({
        ticket: escalation.ticket._id,
        changedBy: userId,
        fieldChanged: "escalation_status",
        oldValue:
          escalation.status === "rejected_by_tl" ? "pending" : "pending_admin", // Roughly
        newValue: escalation.status,
      });
    } else {
      return res.status(400).json({ message: "Invalid action" });
    }

    await escalation.save();
    res.json({ message: `Escalation ${action}d`, escalation });
  } catch (error) {
    console.error("Approval Error:", error);
    res.status(500).json({ message: "Server error", error: error.message });
  }
};
