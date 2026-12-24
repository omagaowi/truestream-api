import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import { dbFindToken, dbFindUserByUserID } from "../models/dbUtils";
import { UserType } from "../types";
import dbConnector from "../models/db";
import { safeEmit } from "./sockets-utils";

const { getDb } = dbConnector;

export const allSockets = (io: Server) => {
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth.token;
      const jwtSecret = process.env.JWT_SECRET;
      if (typeof token !== "string" || !token || !jwtSecret) {
        return next(new Error("Authentication error"));
      }

      const decoded = jwt.verify(token, jwtSecret);
      if (
        typeof decoded !== "object" ||
        decoded === null ||
        typeof decoded.user_id !== "string" ||
        !decoded.user_id
      ) {
        return next(new Error("Authentication error"));
      }

      const db = getDb();
      const tokenData = await dbFindToken(db, token);
      if (!tokenData || tokenData.user_id !== decoded.user_id) {
        return next(new Error("Authentication error"));
      }

      const userData = await dbFindUserByUserID(db, decoded.user_id);
      if (!userData || userData.user_id !== decoded.user_id) {
        return next(new Error("Authentication error"));
      }

      socket.data.user = userData;
      return next();
    } catch {
      return next(new Error("Authentication error"));
    }
  });

  io.on("connection", (socket) => {
    const userData = socket.data.user as UserType;
    console.log("user connected", socket.id);
    socket.join(userData.user_id);

    safeEmit(io.to(userData.user_id), "start", { data: true }).catch((error) => {
      console.error("Failed to emit start event", error);
    });

    socket.on("disconnect", (data) => {
      console.log("disconnected", data);
    });
  });
};
