import "dotenv/config";
import app from "./server";
import dbConnector from "./models/db";

import { createServer } from "http";
import { Server } from "socket.io";
import { allSockets } from "./sockets/sockets";

const connectDb = dbConnector.connectToDb;

const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"],
  },
});

const port = process.env.PORT ? parseInt(process.env.PORT, 10) : 4000;
const host = "0.0.0.0";

connectDb((err) => {
  if (!err) {
    console.log("Connected to database");
  } else {
    console.warn("MongoDB not available (streaming features will still work):", err.message);
  }
});

allSockets(io);
httpServer.listen(port, host, () => {
  console.log(`Server running on ${host}:${port}`);
});

export { io };
