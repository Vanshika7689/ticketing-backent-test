import TicketSLA from "../models/TicketSLA.js";
import TicketCategory from "../models/TicketCategory.js";
import express from "express";
import authMiddleware from "../middleware/authMiddleware.js";
import projectAccessMiddleware from "../middleware/projectAccessMiddleware.js";

const router = express.Router();

router.post(
  "/projects/:projectId/categories/:categoryId/sla",
  authMiddleware,
  projectAccessMiddleware,
  async (req, res) => {
    try {
      const { projectId, categoryId } = req.params;
      const { priority, responseTimeHours, resolutionTimeHours } = req.body;

      // Permission check
      if (req.user.role !== "admin" && req.projectRole !== "team_lead") {
        return res.status(403).json({
          message: "Not allowed to configure SLA",
        });
      }

      // Validate input
      if (
        !priority ||
        responseTimeHours == null ||
        resolutionTimeHours == null
      ) {
        return res.status(400).json({
          message:
            "priority, responseTimeHours and resolutionTimeHours are required",
        });
      }

      if (!["low", "medium", "high", "urgent"].includes(priority)) {
        return res.status(400).json({
          message: "Invalid priority value",
        });
      }

      if (responseTimeHours <= 0 || resolutionTimeHours <= 0) {
        return res.status(400).json({
          message: "SLA times must be greater than 0",
        });
      }

      // Validate category belongs to project and is active
      const category = await TicketCategory.findOne({
        _id: categoryId,
        project: projectId,
      });

      if (!category) {
        return res.status(404).json({
          message: "Category not found in this project",
        });
      }

      if (category.status !== "active") {
        return res.status(400).json({
          message: "Cannot configure SLA for inactive category",
        });
      }

      // Create SLA
      const sla = await TicketSLA.create({
        category: categoryId,
        priority,
        responseTimeHours,
        resolutionTimeHours,
      });

      res.status(201).json({
        id: sla._id,
        category: sla.category,
        priority: sla.priority,
        responseTimeHours: sla.responseTimeHours,
        resolutionTimeHours: sla.resolutionTimeHours,
      });
    } catch (error) {
      if (error.code === 11000) {
        return res.status(409).json({
          message: "SLA already exists for this category and priority",
        });
      }

      res.status(500).json({
        message: error.message,
      });
    }
  },
);

router.patch(
  "/projects/:projectId/categories/:categoryId/sla/:priority",
  authMiddleware,
  projectAccessMiddleware,
  async (req, res) => {
    try {
      const { projectId, categoryId, priority } = req.params;
      const { responseTimeHours, resolutionTimeHours } = req.body;

      // Permission check
      if (req.user.role !== "admin" && req.projectRole !== "team_lead") {
        return res.status(403).json({
          message: "Not allowed to update SLA",
        });
      }

      // Validate priority
      if (!["low", "medium", "high", "urgent"].includes(priority)) {
        return res.status(400).json({
          message: "Invalid priority value",
        });
      }

      // Validate category belongs to project
      const category = await TicketCategory.findOne({
        _id: categoryId,
        project: projectId,
      });

      if (!category) {
        return res.status(404).json({
          message: "Category not found in this project",
        });
      }

      if (category.status !== "active") {
        return res.status(400).json({
          message: "Cannot update SLA for inactive category",
        });
      }

      // Find SLA
      const sla = await TicketSLA.findOne({
        category: categoryId,
        priority,
      });

      if (!sla) {
        return res.status(404).json({
          message: "SLA not found for this category and priority",
        });
      }

      // Validate at least one field
      if (responseTimeHours == null && resolutionTimeHours == null) {
        return res.status(400).json({
          message: "At least one field must be provided for update",
        });
      }

      // Apply updates
      if (responseTimeHours != null) {
        if (responseTimeHours <= 0) {
          return res.status(400).json({
            message: "responseTimeHours must be greater than 0",
          });
        }
        sla.responseTimeHours = responseTimeHours;
      }

      if (resolutionTimeHours != null) {
        if (resolutionTimeHours <= 0) {
          return res.status(400).json({
            message: "resolutionTimeHours must be greater than 0",
          });
        }
        sla.resolutionTimeHours = resolutionTimeHours;
      }

      await sla.save();

      res.status(200).json({
        message: "SLA updated successfully",
        sla,
      });
    } catch (error) {
      res.status(500).json({
        message: error.message,
      });
    }
  },
);

export default router;
