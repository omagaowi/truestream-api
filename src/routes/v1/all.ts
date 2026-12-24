import express from "express";
import authRouter from "./auth-rts";
import streamingRouter from "./streaming-rts";

const router = express.Router();

router.get("/", (_req, res) => {
  res.send("API v1");
});

router.use("/auth", authRouter);
router.use("/streaming", streamingRouter);

export default router;
