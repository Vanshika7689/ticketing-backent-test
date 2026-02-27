import Ticket from "../models/Ticket.js";
import User from "../models/User.js";
import Project from "../models/Project.js";

// GET /reports/dashboard-stats
export const getAdminDashboardStats = async (req, res) => {
  try {
    const { projectId } = req.query;
    const matchQuery = {};
    if (projectId && projectId !== "all") {
      matchQuery.project = projectId;
    }

    // 1. Total Tickets
    const totalTickets = await Ticket.countDocuments(matchQuery);

    // 2. Success Rate (Resolved + Closed / Total)
    const resolvedCount = await Ticket.countDocuments({
      ...matchQuery,
      status: { $in: ["resolved", "closed"] },
    });
    const successRate =
      totalTickets === 0
        ? 0
        : ((resolvedCount / totalTickets) * 100).toFixed(1);

    // 3. Average Resolution Time (in hours)
    // We can average the resolutionDelayMs or we can just calculate from resolvedAt - createdAt
    const resolvedTickets = await Ticket.find({
      ...matchQuery,
      status: { $in: ["resolved", "closed"] },
      $or: [{ resolvedAt: { $exists: true } }, { closedAt: { $exists: true } }],
    }).select("createdAt resolvedAt closedAt");

    let totalResolutionTimeMs = 0;
    let actualCount = 0;
    resolvedTickets.forEach((ticket) => {
      const resDate = ticket.resolvedAt || ticket.closedAt;
      if (resDate && ticket.createdAt) {
        totalResolutionTimeMs += new Date(resDate) - new Date(ticket.createdAt);
        actualCount++;
      }
    });

    const avgResolutionTimeMs =
      actualCount === 0 ? 0 : totalResolutionTimeMs / actualCount;
    const avgResolutionTimeHours = (
      avgResolutionTimeMs /
      (1000 * 60 * 60)
    ).toFixed(1);

    // Format for display (e.g., "4h 12m" or just keep decimals)
    const hours = Math.floor(avgResolutionTimeHours);
    const minutes = Math.round((avgResolutionTimeHours - hours) * 60);
    const avgResolutionTimeDisplay = `${hours}h ${minutes}m`;

    res.json({
      totalTickets,
      successRate: `${successRate}%`,
      avgResolutionTime: avgResolutionTimeDisplay,
    });
  } catch (error) {
    console.error("Report Stats Error:", error);
    res.status(500).json({ message: "Server error", error: error.message });
  }
};

// GET /api/reports/employee-performance/:userId
export const getEmployeePerformance = async (req, res) => {
  try {
    const { userId } = req.params;

    // First ensure the user exists
    const employee = await User.findById(userId).select("name email role");
    if (!employee) {
      return res.status(404).json({ message: "Employee not found" });
    }

    // Since assignments are in TicketAssignment, we need to find tickets assigned to this user
    // We import TicketAssignment if missing, or use mongoose.model
    const mongoose = await import("mongoose");
    const TicketAssignment = mongoose.default.model("TicketAssignment");

    const assignments = await TicketAssignment.find({
      user: userId,
      removedAt: null,
    });
    const ticketIds = assignments.map((a) => a.ticket);

    // Fetch all relevant tickets
    const tickets = await Ticket.find({ _id: { $in: ticketIds } });

    const totalAssigned = tickets.length;
    const openStatus = ["open", "in_progress", "waiting_for_info"];
    const openTickets = tickets.filter((t) =>
      openStatus.includes(t.status),
    ).length;
    const resolvedTicketsData = tickets.filter((t) =>
      ["resolved", "closed"].includes(t.status),
    );

    // SLA Metrics
    let resolvedWithoutBreach = 0;
    let respondedWithoutBreach = 0;
    let totalResponded = 0;

    let totalResolutionTimeMs = 0;
    let validResolutionTimes = 0;

    let totalResponseTimeMs = 0;
    let validResponseTimes = 0;

    const now = new Date();

    tickets.forEach((t) => {
      // 1. Resolution SLA Adherence
      // We consider it breached if resolutionSLABreached is true OR if it's currently open and past due
      const isDynamicResolutionBreach =
        t.resolutionDueAt &&
        new Date(t.resolutionDueAt) < now &&
        openStatus.includes(t.status);

      const isResolutionBreached =
        t.resolutionSLABreached || isDynamicResolutionBreach;

      // We calculate resolution adherence based on ALL tickets that had a due date
      if (t.resolutionDueAt) {
        if (!isResolutionBreached) resolvedWithoutBreach++;
      }

      // 2. Response SLA Adherence
      if (t.responseDueAt) {
        totalResponded++;
        const isDynamicResponseBreach =
          !t.firstResponseAt &&
          new Date(t.responseDueAt) < now &&
          openStatus.includes(t.status);

        const isResponseBreached =
          t.responseSLABreached || isDynamicResponseBreach;
        if (!isResponseBreached) respondedWithoutBreach++;
      }

      // 3. Average Resolution Time
      if (t.resolvedAt && t.createdAt) {
        totalResolutionTimeMs += new Date(t.resolvedAt) - new Date(t.createdAt);
        validResolutionTimes++;
      }

      // 4. Average Response Time
      if (t.firstResponseAt && t.createdAt) {
        totalResponseTimeMs +=
          new Date(t.firstResponseAt) - new Date(t.createdAt);
        validResponseTimes++;
      }
    });

    // Formatting Averages
    const avgResTimeMs = validResolutionTimes
      ? totalResolutionTimeMs / validResolutionTimes
      : 0;
    const avgRespTimeMs = validResponseTimes
      ? totalResponseTimeMs / validResponseTimes
      : 0;

    const formatMsToHoursMins = (ms) => {
      if (ms === 0) return "N/A";
      const hours = Math.floor(ms / (1000 * 60 * 60));
      const minutes = Math.floor((ms % (1000 * 60 * 60)) / (1000 * 60));
      return `${hours}h ${minutes}m`;
    };

    // Calculate Percentages
    const resolutionSlaPercent =
      tickets.filter((t) => t.resolutionDueAt).length > 0
        ? Math.round(
            (resolvedWithoutBreach /
              tickets.filter((t) => t.resolutionDueAt).length) *
              100,
          )
        : 100;

    const responseSlaPercent =
      totalResponded > 0
        ? Math.round((respondedWithoutBreach / totalResponded) * 100)
        : 100;

    // Recent Activity (Last 7 days Resolution)
    const last7Days = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dayName = d.toLocaleDateString("en-US", { weekday: "short" });

      // Count resolved tickets on this day
      const count = resolvedTicketsData.filter((t) => {
        if (!t.resolvedAt) return false;
        const resDate = new Date(t.resolvedAt);
        return (
          resDate.getDate() === d.getDate() &&
          resDate.getMonth() === d.getMonth()
        );
      }).length;

      last7Days.push({ name: dayName, tickets: count });
    }

    res.json({
      employee: {
        id: employee._id,
        name: employee.name,
        email: employee.email,
        role: employee.role,
      },
      metrics: {
        totalAssigned,
        openTickets,
        resolvedTickets: resolvedTicketsData.length,
        resolutionSlaPercent,
        responseSlaPercent,
        avgResolutionTime: formatMsToHoursMins(avgResTimeMs),
        avgResponseTime: formatMsToHoursMins(avgRespTimeMs),
      },
      activityChart: last7Days,
    });
  } catch (error) {
    console.error("Employee Performance Error:", error);
    res.status(500).json({ message: "Server error", error: error.message });
  }
};
