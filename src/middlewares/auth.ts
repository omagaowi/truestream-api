import { NextFunction, Response } from "express";
import dbConnector from "../models/db";
import jwt from "jsonwebtoken";
import "dotenv/config";
import { dbFindToken, dbFindUserByUserID } from "../models/dbUtils";
import { AuthRequest } from "../types";

const authenticateUser = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    req.auth = { user: false, error: "Unauthorized User" };
    return next();
  }

  const parts = authHeader.split(" ");
  if (parts.length !== 2 || parts[0] !== "Bearer" || !parts[1]) {
    req.auth = { user: false, error: "Malformed Access Token" };
    return next();
  }

  try {
    const token = parts[1];
    const decoded = jwt.verify(token, process.env.JWT_SECRET || "");
    if (typeof decoded !== "object" || typeof decoded.user_id !== "string") {
      throw new Error("Invalid Access Token");
    }

    const db = dbConnector.getDb();
    const storedToken = await dbFindToken(db, token);
    if (storedToken.user_id !== decoded.user_id) {
      throw new Error("Invalid Access Token");
    }

    const user = await dbFindUserByUserID(db, decoded.user_id);
    req.auth = { user, error: false };
  } catch {
    req.auth = { user: false, error: "Invalid Access Token" };
  }

  return next();
};

export { authenticateUser };
