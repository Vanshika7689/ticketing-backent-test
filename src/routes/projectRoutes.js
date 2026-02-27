import express from "express";
import mongoose from "mongoose";
import Project from "../models/Project.js";
import User from "../models/User.js";
import authMiddleware from "../middleware/authMiddleware.js";
import projectAccessMiddleware from "../middleware/projectAccessMiddleware.js";

const router = express.Router();

import ProjectMember from "../models/ProjectMember.js";
import Notification from "../models/Notification.js";
import Ticket from "../models/Ticket.js";
import TicketAssignment from "../models/TicketAssignment.js";
import TicketActivityLog from "../models/TicketActivityLog.js";
import TicketNote from "../models/TicketNote.js";
import TicketWorkLog from "../models/TicketWorkLog.js";
import TicketEscalation from "../models/TicketEscalation.js";
import { getIO } from "../socket.js";

router.post("/projects", authMiddleware, async (req, res) => {
  try {
    // 1️⃣ Only admin allowed
    if (req.user.role !== "admin") {
      return res.status(403).json({
        message: "Only admin can create projects",
      });
    }

    const { name, description, clientId, teamLeadId } = req.body;

    if (!name || !clientId) {
      return res.status(400).json({
        message: "Project name and clientId are required",
      });
    }

    // 2️⃣ Validate client exists and is client role
    const client = await User.findOne({
      _id: clientId,
      role: "client",
      status: "active",
    });

    if (!client) {
      return res.status(400).json({
        message: "Invalid or inactive client",
      });
    }

    // 3️⃣ Create project
    const project = await Project.create({
      name,
      description,
      client: clientId,
    });

    // 4️⃣ If Team Lead provided, assign them
    if (teamLeadId) {
      const teamLead = await User.findOne({
        _id: teamLeadId,
        role: "team_lead",
        status: "active",
      });
      if (teamLead) {
        await ProjectMember.create({
          project: project._id,
          user: teamLeadId,
          roleInProject: "team_lead",
        });

        // Notify the team lead
        const notification = await Notification.create({
          user: teamLeadId,
          type: "system",
          message: `You have been assigned as Team Lead for project ${project.name}`,
          data: { projectId: project._id },
        });

        try {
          const io = getIO();
          io.to(teamLeadId.toString()).emit("newNotification", notification);
        } catch (err) {
          console.error("Socket error emitting notification:", err);
        }
      }
    }

    res.status(201).json({
      id: project._id,
      name: project.name,
      projectCode: project.projectCode,
      client: project.client,
      description: project.description,
      createdAt: project.createdAt,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        message: "Project name or code already exists",
      });
    }

    res.status(500).json({
      message: error.message,
    });
  }
});

router.get("/projects", authMiddleware, async (req, res) => {
  try {
    let projects = [];

    // 1️⃣ Admin → see all projects
    if (req.user.role === "admin") {
      projects = await Project.find();
    }

    // 2️⃣ Client → see owned projects
    else if (req.user.role === "client") {
      projects = await Project.find({
        client: req.user.id,
      });
    }

    // 3️⃣ Team Lead / Employee → via ProjectMember
    else {
      const memberships = await ProjectMember.find({
        user: req.user.id,
      });

      const projectIds = memberships.map((m) => m.project);

      projects = await Project.find({
        _id: { $in: projectIds },
      });
    }

    res.status(200).json(projects);
  } catch (error) {
    res.status(500).json({
      message: error.message,
    });
  }
});

// GET /projects/my-team
// Returns all members (employees) in projects where the current user is a Team Lead
router.get("/projects/my-team", authMiddleware, async (req, res) => {
  try {
    // 1. Find projects where I am Team Lead
    const myLeadMemberships = await ProjectMember.find({
      user: req.user.id,
      roleInProject: "team_lead",
    });

    const myProjectIds = myLeadMemberships.map((m) => m.project);

    if (myProjectIds.length === 0) {
      return res.status(200).json([]);
    }

    // 2. Find all members in these projects
    // We want to exclude the Team Lead themselves, or maybe include them?
    // Usually "My Team" means the people I manage.
    const teamMembers = await ProjectMember.find({
      project: { $in: myProjectIds },
      roleInProject: "employee", // Only employees
    })
      .populate("user", "name email status lastLogin")
      .populate("project", "name projectCode");

    // 3. Group by user or return flat list?
    // Let's return a flat list of "Memberships" which contains User + Project info.
    // Or maybe distinct users? A user might be in multiple projects.
    // Let's return distinct users with a list of projects they are in.

    const memberMap = new Map();

    teamMembers.forEach((tm) => {
      const userId = tm.user._id.toString();
      if (!memberMap.has(userId)) {
        memberMap.set(userId, {
          _id: tm.user._id,
          name: tm.user.name,
          email: tm.user.email,
          status: tm.user.status,
          projects: [],
        });
      }
      memberMap.get(userId).projects.push({
        _id: tm.project._id,
        name: tm.project.name,
        code: tm.project.projectCode,
      });
    });

    res.json(Array.from(memberMap.values()));
  } catch (error) {
    console.error("Error fetching team:", error);
    res.status(500).json({ message: "Server error fetching team" });
  }
});

// GET /projects/:projectId/members
router.get(
  "/projects/:projectId/members",
  authMiddleware,
  projectAccessMiddleware,
  async (req, res) => {
    try {
      const { projectId } = req.params;

      // Permission check: Admin, Project Team Lead, or Client can see members
      // The middleware puts projectRole in req if user is a member
      if (
        req.user.role !== "admin" &&
        req.projectRole !== "team_lead" &&
        req.user.role !== "client"
      ) {
        // Employees can also see members of their own project?
        // Usually yes, to know who to assign? But wait, employees don't assign.
        // Lead details page needs it. Admin needs it.
        // Let's allow if they are at least a member?
        // For now, stick to Admin/Lead/Client as likely use cases.
        // Actually, if we want "Assign to" dropdown for Lead, Lead needs it.
        // If we want "Manage Team" for Admin, Admin needs it.
        // If we want "Ticket Detail" to show names, we might need it.

        // Let's stick to safe roles for now.
        return res.status(403).json({
          message: "Not allowed to view members",
        });
      }

      const members = await ProjectMember.find({ project: projectId })
        .populate("user", "name email role status")
        .sort({ "user.name": 1 });

      res.status(200).json(members);
    } catch (error) {
      res.status(500).json({
        message: error.message,
      });
    }
  },
);

router.post(
  "/projects/:projectId/members",
  authMiddleware,
  projectAccessMiddleware,
  async (req, res) => {
    try {
      const { projectId } = req.params;
      const { userId, roleInProject } = req.body;

      const project = await Project.findById(projectId);
      if (!project)
        return res.status(404).json({ message: "Project not found" });

      // 1️⃣ Permission check
      if (req.user.role !== "admin" && req.projectRole !== "team_lead") {
        return res.status(403).json({
          message: "Not allowed to add members",
        });
      }

      // 2️⃣ Validate input
      if (!userId || !roleInProject) {
        return res.status(400).json({
          message: "userId and roleInProject are required",
        });
      }

      if (!["team_lead", "employee"].includes(roleInProject)) {
        return res.status(400).json({
          message: "Invalid roleInProject",
        });
      }

      // 3️⃣ Validate user exists and active
      const user = await User.findOne({
        _id: userId,
        status: "active",
      });

      if (!user) {
        return res.status(400).json({
          message: "Invalid or inactive user",
        });
      }

      // 4️⃣ Role alignment check
      if (user.role !== roleInProject) {
        return res.status(400).json({
          message: "User role does not match roleInProject",
        });
      }

      // 5️⃣ If adding team_lead
      if (roleInProject === "team_lead") {
        // Only admin can assign team_lead
        if (req.user.role !== "admin") {
          return res.status(403).json({
            message: "Only admin can assign team lead",
          });
        }

        const existingTeamLead = await ProjectMember.findOne({
          project: projectId,
          roleInProject: "team_lead",
        });

        if (existingTeamLead) {
          return res.status(400).json({
            message: "Project already has a team lead",
          });
        }
      }

      // 6️⃣ Create membership
      const membership = await ProjectMember.create({
        project: projectId,
        user: userId,
        roleInProject,
      });

      // Notify the user
      const notification = await Notification.create({
        user: userId,
        type: "system",
        message: `You have been added to project ${project.name}`,
        data: { projectId: projectId },
      });

      try {
        const io = getIO();
        io.to(userId.toString()).emit("newNotification", notification);
      } catch (err) {
        console.error("Socket error emitting notification:", err);
      }

      res.status(201).json({
        message: "Member added successfully",
        membership,
      });
    } catch (error) {
      if (error.code === 11000) {
        return res.status(409).json({
          message: "User already assigned to this project",
        });
      }

      res.status(500).json({
        message: error.message,
      });
    }
  },
);

router.delete(
  "/projects/:projectId/members/:userId",
  authMiddleware,
  projectAccessMiddleware,
  async (req, res) => {
    try {
      const { projectId, userId } = req.params;

      //  Find membership first
      const membership = await ProjectMember.findOne({
        project: projectId,
        user: userId,
      });

      if (!membership) {
        return res.status(404).json({
          message: "Member not found in this project",
        });
      }

      // Permission Check
      if (req.user.role !== "admin") {
        // Only team_lead allowed (already member because of middleware)
        if (req.projectRole !== "team_lead") {
          return res.status(403).json({
            message: "Not allowed to remove members",
          });
        }

        // Team lead cannot remove another team_lead
        if (membership.roleInProject === "team_lead") {
          return res.status(403).json({
            message: "Team lead cannot remove a team lead",
          });
        }
      }

      //  If removing team_lead → ensure not last one
      if (membership.roleInProject === "team_lead") {
        const teamLeadCount = await ProjectMember.countDocuments({
          project: projectId,
          roleInProject: "team_lead",
        });

        if (teamLeadCount <= 1) {
          return res.status(400).json({
            message: "Cannot remove the only team lead of this project",
          });
        }
      }

      //  Delete membership
      await ProjectMember.deleteOne({
        project: projectId,
        user: userId,
      });

      res.status(200).json({
        message: "Member removed successfully",
      });
    } catch (error) {
      res.status(500).json({
        message: error.message,
      });
    }
  },
);

// DELETE /projects/:projectId
router.delete("/projects/:projectId", authMiddleware, async (req, res) => {
  try {
    const { projectId } = req.params;

    // 1. Only Admin
    if (req.user.role !== "admin") {
      return res
        .status(403)
        .json({ message: "Only admin can delete projects" });
    }

    const project = await Project.findById(projectId);
    if (!project) return res.status(404).json({ message: "Project not found" });

    // 2. Find all tickets
    const tickets = await mongoose.model("Ticket").find({ project: projectId });
    const ticketIds = tickets.map((t) => t._id);

    if (ticketIds.length > 0) {
      // 3. Cascade Delete Ticket Data
      await Promise.all([
        mongoose
          .model("TicketAssignment")
          .deleteMany({ ticket: { $in: ticketIds } }),
        mongoose
          .model("TicketActivityLog")
          .deleteMany({ ticket: { $in: ticketIds } }),
        mongoose.model("TicketNote").deleteMany({ ticket: { $in: ticketIds } }),
        mongoose
          .model("TicketWorkLog")
          .deleteMany({ ticket: { $in: ticketIds } }),
        mongoose
          .model("TicketEscalation")
          .deleteMany({ ticket: { $in: ticketIds } }),
        mongoose
          .model("Notification")
          .deleteMany({ "data.ticketId": { $in: ticketIds } }),
      ]);

      // 4. Delete Tickets
      await mongoose.model("Ticket").deleteMany({ project: projectId });
    }

    // 5. Delete Memberships
    await ProjectMember.deleteMany({ project: projectId });

    // 6. Delete Project
    await Project.findByIdAndDelete(projectId);

    res.status(200).json({
      message: `Project '${project.name}' and all associated data deleted successfully`,
    });
  } catch (error) {
    console.error("Error deleting project:", error);
    res.status(500).json({ message: "Server error deleting project" });
  }
});

export default router;
