import express from "express";
import {
  login,
  refreshToken,
  logout,
  createUser,
  forgotPassword,
  verifyOTP,
  resetPassword,
} from "../controllers/authController.js";
import authMiddleware from "../middleware/authMiddleware.js";

const router = express.Router();

// Protected: Admin Only
router.post("/create-user", authMiddleware, createUser);

// Forgot Password Flow
router.post("/forgot-password", forgotPassword);
router.post("/verify-otp", verifyOTP);
router.post("/reset-password", resetPassword);

router.post("/login", login);
router.get("/refresh", refreshToken);
router.post("/logout", logout);

export default router;
