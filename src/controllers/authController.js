import jwt from "jsonwebtoken";
import crypto from "crypto";
import User from "../models/User.js";
import UserToken from "../models/UserToken.js";

const generateAccessToken = (user) => {
  return jwt.sign(
    { id: user._id, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: "15m" }, // Short-lived
  );
};

const generateRefreshToken = () => {
  return crypto.randomBytes(40).toString("hex"); // Opaque token
};

// POST /api/auth/login
export const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    // 1. Check User
    const user = await User.findOne({ email });
    if (!user || !(await user.comparePassword(password))) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    if (user.status !== "active") {
      return res
        .status(403)
        .json({ message: "Account is inactive or disabled" });
    }

    // 2. Generate Tokens
    const accessToken = generateAccessToken(user);
    const refreshToken = generateRefreshToken();

    // 3. Save Refresh Token (Rotation Start)
    await UserToken.create({
      user: user._id,
      token: refreshToken, // Consider hashing this for extra security if DB is leaked
      type: "refresh",
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), // 7 days
    });

    // 4. Update lastLogin
    await User.findByIdAndUpdate(user._id, { lastLogin: new Date() });

    // Send Refresh Token in HTTP-Only Cookie
    res.cookie("jwt", refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "Strict", // or 'Lax' if 'Strict' causes issues on localhost
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    });

    res.json({
      accessToken,
      // refreshToken, // Removed from JSON to force Cookie usage
      role: user.role,
      user: {
        id: user._id,
        name: user.name,
        role: user.role,
      },
    });
  } catch (error) {
    res.status(500).json({ message: "Server error", error: error.message });
  }
};

// POST /api/auth/refresh-token
// Changed to GET in frontend, but let's support both or check route definition
export const refreshToken = async (req, res) => {
  try {
    console.log("DEBUG: Refresh Token Endpoint Hit");

    // Check if req.cookies exists
    if (!req.cookies) {
      console.log("DEBUG: req.cookies is undefined!");
    }

    const refreshToken = req.cookies?.jwt || req.body?.refreshToken;

    console.log(
      "Backend: Received Refresh Request. Cookie Token:",
      req.cookies?.jwt ? "Present" : "Missing",
      "Body Token:",
      req.body?.refreshToken ? "Present" : "Missing",
    );

    if (!refreshToken) {
      console.log("Backend: No Refresh Token found");
      return res.status(401).json({ message: "Refresh Token required" });
    }

    // 1. Find Token
    console.log("DEBUG: Searching for token in DB...");
    const existingToken = await UserToken.findOne({
      token: refreshToken,
      type: "refresh",
    });

    // 2. Reuse Detection / Invalid Token
    if (!existingToken) {
      console.log("DEBUG: Token not found in DB");
      return res
        .status(403)
        .json({ message: "Invalid or expired refresh token" });
    }

    // 3. Check Expiry
    if (existingToken.expiresAt < new Date()) {
      console.log("DEBUG: Token expired");
      await UserToken.deleteOne({ _id: existingToken._id }); // Cleanup
      return res.status(403).json({ message: "Refresh token expired" });
    }

    // 4. Token Rotation (The Magic)
    // Delete the used one
    await UserToken.deleteOne({ _id: existingToken._id });

    // Create New Pair
    console.log("DEBUG: Finding user " + existingToken.user);
    const user = await User.findById(existingToken.user);
    if (!user || user.status !== "active") {
      console.log("DEBUG: User not found or inactive");
      return res.status(403).json({ message: "User no longer active" });
    }

    const newAccessToken = generateAccessToken(user);
    const newRefreshToken = generateRefreshToken();

    console.log("DEBUG: Creating new token pair");
    await UserToken.create({
      user: user._id,
      token: newRefreshToken,
      type: "refresh",
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    });

    // Send HTTP-Only Cookie
    res.cookie("jwt", newRefreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "Strict",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    res.json({
      accessToken: newAccessToken,
      role: user.role,
      user: {
        id: user._id,
        name: user.name,
        role: user.role,
      },
    });
  } catch (error) {
    console.error("DEBUG: Refresh Token Error CATCH:", error);
    res.status(500).json({ message: "Server error", error: error.message });
  }
};

// POST /api/auth/logout
export const logout = async (req, res) => {
  try {
    const { refreshToken } = req.body;
    // Also check cookie if body is empty?
    // Usually logout logic just needs to hear from client.
    // Ideally we grab token from cookie if not in body.

    // For now, simple cookie clear:
    res.clearCookie("jwt", {
      httpOnly: true,
      sameSite: "Strict",
      secure: process.env.NODE_ENV === "production",
    });

    if (refreshToken) {
      await UserToken.deleteOne({ token: refreshToken });
    }
    // We should also try to delete the token found in the cookie if possible,
    // but the controller signature relies on req.body for now.
    // Let's stick to user request.

    res.json({ message: "Logged out successfully" });
  } catch (error) {
    res.status(500).json({ message: "Server error", error: error.message });
  }
};

// POST /api/auth/create-user (Protected: Admin Only)
export const createUser = async (req, res) => {
  try {
    // 1. Security Check: Only Admin can create users
    if (req.user.role !== "admin") {
      return res
        .status(403)
        .json({ message: "Only admins can create new users" });
    }

    const { name, email, password, role } = req.body;

    // 2. Validate Role
    const allowedRoles = ["admin", "client", "employee", "team_lead"];
    if (!allowedRoles.includes(role)) {
      return res.status(400).json({ message: "Invalid role specified" });
    }

    // 3. Check if user exists
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(400).json({ message: "Email already in use" });
    }

    // 4. Create User
    const user = await User.create({
      name,
      email,
      password,
      role,
      status: "active",
    });

    res.status(201).json({
      message: "User created successfully",
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (error) {
    console.error("Create User Error:", error);
    res.status(500).json({
      message: "Server error during user creation",
      error: error.message,
    });
  }
};

// --- FORGOT PASSWORD / OTP ---

import UserOTP from "../models/UserOTP.js";

// POST /api/auth/forgot-password
export const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;
    const user = await User.findOne({ email });
    if (!user) {
      // Security: Don't reveal if user exists
      return res.json({ message: "If that email exists, we sent an OTP." });
    }

    // Generate 6 digit OTP
    const otp = Math.floor(100000 + Math.random() * 900000).toString();

    // Save to DB (expires in 10 mins)
    // Clean up old OTPs for this user first
    await UserOTP.deleteMany({ user: user._id });

    await UserOTP.create({
      user: user._id,
      otp,
      createdAt: Date.now(),
      expiresAt: Date.now() + 600000, // 10 mins
    });

    // MOCK SEND EMAIL
    console.log("-----------------------------------------");
    console.log(`[MOCK EMAIL] OTP for ${email}: ${otp}`);
    console.log("-----------------------------------------");

    res.json({ message: "OTP Sent to email" });
  } catch (error) {
    console.error("Forgot Password Error:", error);
    res.status(500).json({ message: "Server error" });
  }
};

// POST /api/auth/verify-otp
export const verifyOTP = async (req, res) => {
  try {
    const { email, otp } = req.body;
    const user = await User.findOne({ email });
    if (!user) return res.status(400).json({ message: "Invalid Request" });

    const record = await UserOTP.findOne({ user: user._id, otp });
    if (!record) {
      return res.status(400).json({ message: "Invalid OTP" });
    }

    if (record.expiresAt < Date.now()) {
      return res.status(400).json({ message: "OTP Expired" });
    }

    // Generate a temporary Reset Token (short lived JWT)
    // We can reuse the same JWT structure but strictly for 'reset' capability, or just sign a special one
    const resetToken = jwt.sign(
      { id: user._id, purpose: "password_reset" },
      process.env.JWT_SECRET,
      { expiresIn: "15m" },
    );

    // Cleanup used OTP
    await UserOTP.deleteOne({ _id: record._id });

    res.json({ message: "OTP Verified", resetToken });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

// POST /api/auth/reset-password
export const resetPassword = async (req, res) => {
  try {
    const { resetToken, newPassword } = req.body;
    if (!resetToken || !newPassword)
      return res.status(400).json({ message: "Missing fields" });

    // Verify Token
    let decoded;
    try {
      decoded = jwt.verify(resetToken, process.env.JWT_SECRET);
    } catch (e) {
      return res
        .status(403)
        .json({ message: "Invalid or expired reset token" });
    }

    if (decoded.purpose !== "password_reset") {
      return res.status(403).json({ message: "Invalid token purpose" });
    }

    const user = await User.findById(decoded.id);
    if (!user) return res.status(404).json({ message: "User not found" });

    user.password = newPassword; // Will be hashed by pre-save hook
    await user.save();

    res.json({ message: "Password updated successfully. Please login." });
  } catch (error) {
    res.status(500).json({ message: "Server error", error: error.message });
  }
};
