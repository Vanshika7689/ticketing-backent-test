import express from "express";
import User from "../models/User.js";
import jwt from "jsonwebtoken";
import authMiddleware from "../middleware/authMiddleware.js";
import adminMiddleware from "../middleware/adminMiddleware.js";

const router = express.Router();

router.post("/", authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { name, email, password, role } = req.body;

    if (role === "admin") {
      return res.status(403).json({ message: "Cannot create admin user" });
    }

    const user = new User({ name, email, password, role });
    await user.save();

    res.status(201).json({
      id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      status: user.status,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: "Email already exists" });
    }

    res.status(500).json({ message: error.message });
  }
});

router.get("/", authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { role, status } = req.query;
    const matchStage = {};
    if (role) matchStage.role = role;
    if (status) matchStage.status = status;

    const users = await User.aggregate([
      { $match: matchStage },
      // Lookup projects where user is the client
      {
        $lookup: {
          from: "projects",
          let: { userId: "$_id" },
          pipeline: [
            { $match: { $expr: { $eq: ["$client", "$$userId"] } } },
            {
              $project: { _id: 1, name: 1, status: 1, roleInProject: "client" },
            },
          ],
          as: "clientProjects",
        },
      },
      // Lookup projects where user is a member (employee or team lead)
      {
        $lookup: {
          from: "projectmembers",
          let: { userId: "$_id" },
          pipeline: [
            { $match: { $expr: { $eq: ["$user", "$$userId"] } } },
            // Populate project details
            {
              $lookup: {
                from: "projects",
                localField: "project",
                foreignField: "_id",
                as: "projectDetails",
              },
            },
            { $unwind: "$projectDetails" },
            {
              $project: {
                _id: "$projectDetails._id",
                name: "$projectDetails.name",
                status: "$projectDetails.status",
                roleInProject: "$roleInProject",
              },
            },
          ],
          as: "memberProjects",
        },
      },
      // Combine both project lists and remove password
      {
        $addFields: {
          projects: { $concatArrays: ["$clientProjects", "$memberProjects"] },
        },
      },
      {
        $project: {
          password: 0,
          clientProjects: 0,
          memberProjects: 0,
        },
      },
    ]);

    res.status(200).json(users);
  } catch (error) {
    console.error("Error fetching users:", error);
    res.status(500).json({ message: error.message });
  }
});

// Update User
router.put("/:id", authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, email, role, status, password } = req.body;

    const user = await User.findById(id);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    // Check if email is being changed and if it's already taken
    if (email && email !== user.email) {
      const existing = await User.findOne({ email });
      if (existing) {
        return res.status(400).json({ message: "Email already in use" });
      }
    }

    if (name) user.name = name;
    if (email) user.email = email;
    if (role) user.role = role;
    if (status) user.status = status;
    if (password) user.password = password; // Will be hashed by pre-save hook

    await user.save();

    res.json({
      message: "User updated successfully",
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        status: user.status,
      },
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// Soft Delete User
router.delete("/:id", authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { id } = req.params;

    const user = await User.findById(id);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    if (user.role === "admin") {
      return res.status(403).json({ message: "Cannot delete admin user" });
    }

    user.status = "deleted";
    user.deletedAt = new Date();
    await user.save();

    res.status(200).json({ message: "User soft-deleted successfully" });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

router.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email });
    if (!user) {
      return res.status(401).json({ message: "Invalid credentials" });
    }
    const isPasswordValid = await user.comparePassword(password);
    if (!isPasswordValid) {
      return res.status(401).json({ message: "Invalid credentials" });
    }
    const token = jwt.sign(
      { id: user._id, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN },
    );
    res.status(200).json({
      token: token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        status: user.status,
      },
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

export default router;
