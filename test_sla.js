import mongoose from "mongoose";
mongoose
  .connect("mongodb://127.0.0.1:27017/ticket-management-system")
  .then(async () => {
    const schema = new mongoose.Schema(
      {
        status: String,
        resolvedAt: Date,
        resolutionDueAt: Date,
        createdAt: Date,
        resolutionSLABreached: Boolean,
      },
      { collection: "tickets" },
    );
    const Ticket = mongoose.model("TicketTest2", schema);
    const resolved = await Ticket.find({
      status: { $in: ["resolved", "closed"] },
    });
    console.log("Resolved Tickets Count:", resolved.length);
    console.log(
      resolved.map((t) => ({
        status: t.status,
        resolvedAt: t.resolvedAt,
        resolutionDueAt: t.resolutionDueAt,
        createdAt: t.createdAt,
        breached: t.resolutionSLABreached,
      })),
    );
    process.exit();
  })
  .catch(console.error);
