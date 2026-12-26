import { spawn } from "child_process";
import { Response } from "express";

// ffmpeg and ffprobe read the original file back through this server's own stream endpoint,
// which handles torrent piece fetching and byte-range seeking
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 4000;
const localFileUrl = (infoHash: string, fileIndex: number) =>
  `http://127.0.0.1:${PORT}/api/v1/streaming/stream/${infoHash}/file/${fileIndex}`;

const durationCache = new Map<string, number>();

export function probeDuration(infoHash: string, fileIndex: number): Promise<number> {
  const key = `${infoHash.toLowerCase()}:${fileIndex}`;
  const cached = durationCache.get(key);
  if (cached) return Promise.resolve(cached);

  return new Promise((resolve, reject) => {
    const proc = spawn("ffprobe", [
      "-v", "error",
      "-show_entries", "format=duration",
      "-of", "default=noprint_wrappers=1:nokey=1",
      localFileUrl(infoHash, fileIndex),
    ]);
    let out = "";
    const timer = setTimeout(() => {
      proc.kill("SIGKILL");
      reject(new Error("Timed out reading duration"));
    }, 30000);
    proc.stdout.on("data", (d) => (out += d));
    proc.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.on("close", () => {
      clearTimeout(timer);
      const seconds = parseFloat(out.trim());
      if (!isFinite(seconds) || seconds <= 0) return reject(new Error("Unknown duration"));
      durationCache.set(key, seconds);
      resolve(seconds);
    });
  });
}

// Streams the file with video copied untouched and audio converted to AAC stereo, which every
// phone can decode. Seeking is done by the client restarting this with a new start time.
export function streamConverted(
  infoHash: string,
  fileIndex: number,
  startSeconds: number,
  res: Response
) {
  const args = [
    "-hide_banner",
    "-loglevel", "error",
    ...(startSeconds > 0 ? ["-ss", String(startSeconds)] : []),
    "-i", localFileUrl(infoHash, fileIndex),
    "-map", "0:v:0",
    "-map", "0:a:0",
    "-map", "0:s?",
    "-c:v", "copy",
    "-c:a", "aac",
    "-ac", "2",
    "-b:a", "160k",
    "-c:s", "copy",
    "-avoid_negative_ts", "make_zero",
    "-f", "matroska",
    "pipe:1",
  ];
  const proc = spawn("ffmpeg", args);
  console.log(`[Convert] ${infoHash}/${fileIndex} from ${startSeconds}s`);

  res.writeHead(200, {
    "Content-Type": "video/x-matroska",
    "Cache-Control": "no-store",
  });
  proc.stdout.pipe(res);
  proc.stderr.on("data", (d) => console.error(`[Convert] ffmpeg: ${String(d).trim()}`));
  proc.on("error", (err) => {
    console.error(`[Convert] failed to start ffmpeg: ${err.message}`);
    res.end();
  });

  // Stop converting as soon as the player disconnects (seek, close, episode change)
  res.on("close", () => {
    if (proc.exitCode === null) proc.kill("SIGKILL");
  });
}
