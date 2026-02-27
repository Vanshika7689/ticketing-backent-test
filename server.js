import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import connectDB from "./src/config/db.js";
import userRoutes from "./src/routes/userRoutes.js";
import ticketRoutes from "./src/routes/ticketRoutes.js";
import dashboardRoutes from "./src/routes/dashboardRoutes.js";
import authRoutes from "./src/routes/authRoutes.js";
import notificationRoutes from "./src/routes/notificationRoutes.js";
import categoryRoutes from "./src/routes/categoryRoutes.js";
import projectRoutes from "./src/routes/projectRoutes.js";
import reportRoutes from "./src/routes/reportRoutes.js";

dotenv.config();

import cookieParser from "cookie-parser";

import { createServer } from "http";
import { initSocket } from "./src/socket.js";

const app = express();
const httpServer = createServer(app);

// Initialize Socket.io only if not in serverless environment (optional, but good practice)
// On Vercel, explicit socket server creation inside handler might not work as expected
// But since we are using standard node entry point, we can keep it
initSocket(httpServer);

app.use(
  cors({
    origin: true, // Reflects the request origin, allowing access from any network IP
    credentials: true,
  }),
);
app.use(express.json());
app.use(cookieParser());
// Serve uploads from tmp if needed, or just keep as is (won't work for persistence on Vercel)
app.use("/uploads", express.static("uploads"));

// Connect only if not already connected
try {
  await connectDB();
} catch (err) {
  console.error("Failed to connect to DB during startup", err);
}

app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/tickets", ticketRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api", projectRoutes);

if (process.env.NODE_ENV !== 'production') {
  httpServer.listen(process.env.PORT, () => {
    console.log(`Server is running on port ${process.env.PORT}`);
  });
}

export default app;
