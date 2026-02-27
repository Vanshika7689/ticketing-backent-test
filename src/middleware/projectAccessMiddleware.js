import Project from "../models/Project.js";
import ProjectMember from "../models/ProjectMember.js";

const projectAccessMiddleware = async (req, res, next) => {
  try {
    const { projectId } = req.params;

    if (!projectId) {
      return res.status(400).json({ message: "Project ID required" });
    }

    // 1️⃣ Check project existence first
    const project = await Project.findById(projectId);

    if (!project) {
      return res.status(404).json({ message: "Project not found" });
    }

    // 2️⃣ Admin bypass (including archive restriction)
    if (req.user.role === "admin") {
      req.projectId = projectId;
      return next();
    }

    // 3️⃣ Client Owner Bypass
    if (
      req.user.role === "client" &&
      project.client.toString() === req.user.id
    ) {
      req.projectId = projectId;
      req.projectRole = "client"; // distinct role
      return next();
    }

    // 4️⃣ Membership check
    const membership = await ProjectMember.findOne({
      project: projectId,
      user: req.user.id,
    });

    if (!membership) {
      return res.status(403).json({
        message: "Access denied to this project",
      });
    }

    req.projectRole = membership.roleInProject;
    req.projectId = projectId;

    // 4️⃣ Archive restriction (non-admin only)
    if (
      project.status === "archived" &&
      ["POST", "PATCH", "PUT", "DELETE"].includes(req.method)
    ) {
      return res.status(400).json({
        message: "Project is archived and cannot be modified",
      });
    }

    next();
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export default projectAccessMiddleware;
