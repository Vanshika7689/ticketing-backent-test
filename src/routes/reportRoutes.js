import express from "express";
import {
  getAdminDashboardStats,
  getEmployeePerformance,
} from "../controllers/reportController.js";
import authMiddleware from "../middleware/authMiddleware.js";
import adminMiddleware from "../middleware/adminMiddleware.js";

const router = express.Router();

// Only Admins can view reports
router.get(
  "/dashboard-stats",
  authMiddleware,
  adminMiddleware,
  getAdminDashboardStats,
);

// All authenticated roles (Team Leads and Admins mainly) can check employee performance
router.get(
  "/employee-performance/:userId",
  authMiddleware,
  getEmployeePerformance,
);

export default router;
