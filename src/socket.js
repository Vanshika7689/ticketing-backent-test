import { Server } from "socket.io";

let io;

export const initSocket = (server) => {
  io = new Server(server, {
    cors: {
      origin: true, // Reflects the request origin to allow network IPs
      methods: ["GET", "POST"],
      credentials: true,
    },
  });

  io.on("connection", (socket) => {
    console.log(`New client connected: ${socket.id}`);

    // Join a room based on User ID (for personal notifications)
    socket.on("joinUserRoom", (userId) => {
      if (userId) {
        socket.join(userId);
        console.log(`User ${userId} joined room: ${userId}`);
      }
    });

    // Join a room based on User Role (for global role-based updates like Admin Dashboard)
    socket.on("joinRoleRoom", (role) => {
      if (role) {
        const roomName = `role-${role}`;
        socket.join(roomName);
        console.log(`Socket ${socket.id} joined role room: ${roomName}`);
      }
    });

    // Join a room based on Ticket ID (for chat updates)
    socket.on("joinTicketRoom", (ticketId) => {
      if (ticketId) {
        socket.join(ticketId);
        console.log(`Socket ${socket.id} joined ticket room: ${ticketId}`);
      }
    });

    // Leave a room
    socket.on("leaveTicketRoom", (ticketId) => {
      if (ticketId) {
        socket.leave(ticketId);
        console.log(`Socket ${socket.id} left ticket room: ${ticketId}`);
      }
    });

    socket.on("disconnect", () => {
      console.log(`Client disconnected: ${socket.id}`);
    });
  });

  return io;
};

export const getIO = () => {
  if (!io) {
    throw new Error("Socket.io not initialized!");
  }
  return io;
};
