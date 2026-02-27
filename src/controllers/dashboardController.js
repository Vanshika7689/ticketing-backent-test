import mongoose from "mongoose";
import Ticket from "../models/Ticket.js";
import Project from "../models/Project.js";
import ProjectMember from "../models/ProjectMember.js";
import TicketAssignment from "../models/TicketAssignment.js";

export const getDashboardStats = async (req, res) => {
  try {
    const userId = req.user.id;
    const userRole = req.user.role;

    let stats = {};

    if (userRole === "admin") {
      // 1. Admin Stats (Global with Trends)
      const now = new Date();
      const timeRange = req.query.timeRange || "last7days";
      let days = 7;
      if (timeRange === "last30days") days = 30;
      if (timeRange === "last90days") days = 90;
      if (timeRange === "alltime") days = 365;

      const startDate = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
      const todayStart = new Date(now);
      todayStart.setHours(0, 0, 0, 0);

      const matchStage = {};
      if (req.query.projectId && req.query.projectId !== "all") {
        matchStage.project = new mongoose.Types.ObjectId(req.query.projectId);
      }

      const statsAggregation = await Ticket.aggregate([
        { $match: matchStage },
        {
          $facet: {
            current: [
              {
                $group: {
                  _id: null,
                  total: { $sum: 1 },
                  active: {
                    $sum: {
                      $cond: [
                        {
                          $in: [
                            "$status",
                            ["open", "in_progress", "waiting_for_info"],
                          ],
                        },
                        1,
                        0,
                      ],
                    },
                  },
                  resolved: {
                    $sum: { $cond: [{ $eq: ["$status", "resolved"] }, 1, 0] },
                  },
                  breached: {
                    $sum: {
                      $cond: [
                        {
                          $or: [
                            "$responseSLABreached",
                            "$resolutionSLABreached",
                            {
                              $and: [
                                {
                                  $in: [
                                    "$status",
                                    ["open", "in_progress", "waiting_for_info"],
                                  ],
                                },
                                { $lt: ["$resolutionDueAt", new Date()] },
                                {
                                  $ne: [
                                    { $type: "$resolutionDueAt" },
                                    "missing",
                                  ],
                                },
                              ],
                            },
                            {
                              $and: [
                                {
                                  $in: [
                                    "$status",
                                    ["open", "in_progress", "waiting_for_info"],
                                  ],
                                },
                                { $lt: ["$responseDueAt", new Date()] },
                                { $not: ["$firstResponseAt"] },
                                {
                                  $ne: [{ $type: "$responseDueAt" }, "missing"],
                                },
                              ],
                            },
                          ],
                        },
                        1,
                        0,
                      ],
                    },
                  },
                  totalResponseTime: {
                    $sum: {
                      $cond: [
                        { $ifNull: ["$firstResponseAt", false] },
                        { $subtract: ["$firstResponseAt", "$createdAt"] },
                        0,
                      ],
                    },
                  },
                  respondedCount: {
                    $sum: {
                      $cond: [{ $ifNull: ["$firstResponseAt", false] }, 1, 0],
                    },
                  },
                  newToday: {
                    $sum: {
                      $cond: [{ $gte: ["$createdAt", todayStart] }, 1, 0],
                    },
                  },
                },
              },
            ],
            pastPeriod: [
              { $match: { createdAt: { $lt: startDate } } },
              {
                $group: {
                  _id: null,
                  total: { $sum: 1 },
                  resolved: {
                    $sum: { $cond: [{ $eq: ["$status", "resolved"] }, 1, 0] },
                  },
                  totalResponseTime: {
                    $sum: {
                      $cond: [
                        { $ifNull: ["$firstResponseAt", false] },
                        { $subtract: ["$firstResponseAt", "$createdAt"] },
                        0,
                      ],
                    },
                  },
                  respondedCount: {
                    $sum: {
                      $cond: [{ $ifNull: ["$firstResponseAt", false] }, 1, 0],
                    },
                  },
                },
              },
            ],
            newThisPeriod: [
              { $match: { createdAt: { $gte: startDate } } },
              { $count: "count" },
            ],
          },
        },
      ]);

      const current = statsAggregation[0].current[0] || {
        total: 0,
        active: 0,
        resolved: 0,
        breached: 0,
        totalResponseTime: 0,
        respondedCount: 0,
        newToday: 0,
      };

      const past = statsAggregation[0].pastPeriod[0] || {
        total: 0,
        resolved: 0,
        totalResponseTime: 0,
        respondedCount: 0,
      };

      const newThisPeriodCount =
        statsAggregation[0].newThisPeriod[0]?.count || 0;

      // Calculations
      const avgResponseTime =
        current.respondedCount > 0
          ? current.totalResponseTime / current.respondedCount
          : 0;
      const pastAvgResponseTime =
        past.respondedCount > 0
          ? past.totalResponseTime / past.respondedCount
          : 0;

      const resolutionRate =
        current.total > 0
          ? Math.round((current.resolved / current.total) * 100)
          : 0;
      const pastResolutionRate =
        past.total > 0 ? Math.round((past.resolved / past.total) * 100) : 0;

      // Trends
      // Total Tickets Trend: % increase based on new tickets this period
      const previousTotal = current.total - newThisPeriodCount;
      const totalTrend =
        previousTotal > 0
          ? Math.round((newThisPeriodCount / previousTotal) * 100)
          : 0;

      // Avg Response Trend: % change (negative is good)
      const responseTrend =
        pastAvgResponseTime > 0
          ? Math.round(
              ((avgResponseTime - pastAvgResponseTime) / pastAvgResponseTime) *
                100,
            )
          : 0;

      // Resolution Rate Trend: simple difference
      const resolutionTrend = resolutionRate - pastResolutionRate;

      // 2. Activity Trends (Daily for dynamic period)
      const activity = await Ticket.aggregate([
        {
          $match: {
            createdAt: { $gte: startDate },
            ...matchStage,
          },
        },
        {
          $group: {
            _id: {
              $dateToString: { format: "%Y-%m-%d", date: "$createdAt" },
            },
            tickets: { $sum: 1 },
            resolved: {
              $sum: { $cond: [{ $eq: ["$status", "resolved"] }, 1, 0] },
            },
          },
        },
        { $sort: { _id: 1 } },
      ]);

      // Fill in missing days
      const filledActivity = [];
      const chartDays = Math.min(days, 90); // Cap chart at 90 days to prevent overwhelming the UI
      for (let i = chartDays - 1; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(d.getDate() - i);
        const dateStr = d.toISOString().split("T")[0];
        const dayName =
          chartDays <= 7
            ? d.toLocaleDateString("en-US", { weekday: "short" })
            : dateStr;

        const found = activity.find((a) => a._id === dateStr);
        filledActivity.push({
          name: dayName,
          tickets: found ? found.tickets : 0,
          resolved: found ? found.resolved : 0,
        });
      }

      // 3. Category Distribution
      const byCategory = await Ticket.aggregate([
        { $match: matchStage },
        {
          $group: {
            _id: "$category",
            value: { $sum: 1 },
          },
        },
        {
          $lookup: {
            from: "ticketcategories",
            localField: "_id",
            foreignField: "_id",
            as: "categoryDetails",
          },
        },
        {
          $project: {
            name: { $arrayElemAt: ["$categoryDetails.name", 0] },
            value: 1,
          },
        },
      ]);

      const formattedByCategory = byCategory.map((c) => ({
        name: c.name || "Uncategorized",
        value: c.value,
      }));

      // 4. Timeline Met & Before Time Logic
      const resolvedTicketsCurrent = await Ticket.find({
        status: "resolved",
        createdAt: { $gte: todayStart }, // Or we can do all resolved ever? let's do all time or just general ratio
        ...matchStage,
      });
      // Let's do all time resolved ratio for the widget since it's a global success ratio
      const allResolved = await Ticket.find({
        status: { $in: ["resolved", "closed"] },
        ...matchStage,
      });
      let metCount = 0;
      let beforeCount = 0;
      allResolved.forEach((t) => {
        const resolutionDate = t.resolvedAt || t.closedAt;
        if (
          !t.resolutionSLABreached &&
          (!t.resolutionDueAt ||
            (resolutionDate && resolutionDate <= t.resolutionDueAt))
        ) {
          metCount++;
          // If resolving took less than half the allowed time
          if (resolutionDate && t.createdAt && t.resolutionDueAt) {
            const allowedTime =
              t.resolutionDueAt.getTime() - t.createdAt.getTime();
            const actualTime = resolutionDate.getTime() - t.createdAt.getTime();
            if (actualTime < allowedTime / 2) {
              beforeCount++;
            }
          }
        }
      });
      const totalRes = allResolved.length || 1;
      const timelineMet = Math.round((metCount / totalRes) * 100);
      const beforeTime = Math.round((beforeCount / totalRes) * 100);

      // 5. Upcoming Tickets
      const upcomingTickets = await Ticket.find({
        status: { $in: ["open", "in_progress", "waiting_for_info"] },
        resolutionDueAt: { $exists: true },
        ...matchStage,
      })
        .sort({ resolutionDueAt: 1 }) // Closest due dates first
        .limit(3)
        .select("ticketSerialId title resolutionDueAt priority");

      stats = {
        total: current.total,
        totalTrend: totalTrend >= 0 ? `+${totalTrend}%` : `${totalTrend}%`,

        avgResponseTime: avgResponseTime,
        responseTrend:
          responseTrend > 0 ? `+${responseTrend}%` : `${responseTrend}%`,
        responseTrendGood: responseTrend <= 0, // Lower is better

        resolutionRate: resolutionRate, // Percentage
        resolutionTrend:
          resolutionTrend >= 0 ? `+${resolutionTrend}%` : `${resolutionTrend}%`,

        pending: current.active,
        pendingTrend: `+${current.newToday} new today`,

        active: current.active,
        resolved: current.resolved,
        breached: current.breached,

        activity: filledActivity,
        byCategory: formattedByCategory,

        timelineMet,
        beforeTime,
        upcomingTickets,
      };
    } else if (userRole === "team_lead") {
      // 2. Team Lead Stats (Project Scoped)
      // Get projects where user is lead
      // 2. Team Lead Stats (Project Scoped)
      // Get projects where user is lead
      const memberships = await ProjectMember.find({
        user: userId,
        roleInProject: "team_lead",
      }).select("project");
      let projectIds = memberships.map((m) => m.project);

      // Filtering by specific project if requested
      if (req.query.project) {
        // Verify lead has access to this project
        const requestedProjectId = req.query.project;
        const matchedProject = projectIds.find(
          (pid) => pid.toString() === requestedProjectId,
        );

        if (matchedProject) {
          projectIds = [matchedProject];
        } else {
          // If they request a project they aren't leading, return 0 stats or error?
          // Let's return 0 stats for safety/privacy
          projectIds = [];
        }
      }

      // Aggregation for performance
      const aggregation = await Ticket.aggregate([
        { $match: { project: { $in: projectIds } } },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            active: {
              $sum: {
                $cond: [
                  {
                    $in: [
                      "$status",
                      ["open", "in_progress", "waiting_for_info"],
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            resolved: {
              $sum: { $cond: [{ $eq: ["$status", "resolved"] }, 1, 0] },
            },
            breached: {
              $sum: {
                $cond: [
                  {
                    $or: [
                      "$responseSLABreached",
                      "$resolutionSLABreached",
                      {
                        $and: [
                          {
                            $in: [
                              "$status",
                              ["open", "in_progress", "waiting_for_info"],
                            ],
                          },
                          { $lt: ["$resolutionDueAt", new Date()] },
                          { $ne: [{ $type: "$resolutionDueAt" }, "missing"] },
                        ],
                      },
                      {
                        $and: [
                          {
                            $in: [
                              "$status",
                              ["open", "in_progress", "waiting_for_info"],
                            ],
                          },
                          { $lt: ["$responseDueAt", new Date()] },
                          { $not: ["$firstResponseAt"] },
                          { $ne: [{ $type: "$responseDueAt" }, "missing"] },
                        ],
                      },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            // Calculate Average Response Time
            totalResponseTime: {
              $sum: {
                $cond: [
                  { $ifNull: ["$firstResponseAt", false] },
                  { $subtract: ["$firstResponseAt", "$createdAt"] },
                  0,
                ],
              },
            },
            respondedCount: {
              $sum: {
                $cond: [{ $ifNull: ["$firstResponseAt", false] }, 1, 0],
              },
            },
          },
        },
      ]);

      const data = aggregation[0] || {
        total: 0,
        active: 0,
        resolved: 0,
        breached: 0,
        totalResponseTime: 0,
        respondedCount: 0,
      };

      // Calculate "Unassigned" (Active tickets with no active assignment)
      // 1. Get all active ticket IDs for these projects
      const activeTickets = await Ticket.find({
        project: { $in: projectIds },
        status: { $in: ["open", "in_progress", "waiting_for_info"] },
      }).select("_id");

      const activeTicketIds = activeTickets.map((t) => t._id);

      // 2. Get distinct ticket IDs that HAVE an active assignment
      const assignedTicketIds = await TicketAssignment.find({
        ticket: { $in: activeTicketIds },
        removedAt: null,
      }).distinct("ticket");

      // 3. Unassigned = Active - Assigned
      // Note: distinct returns strings/objectIds.
      // We need to compare specific IDs to be safe, but length subtraction works if unique.
      // Filter activeTicketIds that are NOT in assignedTicketIds
      const assignedIdsSet = new Set(
        assignedTicketIds.map((id) => id.toString()),
      );
      const unassignedCount = activeTicketIds.filter(
        (id) => !assignedIdsSet.has(id.toString()),
      ).length;

      // Avg Response Time formatting
      let avgResponseTime = 0;
      if (data.respondedCount > 0) {
        avgResponseTime = data.totalResponseTime / data.respondedCount;
      }

      stats = {
        total: data.total,
        active: data.active,
        resolved: data.resolved,
        breached: data.breached,
        unassigned: unassignedCount,
        avgResponseTime: avgResponseTime, // in ms
        successRate:
          data.total > 0 ? Math.round((data.resolved / data.total) * 100) : 0,
      };
    } else if (userRole === "employee") {
      // 3. Employee Stats (Assigned)
      console.log(`[Dashboard] Fetching stats for employee: ${userId}`);
      const assignments = await TicketAssignment.find({
        user: userId,
        removedAt: null,
      }).select("ticket");
      console.log(`[Dashboard] Found ${assignments.length} assignments`);
      const ticketIds = assignments.map((a) => a.ticket);

      const total = ticketIds.length;
      const resolved = await Ticket.countDocuments({
        _id: { $in: ticketIds },
        status: "resolved",
      });
      const breached = await Ticket.countDocuments({
        _id: { $in: ticketIds },
        $or: [
          { responseSLABreached: true },
          { resolutionSLABreached: true },
          {
            status: { $in: ["open", "in_progress", "waiting_for_info"] },
            resolutionDueAt: { $lt: new Date() },
          },
          {
            status: { $in: ["open", "in_progress", "waiting_for_info"] },
            responseDueAt: { $lt: new Date() },
            firstResponseAt: null,
          },
        ],
      });

      stats = {
        assigned: total,
        resolved,
        breached,
        successRate: total > 0 ? Math.round((resolved / total) * 100) : 0,
      };
    } else if (userRole === "client") {
      // 4. Client Stats
      // Projects owned
      const projects = await Project.find({ client: userId }).select("_id");
      const projectIds = projects.map((p) => p._id);

      const total = await Ticket.countDocuments({
        project: { $in: projectIds },
      });
      const resolved = await Ticket.countDocuments({
        project: { $in: projectIds },
        status: "resolved",
      });
      const active = await Ticket.countDocuments({
        project: { $in: projectIds },
        status: { $in: ["open", "in_progress"] },
      });

      stats = { total, active, resolved };
    }

    res.json(stats);
  } catch (error) {
    console.error("Error fetching dashboard stats:", error);
    res
      .status(500)
      .json({ message: "Server error fetching stats", error: error.message });
  }
};
