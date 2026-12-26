import { spawn } from "child_process";
import { Response } from "express";
import { getTorrentStatus } from "./torrent-client";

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
    "-progress", "pipe:2",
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
  const tag = `[Convert] ${infoHash.slice(0, 8)}/${fileIndex}`;
  const startedAt = Date.now();
  console.log(`${tag} start from ${startSeconds}s`);

  res.writeHead(200, {
    "Content-Type": "video/x-matroska",
    "Cache-Control": "no-store",
  });

  // Throughput tracking: bytes sent, ffmpeg's position/speed, and stalls (no output for 3 s+)
  let totalBytes = 0;
  let windowBytes = 0;
  let firstByteMs = 0;
  let lastDataAt = Date.now();
  let stallStart = 0;
  let stallCount = 0;
  let stallMs = 0;
  let outTime = 0;
  let speed = "?";

  proc.stdout.on("data", (chunk: Buffer) => {
    const now = Date.now();
    if (!firstByteMs) {
      firstByteMs = now - startedAt;
      console.log(`${tag} first byte after ${firstByteMs} ms`);
    }
    if (stallStart) {
      const d = now - stallStart;
      stallMs += d;
      console.log(`${tag} stall ended after ${(d / 1000).toFixed(1)}s`);
      stallStart = 0;
    }
    lastDataAt = now;
    totalBytes += chunk.length;
    windowBytes += chunk.length;
  });
  proc.stdout.pipe(res);

  let errBuf = "";
  proc.stderr.on("data", (d) => {
    errBuf += String(d);
    const lines = errBuf.split("\n");
    errBuf = lines.pop() || "";
    for (const line of lines) {
      const m = line.match(/^(\w+)=(.*)$/);
      if (m) {
        if (m[1] === "out_time_us") outTime = parseInt(m[2], 10) / 1e6 || outTime;
        else if (m[1] === "speed") speed = m[2].trim();
      } else if (line.trim()) {
        console.error(`${tag} ffmpeg: ${line.trim()}`);
      }
    }
  });

  const stallTimer = setInterval(() => {
    if (!stallStart && firstByteMs && Date.now() - lastDataAt > 3000) {
      stallStart = lastDataAt;
      stallCount++;
      const t = getTorrentStatus(infoHash);
      console.log(
        `${tag} STALL at ${(startSeconds + outTime).toFixed(0)}s | torrent ${t?.downloadSpeed ?? "?"} KB/s, ${t?.peers ?? "?"} peers`
      );
    }
  }, 1000);

  const statsTimer = setInterval(() => {
    const t = getTorrentStatus(infoHash);
    const elapsed = (Date.now() - startedAt) / 1000;
    console.log(
      `${tag} out ${(windowBytes / 10 / 1024).toFixed(0)} KB/s | pos ${(startSeconds + outTime).toFixed(0)}s | ffmpeg ${speed} | ` +
        `ahead of realtime ${(outTime - elapsed).toFixed(0)}s | torrent ${t?.downloadSpeed ?? "?"} KB/s, ${t?.peers ?? "?"} peers`
    );
    windowBytes = 0;
  }, 10000);

  const finish = (reason: string) => {
    clearInterval(stallTimer);
    clearInterval(statsTimer);
    if (stallStart) stallMs += Date.now() - stallStart;
    const secs = (Date.now() - startedAt) / 1000;
    console.log(
      `${tag} end (${reason}) after ${secs.toFixed(0)}s | ${(totalBytes / 1048576).toFixed(1)} MB, ` +
        `avg ${(totalBytes / secs / 1024).toFixed(0)} KB/s | ${stallCount} stalls, ${(stallMs / 1000).toFixed(0)}s stalled`
    );
  };

  proc.on("error", (err) => {
    console.error(`${tag} failed to start ffmpeg: ${err.message}`);
    res.end();
  });

  let ended = false;
  proc.on("close", (code) => {
    if (!ended) {
      ended = true;
      finish(`ffmpeg exit ${code}`);
    }
  });

  // Stop converting as soon as the player disconnects (seek, close, episode change)
  res.on("close", () => {
    if (!ended) {
      ended = true;
      finish("player disconnected");
    }
    if (proc.exitCode === null) proc.kill("SIGKILL");
  });
}
