import { Request, Response } from "express";
import { tryCatch } from "../../utils/tryCatch";
import {
  addTorrent,
  getTorrentStatus,
  selectFile,
  streamFile,
  removeTorrent,
  getStats,
  getRangeProgress,
  probeAudio,
  getKnownAudio,
} from "../../services/torrent-client";
import { probeDuration, streamConverted } from "../../services/transcode";

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024)
    return (bytes / (1024 * 1024 * 1024)).toFixed(2) + " GB";
  if (bytes >= 1024 * 1024)
    return (bytes / (1024 * 1024)).toFixed(2) + " MB";
  if (bytes >= 1024) return (bytes / 1024).toFixed(2) + " KB";
  return bytes + " B";
}

export const addTorrentController = async (req: Request, res: Response) => {
  const { magnet } = req.body;
  if (!magnet) {
    return res.status(400).json({ error: "magnet required" });
  }

  console.log("[API] Adding torrent...");
  const { data: info, error } = await tryCatch(addTorrent(magnet));

  if (error) {
    console.error("[API] Error:", error.message);
    return res.status(500).json({ error: error.message });
  }

  if (!info) {
    return res.status(500).json({ error: "Failed to add torrent" });
  }

  const videoExts = [".mp4", ".mkv", ".avi", ".webm", ".mov", ".m4v"];
  const videoFiles = info.files.filter((f) =>
    videoExts.some((ext) => f.name.toLowerCase().endsWith(ext))
  );

  videoFiles.sort((a, b) => a.name.localeCompare(b.name));

  const baseUrl = `${req.protocol}://${req.get("host")}`;

  return res.json({
    infoHash: info.infoHash,
    name: info.name,
    totalSize: info.totalSize,
    totalSizeFormatted: formatSize(info.totalSize),
    fileCount: info.files.length,
    videoFiles: videoFiles.map((f) => ({
      ...f,
      streamUrl: `${baseUrl}/api/v1/streaming/stream/${info.infoHash}/file/${f.index}`,
      selectUrl: `${baseUrl}/api/v1/streaming/stream/${info.infoHash}/select/${f.index}`,
    })),
    allFiles: info.files,
  });
};

export const getTorrentStatusController = (req: Request, res: Response) => {
  const info = getTorrentStatus(req.params.infoHash);
  if (!info) {
    return res.status(404).json({ error: "Torrent not found. Add it first." });
  }
  return res.json(info);
};

export const selectFileController = (req: Request, res: Response) => {
  const { infoHash, fileIndex } = req.params;
  const offset = Math.max(0, parseInt(req.query.offset as string, 10) || 0);
  const wholeFile = req.query.download === "1";
  const success = selectFile(infoHash, parseInt(fileIndex), offset, wholeFile);

  if (!success) {
    return res.status(404).json({ error: "Torrent or file not found" });
  }

  const info = getTorrentStatus(infoHash);
  const file = info?.files[parseInt(fileIndex)];
  const baseUrl = `${req.protocol}://${req.get("host")}`;

  return res.json({
    success: true,
    message: `Selected: ${file?.name}`,
    streamUrl: `${baseUrl}/api/v1/streaming/stream/${infoHash}/file/${fileIndex}`,
  });
};

export const knownAudioController = (_req: Request, res: Response) => {
  return res.json(getKnownAudio());
};

export const audioInfoController = async (req: Request, res: Response) => {
  const { infoHash, fileIndex } = req.params;
  const { data, error } = await tryCatch(probeAudio(infoHash, parseInt(fileIndex)));
  if (error) return res.status(504).json({ error: error.message });
  if (!data) return res.status(404).json({ error: "Torrent or file not found" });
  return res.json(data);
};

export const durationController = async (req: Request, res: Response) => {
  const { infoHash, fileIndex } = req.params;
  if (!getTorrentStatus(infoHash)) return res.status(404).json({ error: "Torrent not found" });
  const { data, error } = await tryCatch(probeDuration(infoHash, parseInt(fileIndex)));
  if (error) return res.status(504).json({ error: error.message });
  return res.json({ duration: data });
};

export const convertedStreamController = (req: Request, res: Response) => {
  const { infoHash, fileIndex } = req.params;
  if (!getTorrentStatus(infoHash)) return res.status(404).json({ error: "Torrent not found" });
  const start = Math.max(0, parseFloat(req.query.start as string) || 0);
  streamConverted(infoHash, parseInt(fileIndex), start, res);
};

export const rangeProgressController = (req: Request, res: Response) => {
  const { infoHash, fileIndex } = req.params;
  const offset = Math.max(0, parseInt(req.query.offset as string, 10) || 0);
  const length = Math.max(1, parseInt(req.query.length as string, 10) || 0);
  const progress = getRangeProgress(infoHash, parseInt(fileIndex), offset, length);
  if (!progress) {
    return res.status(404).json({ error: "Torrent or file not found" });
  }
  return res.json(progress);
};

export const streamFileController = (req: Request, res: Response) => {
  const { infoHash, fileIndex } = req.params;
  const range = req.headers.range;

  const success = streamFile(infoHash, parseInt(fileIndex), res, range);
  if (!success) {
    return res
      .status(404)
      .json({ error: "Stream not ready. Add torrent first, then select file." });
  }
};

export const removeTorrentController = (req: Request, res: Response) => {
  const removed = removeTorrent(req.params.infoHash);
  return res.json({ removed });
};

export const getStatsController = (_req: Request, res: Response) => {
  return res.json(getStats());
};
