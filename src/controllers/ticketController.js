import { getIO } from "../socket.js";
import Ticket from "../models/Ticket.js";
import Project from "../models/Project.js";
import TicketCategory from "../models/TicketCategory.js";
import TicketSLA from "../models/TicketSLA.js";
import TicketActivityLog from "../models/TicketActivityLog.js";
import ProjectMember from "../models/ProjectMember.js";
import TicketAssignment from "../models/TicketAssignment.js";
import TicketWorkLog from "../models/TicketWorkLog.js";
import TicketNote from "../models/TicketNote.js";
import TicketEscalation from "../models/TicketEscalation.js";
import Notification from "../models/Notification.js";

// --- TICKET CONTROLLER ---

export const createTicket = async (req, res) => {
  try {
    const {
      title,
      description,
      priority,
      project: projectId,
      category: categoryId,
    } = req.body;
    const userId = req.user.id;
    const userRole = req.user.role;

    const project = await Project.findById(projectId);
    if (!project) return res.status(404).json({ message: "Project not found" });

    let isAuthorized = false;
    if (userRole === "admin") isAuthorized = true;
    else if (userRole === "client" && project.client.toString() === userId)
      isAuthorized = true;
    else {
      const membership = await ProjectMember.findOne({
        project: projectId,
        user: userId,
      });
      if (membership) isAuthorized = true;
    }

    if (!isAuthorized) {
      return res.status(403).json({
        message: "You are not authorized to create tickets for this project",
      });
    }

    const category = await TicketCategory.findOne({
      _id: categoryId,
      $or: [{ project: projectId }, { project: null }],
    });
    if (!category)
      return res
        .status(404)
        .json({ message: "Category not found in this project" });

    const sla = await TicketSLA.findOne({ category: categoryId, priority });
    if (!sla) {
      return res.status(400).json({
        message: `No SLA policy found for category '${category.name}' and priority '${priority}'`,
      });
    }

    const updatedProject = await Project.findByIdAndUpdate(
      projectId,
      { $inc: { ticketCounter: 1 } },
      { new: true },
    );

    const serialId = `${updatedProject.projectCode}-${updatedProject.ticketCounter}`;

    const now = new Date();
    const responseDueAt = new Date(
      now.getTime() + sla.responseTimeHours * 60 * 60 * 1000,
    );
    const resolutionDueAt = new Date(
      now.getTime() + sla.resolutionTimeHours * 60 * 60 * 1000,
    );

    const attachments = req.files
      ? req.files.map((file) => ({
          name: file.originalname,
          path: file.path,
          type: file.mimetype,
        }))
      : [];

    const newTicket = new Ticket({
      ticketSerialId: serialId,
      title,
      description,
      priority,
      status: "open",
      project: projectId,
      category: categoryId,
      createdBy: userId,
      responseTimeHoursAtCreation: sla.responseTimeHours,
      resolutionTimeHoursAtCreation: sla.resolutionTimeHours,
      responseDueAt,
      resolutionDueAt,
      attachments, // Add attachments
      history: [
        {
          action: "created",
          performedBy: userId,
          timestamp: now,
          details: "Ticket created via API",
        },
      ],
    });

    await newTicket.save();

    await TicketActivityLog.create({
      ticket: newTicket._id,
      changedBy: userId,
      fieldChanged: "creation",
      oldValue: "non-existent",
      newValue: "created",
    });

    // --- NOTIFICATION LOGIC ---
    // User created a ticket -> Notify the Project Team Lead(s)
    // Find Team Lead(s) for this project
    const teamLeads = await ProjectMember.find({
      project: projectId,
      roleInProject: "team_lead",
    }).select("user");

    const notificationsToCreate = teamLeads.map((lead) => ({
      user: lead.user,
      type: "system",
      message: `New Ticket #${serialId} created in project ${project.name}`,
      data: { ticketId: newTicket._id, projectId: project._id },
    }));

    if (notificationsToCreate.length > 0) {
      await Notification.insertMany(notificationsToCreate);
    }

    // --- SOCKET EMISSION ---
    try {
      const io = getIO();
      const populatedTicket = await newTicket.populate(
        "project category createdBy",
      );

      // 1. Notify Admins (Global View)
      io.to("role-admin").emit("newTicket", populatedTicket);

      // 2. Notify Project Team Leads (My Team's Tickets)
      teamLeads.forEach((lead) => {
        io.to(lead.user.toString()).emit("newTicket", populatedTicket);
      });

      // 3. Notify Creator (Sync across tabs)
      io.to(userId.toString()).emit("newTicket", populatedTicket);
    } catch (err) {
      console.error("Socket emit newTicket error:", err);
    }

    res.status(201).json(newTicket);
  } catch (error) {
    res.status(500).json({
      message: "Server error creating ticket",
      error: error.message,
      stack: error.stack,
    });
  }
};

export const getTickets = async (req, res) => {
  try {
    const userId = req.user.id;
    const userRole = req.user.role;
    const { status, priority, limit = 50, page = 1 } = req.query;

    let query = {};

    if (userRole === "admin") {
      if (req.query.projectId && req.query.projectId !== "all") {
        query.project = req.query.projectId;
      }
    } else if (userRole === "client") {
      const projects = await Project.find({ client: userId }).select("_id");
      const projectIds = projects.map((p) => p._id);
      query.project = { $in: projectIds };
    } else if (userRole === "team_lead") {
      const memberships = await ProjectMember.find({
        user: userId,
        roleInProject: "team_lead",
      }).select("project");
      const projectIds = memberships.map((m) => m.project);
      query.project = { $in: projectIds };
    } else if (userRole === "employee") {
      const assignments = await TicketAssignment.find({
        user: userId,
        removedAt: null,
      }).select("ticket");

      // Log removed `Employee ${userId} has assignments:`, assignments.length;

      const ticketIds = assignments.map((a) => a.ticket);
      query._id = { $in: ticketIds };
    } else {
      return res.status(403).json({ message: "Unknown role access" });
    }

    if (status) query.status = status;
    if (priority) query.priority = priority;

    const skip = (page - 1) * limit;

    const tickets = await Ticket.find(query)
      .sort({ createdAt: -1 })
      .skip(parseInt(skip))
      .limit(parseInt(limit))
      .populate("project", "name projectCode")
      .populate("category", "name")
      .populate("createdBy", "name email");

    const resultTicketIds = tickets.map((t) => t._id);
    const resultProjectIds = [
      ...new Set(
        tickets.map((t) => t.project?._id?.toString()).filter(Boolean),
      ),
    ];

    const activeAssignments = await TicketAssignment.find({
      ticket: { $in: resultTicketIds },
      removedAt: null,
    }).populate("user", "name email role");

    // Fetch team leads for these projects
    const teamLeads = await ProjectMember.find({
      project: { $in: resultProjectIds },
      roleInProject: "team_lead",
    }).populate("user", "name email role");

    const now = new Date();
    const ticketsWithAssignees = tickets.map((ticket) => {
      const assignees = activeAssignments
        .filter((a) => a.ticket.toString() === ticket._id.toString())
        .map((a) => {
          const u = a.user
            ? a.user.toObject
              ? a.user.toObject()
              : a.user
            : {};
          return {
            ...u,
            assignmentStatus: a.status,
          };
        });

      const projectTeamLeads = teamLeads
        .filter(
          (tl) =>
            ticket.project &&
            tl.project.toString() === ticket.project._id.toString(),
        )
        .map((tl) => tl.user);

      const ticketObj = ticket.toObject();
      const isDynamicResponseBreach =
        !ticketObj.firstResponseAt &&
        ticketObj.responseDueAt &&
        new Date(ticketObj.responseDueAt) < now &&
        ["open", "in_progress", "waiting_for_info"].includes(ticketObj.status);

      const isDynamicResolutionBreach =
        ticketObj.resolutionDueAt &&
        new Date(ticketObj.resolutionDueAt) < now &&
        ["open", "in_progress", "waiting_for_info"].includes(ticketObj.status);

      return {
        ...ticketObj,
        responseSLABreached:
          ticketObj.responseSLABreached || isDynamicResponseBreach,
        resolutionSLABreached:
          ticketObj.resolutionSLABreached || isDynamicResolutionBreach,
        assignees,
        teamLeads: projectTeamLeads,
      };
    });

    const total = await Ticket.countDocuments(query);

    res.json({
      data: ticketsWithAssignees,
      meta: {
        total,
        page: parseInt(page),
        limit: parseInt(limit),
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error("Error fetching tickets:", error);
    res
      .status(500)
      .json({ message: "Server error fetching tickets", error: error.message });
  }
};

export const getTicketById = async (req, res) => {
  try {
    const { id: ticketId } = req.params;
    const userId = req.user.id;
    const userRole = req.user.role;

    const ticket = await Ticket.findById(ticketId)
      .populate("project", "name projectCode client")
      .populate("category", "name")
      .populate("createdBy", "name email");

    if (!ticket) return res.status(404).json({ message: "Ticket not found" });

    // Authorization Check
    let isAuthorized = false;
    if (userRole === "admin") isAuthorized = true;
    else if (userRole === "client") {
      const project = await Project.findById(ticket.project);
      if (project.client.toString() === userId) isAuthorized = true;
    } else if (userRole === "team_lead" || userRole === "employee") {
      // Check project membership for TL
      // Check assignment or project membership for Employee?
      // Simplest: Check project membership for both for READ access to details?
      // Or strictly assignments for employee?
      // Task said: "Employee: STRICTLY Assigned tickets only".

      if (userRole === "team_lead") {
        const membership = await ProjectMember.findOne({
          project: ticket.project,
          user: userId,
          roleInProject: "team_lead",
        });
        if (membership) isAuthorized = true;
      } else {
        // Employee: Check assignment
        const assignment = await TicketAssignment.findOne({
          ticket: ticketId,
          user: userId,
          removedAt: null,
        });
        if (assignment) isAuthorized = true;
        // OR: Allow viewing if they are project member?
        // Usually employees can see tickets in their project even if not assigned, to pick them up?
        // But valid requirement "STRICTLY Assigned".
        // Let's stick to assignment OR verify with ProjectMember if we want open access.
        // Given "Unassigned view" is blocked, maybe Read is restricted.
        // User's prompt implies "Unassigned view" is blocked in LIST, but maybe Details is ok if they have ID?
        // Let's be strict for now.
      }
    }

    if (!isAuthorized) {
      return res
        .status(403)
        .json({ message: "Not authorized to view this ticket" });
    }

    // Fetch Assignments
    const assignments = await TicketAssignment.find({
      ticket: ticketId,
      removedAt: null,
    }).populate("user", "name email role");

    // Fetch Escalation Status (Active Only)
    // We expect TicketEscalation to be imported at the top of the file
    const escalation = await TicketEscalation.findOne({
      ticket: ticketId,
      status: { $in: ["pending", "pending_admin", "approved", "active"] },
    }).sort({ createdAt: -1 });

    const ticketObj = ticket.toObject();
    const now = new Date();

    const isDynamicResponseBreach =
      !ticketObj.firstResponseAt &&
      ticketObj.responseDueAt &&
      new Date(ticketObj.responseDueAt) < now &&
      ["open", "in_progress", "waiting_for_info"].includes(ticketObj.status);

    const isDynamicResolutionBreach =
      ticketObj.resolutionDueAt &&
      new Date(ticketObj.resolutionDueAt) < now &&
      ["open", "in_progress", "waiting_for_info"].includes(ticketObj.status);

    ticketObj.responseSLABreached =
      ticketObj.responseSLABreached || isDynamicResponseBreach;
    ticketObj.resolutionSLABreached =
      ticketObj.resolutionSLABreached || isDynamicResolutionBreach;

    ticketObj.assignees = assignments.map((a) => {
      const u = a.user ? (a.user.toObject ? a.user.toObject() : a.user) : {};
      return {
        ...u,
        assignmentStatus: a.status,
      };
    });
    ticketObj.escalation = escalation;

    res.json(ticketObj);
  } catch (error) {
    console.error("Error fetching ticket:", error);
    res.status(500).json({ message: "Server error", error: error.message });
  }
};

export const assignTicket = async (req, res) => {
  try {
    const { id: ticketId } = req.params;
    const { assigneeId } = req.body;
    const userId = req.user.id;
    const userRole = req.user.role;

    const ticket = await Ticket.findById(ticketId);
    if (!ticket) return res.status(404).json({ message: "Ticket not found" });

    let isAuthorized = false;
    if (userRole === "admin") isAuthorized = true;
    else if (userRole === "team_lead") {
      const membership = await ProjectMember.findOne({
        project: ticket.project,
        user: userId,
        roleInProject: "team_lead",
      });
      if (membership) isAuthorized = true;
    }

    if (!isAuthorized) {
      return res
        .status(403)
        .json({ message: "Not authorized to assign tickets for this project" });
    }

    const assigneeMembership = await ProjectMember.findOne({
      project: ticket.project,
      user: assigneeId,
    });
    if (!assigneeMembership) {
      return res
        .status(400)
        .json({ message: "Assignee is not a member of this project" });
    }

    const existingAssignment = await TicketAssignment.findOne({
      ticket: ticketId,
      user: assigneeId,
      removedAt: null,
    });

    if (existingAssignment) {
      return res
        .status(400)
        .json({ message: "User is already assigned to this ticket" });
    }

    const result = await TicketAssignment.create({
      ticket: ticketId,
      user: assigneeId,
      assignedBy: userId,
    });

    await TicketActivityLog.create({
      ticket: ticketId,
      changedBy: userId,
      fieldChanged: "assignment",
      oldValue: "",
      newValue: `Assigned to user ${assigneeId}`,
    });

    // Notify Assignee
    await Notification.create({
      user: assigneeId,
      type: "system",
      message: `You have been assigned to Ticket #${ticket.ticketSerialId}`,
      data: { ticketId: ticketId, projectId: ticket.project },
    });

    res.status(200).json(result);
  } catch (error) {
    console.error("Error assigning ticket:", error);
    res
      .status(500)
      .json({ message: "Server error assigning ticket", error: error.message });
  }
};

export const unassignTicket = async (req, res) => {
  try {
    const { id: ticketId } = req.params;
    const { assigneeId } = req.body;
    const userId = req.user.id;
    const userRole = req.user.role;

    const ticket = await Ticket.findById(ticketId);
    if (!ticket) return res.status(404).json({ message: "Ticket not found" });

    let isAuthorized = false;
    if (userRole === "admin") isAuthorized = true;
    else if (userRole === "team_lead") {
      const membership = await ProjectMember.findOne({
        project: ticket.project,
        user: userId,
        roleInProject: "team_lead",
      });
      if (membership) isAuthorized = true;
    }

    if (!isAuthorized) {
      return res
        .status(403)
        .json({ message: "Not authorized to unassign tickets" });
    }

    const assignment = await TicketAssignment.findOne({
      ticket: ticketId,
      user: assigneeId,
      removedAt: null,
    });
    if (!assignment) {
      return res
        .status(404)
        .json({ message: "Active assignment not found for this user" });
    }

    assignment.removedAt = new Date();
    await assignment.save();

    await TicketActivityLog.create({
      ticket: ticketId,
      changedBy: userId,
      fieldChanged: "assignment",
      oldValue: `Assigned to user ${assigneeId}`,
      newValue: "Unassigned",
    });

    // Notify Assignee about Unassignment
    const notification = await Notification.create({
      user: assigneeId,
      type: "system",
      message: `You have been removed from Ticket #${ticket.ticketSerialId}`,
      data: { ticketId: ticketId, projectId: ticket.project },
    });
    try {
      const io = getIO();
      io.to(assigneeId.toString()).emit("newNotification", notification);
    } catch (err) {
      console.error("Socket error emitting notification:", err);
    }

    res.status(200).json({ message: "User unassigned successfully" });
  } catch (error) {
    console.error("Error unassigning ticket:", error);
    res.status(500).json({
      message: "Server error unassigning ticket",
      error: error.message,
    });
  }
};

export const addNote = async (req, res) => {
  try {
    const { id: ticketId } = req.params;
    const { text, isInternal } = req.body;
    const userId = req.user.id;
    const userRole = req.user.role;

    const attachments = req.files
      ? req.files.map((file) => ({
          name: file.originalname,
          path: file.path,
          type: file.mimetype,
        }))
      : [];

    if (!text && attachments.length === 0)
      return res.status(400).json({ message: "Note text is required" });

    const ticket = await Ticket.findById(ticketId);
    if (!ticket) return res.status(404).json({ message: "Ticket not found" });

    if (userRole === "client" && isInternal) {
      return res
        .status(403)
        .json({ message: "Clients cannot create internal notes" });
    }

    const note = await TicketNote.create({
      ticket: ticketId,
      user: userId,
      text,
      isInternal: isInternal === "true" || isInternal === true,
      attachments,
    });

    await TicketActivityLog.create({
      ticket: ticketId,
      changedBy: userId,
      fieldChanged: "note",
      oldValue: "",
      newValue: `Added ${isInternal ? "internal" : "public"} note`,
    });

    const updateData = { updatedAt: new Date() };

    // SLA: Capture First Response Time
    // Condition: Not a client, Public Note, and First Response not yet recorded
    const isPublic = isInternal === "false" || isInternal === false;
    if (userRole !== "client" && isPublic && !ticket.firstResponseAt) {
      const now = new Date();
      updateData.firstResponseAt = now;
      updateData.firstRespondedBy = userId;
      updateData.responseDelayMs =
        now.getTime() - new Date(ticket.createdAt).getTime();

      // Check if breached (if response is late)
      if (now > ticket.responseDueAt) {
        updateData.responseSLABreached = true;
      }
    }

    await Ticket.findByIdAndUpdate(ticketId, updateData);

    // Populate user for socket and response
    await note.populate("user", "name role");

    try {
      const io = getIO();

      // Notify about note in chat
      io.to(ticketId).emit("newNote", note);

      // --- BELL NOTIFICATIONS FOR NOTES ---
      const notificationsToCreate = [];

      // Find assignees
      const activeAssignments = await TicketAssignment.find({
        ticket: ticketId,
        removedAt: null,
      }).select("user");
      const assigneeIds = activeAssignments.map((a) => a.user.toString());

      // If note is public and user is not reporter, notify reporter
      const isPublicNote = isInternal === "false" || isInternal === false;
      if (isPublicNote && userId !== ticket.createdBy.toString()) {
        notificationsToCreate.push({
          user: ticket.createdBy,
          type: "new_comment",
          message: `New public note on Ticket #${ticket.ticketSerialId} by ${note.user.name}`,
          data: { ticketId: ticketId, projectId: ticket.project },
        });
      }

      // Notify all assignees except the one who wrote the note
      assigneeIds.forEach((assigneeId) => {
        if (assigneeId !== userId) {
          notificationsToCreate.push({
            user: assigneeId,
            type: "new_comment",
            message: `New ${!isPublicNote ? "internal" : "public"} note on Ticket #${ticket.ticketSerialId} by ${note.user.name}`,
            data: { ticketId: ticketId, projectId: ticket.project },
          });
        }
      });

      if (notificationsToCreate.length > 0) {
        const createdNotifs = await Notification.insertMany(
          notificationsToCreate,
        );
        createdNotifs.forEach((n) => {
          io.to(n.user.toString()).emit("newNotification", n);
        });
      }
    } catch (err) {
      console.error("Socket emit notification error in addNote:", err);
    }

    res.status(201).json(note);
  } catch (error) {
    console.error("Error adding note:", error);
    res
      .status(500)
      .json({ message: "Server error adding note", error: error.message });
  }
};

export const getNotes = async (req, res) => {
  try {
    const { id: ticketId } = req.params;
    const userRole = req.user.role;

    let filter = { ticket: ticketId };

    if (userRole === "client") {
      filter.isInternal = false;
    }

    const notes = await TicketNote.find(filter)
      .sort({ createdAt: 1 })
      .populate("user", "name role");

    res.json(notes);
  } catch (error) {
    console.error("Error fetching notes:", error);
    res
      .status(500)
      .json({ message: "Server error fetching notes", error: error.message });
  }
};

export const updateStatus = async (req, res) => {
  try {
    const { id: ticketId } = req.params;
    const { status } = req.body;
    const userId = req.user.id;
    const userRole = req.user.role;

    if (
      ![
        "open",
        "in_progress",
        "waiting_for_info",
        "resolved",
        "closed",
      ].includes(status)
    ) {
      return res.status(400).json({ message: "Invalid status" });
    }

    const ticket = await Ticket.findById(ticketId);
    if (!ticket) return res.status(404).json({ message: "Ticket not found" });

    // NEW LOGIC: Prevent resolving ticket if any individual assignment is not resolved
    if (status === "resolved") {
      const activeAssignments = await TicketAssignment.find({
        ticket: ticketId,
        removedAt: null,
      });

      if (activeAssignments.length > 0) {
        const notResolved = activeAssignments.filter(
          (a) => a.status !== "resolved",
        );
        if (notResolved.length > 0) {
          return res.status(400).json({
            message:
              "Cannot resolve ticket: All assigned employees must resolve their tasks first.",
          });
        }
      }
    }

    const oldStatus = ticket.status;
    ticket.status = status;

    // SLA tracking: set resolvedAt or closedAt, or clear them if reopened
    if (status === "resolved" && oldStatus !== "resolved") {
      ticket.resolvedAt = new Date();
    } else if (status === "closed" && oldStatus !== "closed") {
      ticket.closedAt = new Date();
    } else if (["open", "in_progress", "waiting_for_info"].includes(status)) {
      ticket.resolvedAt = undefined;
      ticket.closedAt = undefined;
    }

    await ticket.save();

    await TicketActivityLog.create({
      ticket: ticketId,
      changedBy: userId,
      fieldChanged: "status",
      oldValue: oldStatus,
      newValue: status,
    });

    try {
      const io = getIO();

      // --- BELL NOTIFICATIONS FOR STATUS UPDATE ---
      const notificationsToCreate = [];

      // Reporter notification
      if (ticket.createdBy.toString() !== userId) {
        notificationsToCreate.push({
          user: ticket.createdBy,
          type: "status_change",
          message: `Ticket #${ticket.ticketSerialId} status changed to ${status}`,
          data: { ticketId: ticket._id },
        });
      }

      // Assignee notification
      const activeAssignments = await TicketAssignment.find({
        ticket: ticketId,
        removedAt: null,
      }).select("user");

      activeAssignments.forEach((a) => {
        if (a.user.toString() !== userId) {
          notificationsToCreate.push({
            user: a.user,
            type: "status_change",
            message: `Ticket #${ticket.ticketSerialId} status changed to ${status}`,
            data: { ticketId: ticket._id },
          });
        }
      });

      if (notificationsToCreate.length > 0) {
        const createdNotifs = await Notification.insertMany(
          notificationsToCreate,
        );
        createdNotifs.forEach((n) => {
          io.to(n.user.toString()).emit("newNotification", n);
        });
      }
      // Re-fetch or populate ticket if needed, or just send updated fields
      // Sending full ticket is safer for UI
      const populatedTicket = await ticket.populate(
        "project category assignees createdBy",
      );
      // 1. Emit to Ticket Room (for Detail View)
      io.to(ticketId).emit("ticketUpdated", populatedTicket);

      // 2. Emit to Client (Reporter) Room (for List View)
      if (populatedTicket.createdBy && populatedTicket.createdBy._id) {
        io.to(populatedTicket.createdBy._id.toString()).emit(
          "ticketUpdated",
          populatedTicket,
        );
      }

      // 3. Emit to Assignees (Employees) Room (for List View)
      if (populatedTicket.assignees && populatedTicket.assignees.length > 0) {
        populatedTicket.assignees.forEach((assignee) => {
          io.to(assignee._id.toString()).emit("ticketUpdated", populatedTicket);
        });
      }

      // 4. Emit to Admins (Global List View)
      io.to("role-admin").emit("ticketUpdated", populatedTicket);
    } catch (err) {
      console.error("Socket emit error:", err);
    }

    res.json(ticket);
  } catch (error) {
    console.error("Error updating status:", error);
    res.status(500).json({ message: "Server error updating status" });
  }
};

export const deleteTicket = async (req, res) => {
  try {
    const { id: ticketId } = req.params;
    const userId = req.user.id;
    const userRole = req.user.role;

    // 1. Authorization: Only Admin or Project Team Lead
    const ticket = await Ticket.findById(ticketId);
    if (!ticket) return res.status(404).json({ message: "Ticket not found" });

    let isAuthorized = false;
    if (userRole === "admin") isAuthorized = true;
    else if (userRole === "team_lead") {
      // Check if they are the TL for this project
      const membership = await ProjectMember.findOne({
        project: ticket.project,
        user: userId,
        roleInProject: "team_lead",
      });
      if (membership) isAuthorized = true;
    }

    if (!isAuthorized) {
      return res
        .status(403)
        .json({ message: "Not authorized to delete this ticket" });
    }

    // 2. Cascade Delete
    await Promise.all([
      TicketAssignment.deleteMany({ ticket: ticketId }),
      TicketActivityLog.deleteMany({ ticket: ticketId }),
      TicketNote.deleteMany({ ticket: ticketId }),
      TicketWorkLog.deleteMany({ ticket: ticketId }),
      TicketEscalation.deleteMany({ ticket: ticketId }),
      Notification.deleteMany({ "data.ticketId": ticketId }), // Clean up notifs
    ]);

    // 3. Delete Ticket
    await Ticket.findByIdAndDelete(ticketId);

    res.status(200).json({
      message: `Ticket #${ticket.ticketSerialId} deleted successfully`,
    });
  } catch (error) {
    console.error("Error deleting ticket:", error);
    res
      .status(500)
      .json({ message: "Server error deleting ticket", error: error.message });
  }
};

export const addWorkLog = async (req, res) => {
  try {
    const { id: ticketId } = req.params;
    const { hours, description, date } = req.body;
    const userId = req.user.id;

    // Validate inputs
    if (hours === undefined || hours === null || !description) {
      return res
        .status(400)
        .json({ message: "Hours and description are required" });
    }

    const ticket = await Ticket.findById(ticketId);
    if (!ticket) return res.status(404).json({ message: "Ticket not found" });

    // Employee Restriction: Must be assigned
    if (req.user.role === "employee") {
      const assignment = await TicketAssignment.findOne({
        ticket: ticketId,
        user: userId,
        removedAt: null,
      });
      if (!assignment) {
        return res
          .status(403)
          .json({ message: "You must be assigned to this ticket to log work" });
      }
    }

    // Create Work Log
    const workLog = await TicketWorkLog.create({
      ticket: ticketId,
      user: userId,
      hours: parseFloat(hours),
      description,
      date: date || new Date(),
    });

    // Log Activity
    await TicketActivityLog.create({
      ticket: ticketId,
      changedBy: userId,
      fieldChanged: "work_log",
      oldValue: "",
      newValue: `${hours} hours logged`,
    });

    // Notify Project Admins/Leads
    try {
      const teamLeads = await ProjectMember.find({
        project: ticket.project,
        roleInProject: "team_lead",
      }).select("user");
      const io = getIO();
      const notificationsToCreate = [];

      teamLeads.forEach((lead) => {
        if (lead.user.toString() !== userId) {
          notificationsToCreate.push({
            user: lead.user,
            type: "system",
            message: `User logged ${hours} hours on Ticket #${ticket.ticketSerialId}`,
            data: { ticketId: ticket._id, projectId: ticket.project },
          });
        }
      });

      if (notificationsToCreate.length > 0) {
        const createdNotifs = await Notification.insertMany(
          notificationsToCreate,
        );
        createdNotifs.forEach((n) => {
          io.to(n.user.toString()).emit("newNotification", n);
        });
      }
    } catch (err) {
      console.error("Socket error on work log:", err);
    }

    res.status(201).json(workLog);
  } catch (error) {
    console.error("Error adding work log:", error);
    res.status(500).json({ message: "Server error adding work log" });
  }
};

export const getWorkLogs = async (req, res) => {
  try {
    const { id: ticketId } = req.params;

    const logs = await TicketWorkLog.find({ ticket: ticketId })
      .populate("user", "name email role")
      .sort({ date: -1, createdAt: -1 });

    res.json(logs);
  } catch (error) {
    console.error("Error fetching work logs:", error);
    res.status(500).json({ message: "Server error fetching work logs" });
  }
};

export const getActivityLogs = async (req, res) => {
  try {
    const { id: ticketId } = req.params;

    const logs = await TicketActivityLog.find({ ticket: ticketId })
      .populate("changedBy", "name email role")
      .sort({ createdAt: -1 });

    res.json(logs);
  } catch (error) {
    console.error("Error fetching activity logs:", error);
    res.status(500).json({ message: "Server error fetching activity logs" });
  }
};

export const updateAssignmentStatus = async (req, res) => {
  try {
    const { id: ticketId } = req.params;
    const { status } = req.body;
    const userId = req.user.id;

    if (!["assigned", "in_progress", "resolved"].includes(status)) {
      return res.status(400).json({ message: "Invalid assignment status" });
    }

    const ticket = await Ticket.findById(ticketId);
    if (!ticket) return res.status(404).json({ message: "Ticket not found" });

    const assignment = await TicketAssignment.findOne({
      ticket: ticketId,
      user: userId,
      removedAt: null,
    });

    if (!assignment) {
      return res
        .status(404)
        .json({ message: "Active assignment not found for this user" });
    }

    assignment.status = status;
    await assignment.save();

    res.json({ message: "Assignment status updated successfully", assignment });
  } catch (error) {
    console.error("Error updating assignment status:", error);
    res.status(500).json({ message: "Server error", error: error.message });
  }
};
