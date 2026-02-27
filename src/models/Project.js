import mongoose from "mongoose";

const projectSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },

    description: {
      type: String,
      default: "",
    },

    projectCode: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      immutable: true, // 🔒 cannot change later
    },

    // 🔥 NEW — project belongs to one client
    client: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    ticketCounter: {
      type: Number,
      default: 0,
    },

    status: {
      type: String,
      enum: ["active", "archived"],
      default: "active",
    },
  },
  { timestamps: true },
);

projectSchema.pre("validate", async function () {
  try {
    if (this.projectCode) return;

    if (!this.name) {
      throw new Error("Project name required");
    }

    const words = this.name.trim().split(/\s+/);
    let baseCode = words
      .map((w) => w[0])
      .join("")
      .toUpperCase();

    if (baseCode.length < 2) {
      baseCode = this.name.substring(0, 3).toUpperCase();
    }

    const Project = this.constructor;
    let code = baseCode;
    let counter = 1;

    while (await Project.findOne({ projectCode: code })) {
      code = baseCode + counter;
      counter++;
    }

    this.projectCode = code;
  } catch (error) {
    throw error;
  }
});

export default mongoose.model("Project", projectSchema);
