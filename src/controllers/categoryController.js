import TicketCategory from "../models/TicketCategory.js";
import TicketSLA from "../models/TicketSLA.js";

// POST /categories
export const createCategory = async (req, res) => {
  try {
    const { name, slaHours = 24, project } = req.body;
    const userId = req.user.id;

    // Check if category exists (Global or Project specific)
    const query = { name, project: project || null };
    const existing = await TicketCategory.findOne(query);
    if (existing) {
      return res.status(400).json({ message: "Category already exists" });
    }

    const category = await TicketCategory.create({
      name,
      project: project || null,
      createdBy: userId,
    });

    // --- AUTO-CREATE DEFAULT SLAs ---
    // Base resolution time on input or default 24h
    const baseHours = parseInt(slaHours) || 24;

    const defaultSLAs = [
      {
        priority: "low",
        responseTimeHours: baseHours,
        resolutionTimeHours: baseHours * 2,
      },
      {
        priority: "medium",
        responseTimeHours: baseHours / 2,
        resolutionTimeHours: baseHours,
      },
      {
        priority: "high",
        responseTimeHours: baseHours / 4,
        resolutionTimeHours: baseHours / 2,
      },
      {
        priority: "urgent",
        responseTimeHours: 1,
        resolutionTimeHours: baseHours / 4,
      },
    ];

    const slaDocuments = defaultSLAs.map((sla) => ({
      category: category._id,
      priority: sla.priority,
      responseTimeHours: Math.max(1, Math.round(sla.responseTimeHours)),
      resolutionTimeHours: Math.max(1, Math.round(sla.resolutionTimeHours)),
    }));

    await TicketSLA.insertMany(slaDocuments);

    res.status(201).json(category);
  } catch (error) {
    res.status(500).json({ message: "Server error", error: error.message });
  }
};

// GET /categories
export const getCategories = async (req, res) => {
  try {
    const { project } = req.query;

    // Logic: If project is provided, get Global + Project Specific.
    // If no project, get only Global? Or All?
    // Admin settings probably wants ALL (Global + Any Project).
    // Client wants Global + Their Project.

    // Logic:
    // 1. If 'project' param provided -> Global Categories + That Project's Categories
    // 2. If 'all=true' -> ALL Categories (for Admin view)
    // 3. Default -> Global Categories only

    let query = {};
    if (project) {
      query = {
        $or: [{ project: null }, { project: project }],
      };
    } else if (req.query.all === "true") {
      query = {};
    } else {
      query = { project: null };
    }

    const categories = await TicketCategory.find(query).sort({ name: 1 });
    res.json({ data: categories });
  } catch (error) {
    res.status(500).json({ message: "Server error", error: error.message });
  }
};

// DELETE /categories/:id
export const deleteCategory = async (req, res) => {
  try {
    const { id } = req.params;
    // Verify it's not in use?
    // For MVP, just delete.
    await TicketSLA.deleteMany({ category: id });
    await TicketCategory.findByIdAndDelete(id);
    res.json({ message: "Category deleted" });
  } catch (error) {
    res.status(500).json({ message: "Server error", error: error.message });
  }
};

// PUT /categories/:id/sla
export const updateCategorySla = async (req, res) => {
  try {
    const { id } = req.params;
    const { baseHours } = req.body;

    if (!baseHours) {
      return res.status(400).json({ message: "baseHours is required" });
    }

    const bh = parseInt(baseHours);
    const defaultSLAs = [
      {
        priority: "low",
        responseTimeHours: bh,
        resolutionTimeHours: Math.max(1, bh * 2),
      },
      {
        priority: "medium",
        responseTimeHours: Math.max(1, Math.round(bh / 2)),
        resolutionTimeHours: bh,
      },
      {
        priority: "high",
        responseTimeHours: Math.max(1, Math.round(bh / 4)),
        resolutionTimeHours: Math.max(1, Math.round(bh / 2)),
      },
      {
        priority: "urgent",
        responseTimeHours: 1,
        resolutionTimeHours: Math.max(1, Math.round(bh / 4)),
      },
    ];

    for (const sla of defaultSLAs) {
      await TicketSLA.findOneAndUpdate(
        { category: id, priority: sla.priority },
        {
          responseTimeHours: sla.responseTimeHours,
          resolutionTimeHours: sla.resolutionTimeHours,
        },
        { upsert: true },
      );
    }

    res.json({ message: "SLAs updated successfully" });
  } catch (error) {
    res.status(500).json({ message: "Server error", error: error.message });
  }
};
