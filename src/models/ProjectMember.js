import mongoose from "mongoose";

const projectMemberSchema = new mongoose.Schema(
  {
    project: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Project",
      required: true,
    },

    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    roleInProject: {
      type: String,
      enum: ["team_lead", "employee"], // ❌ removed client
      required: true,
    },
  },
  { timestamps: true },
);

// 🔒 Prevent duplicate membership
projectMemberSchema.index({ project: 1, user: 1 }, { unique: true });

export default mongoose.model("ProjectMember", projectMemberSchema);
