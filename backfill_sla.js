import mongoose from "mongoose";
mongoose
  .connect(
    "mongodb+srv://jeetbarbhaya27_db_user:2025_%40Jb2026@ticketgensystem.f7szyem.mongodb.net/tms?appName=TicketGenSystem",
  )
  .then(async () => {
    const schema = new mongoose.Schema(
      {
        status: String,
        resolvedAt: Date,
        updatedAt: Date,
      },
      { collection: "tickets", timestamps: true },
    );
    const Ticket = mongoose.model("TicketUpdate", schema);

    const docs = await Ticket.find({
      status: { $in: ["resolved", "closed"] },
      resolvedAt: { $exists: false },
    });

    console.log(`Found ${docs.length} tickets to update.`);
    let count = 0;
    for (const doc of docs) {
      doc.resolvedAt = doc.updatedAt;
      await doc.save();
      count++;
    }

    console.log(`Updated ${count} tickets.`);
    process.exit();
  })
  .catch(console.error);
