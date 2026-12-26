// Server-side torrent client with file selection
// eslint-disable-next-line @typescript-eslint/no-var-requires
const WebTorrent = require("webtorrent");
import { Response } from "express";
import { PUBLIC_TRACKERS } from "./torrent-search";

interface TorrentFile {
  index: number;
  name: string;
  path: string;
  size: number;
  sizeFormatted: string;
  downloaded: number;
}

export interface ActiveTorrent {
  infoHash: string;
  name: string;
  totalSize: number;
  files: TorrentFile[];
  progress: number;
  downloadSpeed: number;
  uploadSpeed: number;
  peers: number;
  selectedFile: number | null;
}

const IDLE_TIMEOUT_MS = 10 * 60 * 1000;
// Render free has 512 MB RAM; unthrottled downloads buffer faster than they hit disk and get the process OOM-killed
const DOWNLOAD_LIMIT_BYTES = Number(process.env.DOWNLOAD_LIMIT_MBPS ?? 3) * 1024 * 1024;
const PREBUFFER_BYTES = 20 * 1024 * 1024;
// MKV and some MP4 files keep their seek index at the end of the file
const TAIL_BYTES = 4 * 1024 * 1024;

const client = new WebTorrent({
  maxConns: Number(process.env.MAX_CONNS ?? 12),
  downloadLimit: DOWNLOAD_LIMIT_BYTES,
  dht: true,
  lsd: false,
  utp: false,
  // Tiny upload rate: keeps peers from choking us without spending bandwidth on seeding
  uploadLimit: 16 * 1024,
});
const activeTorrents = new Map<string, any>();
const lastAccess = new Map<string, number>();
const openStreams = new Map<string, number>();
const lastStreamedAt = new Map<string, number>();

function touch(hash: string) {
  lastAccess.set(hash, Date.now());
}

setInterval(() => {
  const now = Date.now();
  for (const hash of activeTorrents.keys()) {
    if ((openStreams.get(hash) ?? 0) > 0) continue;
    if (now - (lastAccess.get(hash) ?? 0) > IDLE_TIMEOUT_MS) {
      console.log(`[Torrent] Removing idle torrent: ${hash}`);
      removeTorrent(hash);
    }
  }
}, 60 * 1000);

// A torrent streamed this recently is treated as still playing (players pause between range requests)
const RECENTLY_STREAMED_MS = 2 * 60 * 1000;

function isPlaying(hash: string) {
  if ((openStreams.get(hash) ?? 0) > 0) return true;
  return lastStreamedAt.has(hash) && Date.now() - (lastStreamedAt.get(hash) ?? 0) < RECENTLY_STREAMED_MS;
}

// Single-user app: drop everything else so the new stream gets the connections and memory,
// but keep whatever is playing so the next episode can be prepared alongside it
function removeOtherTorrents(keepHash: string | null) {
  for (const torrent of client.torrents.slice()) {
    const hash = torrent.infoHash?.toLowerCase();
    if (hash && hash !== keepHash && !isPlaying(hash)) removeTorrent(hash);
  }
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024)
    return (bytes / (1024 * 1024 * 1024)).toFixed(2) + " GB";
  if (bytes >= 1024 * 1024)
    return (bytes / (1024 * 1024)).toFixed(2) + " MB";
  if (bytes >= 1024) return (bytes / 1024).toFixed(2) + " KB";
  return bytes + " B";
}

function getInfoHash(magnet: string): string | null {
  const match = magnet.match(/btih:([a-fA-F0-9]{40})/i);
  return match ? match[1].toLowerCase() : null;
}

const METADATA_TIMEOUT_MS = 60000;

function waitForMetadata(torrent: any): Promise<ActiveTorrent> {
  return new Promise((resolve, reject) => {
    const onReady = () => {
      clearTimeout(timeout);
      const hash = torrent.infoHash.toLowerCase();
      activeTorrents.set(hash, torrent);
      touch(hash);
      deselectAll(torrent);
      console.log(
        `[Torrent] Metadata received: ${torrent.name} (${torrent.files.length} files)`
      );
      resolve(getTorrentInfo(torrent));
    };

    const timeout = setTimeout(() => {
      torrent.removeListener("ready", onReady);
      // A leftover metadata-less torrent would make the next attempt return an empty file list
      removeTorrent(torrent.infoHash);
      reject(new Error("No peers responded for this source. Try another one."));
    }, METADATA_TIMEOUT_MS);

    if (torrent.ready) return onReady();
    torrent.once("ready", onReady);
    torrent.once("error", (err: Error) => {
      clearTimeout(timeout);
      console.error(`[Torrent] Error: ${err.message}`);
      reject(err);
    });
  });
}

export async function addTorrent(magnet: string): Promise<ActiveTorrent> {
  const hash = getInfoHash(magnet);
  removeOtherTorrents(hash);

  if (hash) {
    const existing = activeTorrents.get(hash) ?? client.get(hash);
    if (existing) {
      touch(hash);
      return waitForMetadata(existing);
    }
  }

  console.log("[Torrent] Adding torrent, waiting for metadata...");
  const torrent = client.add(magnet, {
    announce: [
      "wss://tracker.openwebtorrent.com",
      "wss://tracker.btorrent.xyz",
      "wss://tracker.webtorrent.dev",
      ...PUBLIC_TRACKERS,
    ],
    maxWebConns: 10,
  });
  return waitForMetadata(torrent);
}

function getTorrentInfo(torrent: any): ActiveTorrent {
  return {
    infoHash: torrent.infoHash,
    name: torrent.name,
    totalSize: torrent.length,
    files: torrent.files.map((file: any, index: number) => ({
      index,
      name: file.name,
      path: file.path,
      size: file.length,
      sizeFormatted: formatSize(file.length),
      downloaded: file.downloaded,
    })),
    progress: Math.round(torrent.progress * 100),
    downloadSpeed: Math.round(torrent.downloadSpeed / 1024),
    uploadSpeed: Math.round(torrent.uploadSpeed / 1024),
    peers: torrent.numPeers,
    selectedFile: null,
  };
}

export function getTorrentStatus(infoHash: string): ActiveTorrent | null {
  const torrent = activeTorrents.get(infoHash.toLowerCase());
  if (!torrent) return null;
  touch(infoHash.toLowerCase());
  return getTorrentInfo(torrent);
}

// WebTorrent selects the whole torrent when metadata arrives; per-file deselect() doesn't undo that
function deselectAll(torrent: any) {
  torrent.deselect(0, torrent.pieces.length - 1, false);
  torrent.files.forEach((f: any) => f.deselect());
}

function pieceRange(torrent: any, file: any, start: number, length: number) {
  const from = Math.max(0, Math.min(start, file.length - 1));
  const to = Math.max(from, Math.min(from + length, file.length) - 1);
  return {
    first: Math.floor((file.offset + from) / torrent.pieceLength),
    last: Math.floor((file.offset + to) / torrent.pieceLength),
  };
}

export function selectFile(
  infoHash: string,
  fileIndex: number,
  offset = 0,
  wholeFile = false
): boolean {
  const torrent = activeTorrents.get(infoHash.toLowerCase());
  if (!torrent) return false;

  const file = torrent.files[fileIndex];
  if (!file) return false;

  deselectAll(torrent);
  // Only fetch what playback needs first; the player's range requests drive the rest
  const regions = [
    { start: 0, length: PREBUFFER_BYTES, priority: 1 },
    { start: file.length - TAIL_BYTES, length: TAIL_BYTES, priority: 1 },
  ];
  if (offset > 0) regions.push({ start: offset, length: PREBUFFER_BYTES, priority: 2 });
  // Downloads fetch the whole file ahead of the phone, at lower priority than playback
  if (wholeFile) regions.push({ start: 0, length: file.length, priority: 0 });
  for (const region of regions) {
    const { first, last } = pieceRange(torrent, file, region.start, region.length);
    torrent.select(first, last, region.priority);
  }

  console.log(
    `[Torrent] Selected file: ${file.name} (${formatSize(file.length)})`
  );
  return true;
}

const PROBE_HEAD_BYTES = 2 * 1024 * 1024;
const PROBE_TIMEOUT_MS = 30000;

// Codec markers as they appear in MKV CodecIDs and MP4 sample-entry boxes
const AUDIO_MARKERS: { marker: string; codec: string; label: string }[] = [
  { marker: "A_EAC3", codec: "eac3", label: "Dolby Digital Plus" },
  { marker: "ec-3", codec: "eac3", label: "Dolby Digital Plus" },
  { marker: "A_AC3", codec: "ac3", label: "Dolby Digital" },
  { marker: "ac-3", codec: "ac3", label: "Dolby Digital" },
  { marker: "A_DTS", codec: "dts", label: "DTS" },
  { marker: "dtsc", codec: "dts", label: "DTS" },
  { marker: "dtsh", codec: "dts", label: "DTS" },
  { marker: "A_TRUEHD", codec: "truehd", label: "Dolby TrueHD" },
  { marker: "A_AAC", codec: "aac", label: "AAC" },
  { marker: "mp4a", codec: "aac", label: "AAC" },
  { marker: "A_OPUS", codec: "opus", label: "Opus" },
  { marker: "A_MPEG/L3", codec: "mp3", label: "MP3" },
  { marker: "A_VORBIS", codec: "vorbis", label: "Vorbis" },
  { marker: "A_FLAC", codec: "flac", label: "FLAC" },
];

// Phones commonly lack app-accessible decoders for these, so they play without sound
const UNSUPPORTED_AUDIO = new Set(["eac3", "ac3", "dts", "truehd"]);

export interface AudioInfo {
  codecs: string[];
  labels: string[];
  supported: boolean;
}

const audioCache = new Map<string, AudioInfo>();

function readBytes(file: any, start: number, end: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    const stream = file.createReadStream({ start, end });
    const timer = setTimeout(() => {
      stream.destroy();
      reject(new Error("Timed out reading file header"));
    }, PROBE_TIMEOUT_MS);
    stream.on("data", (c: Buffer) => chunks.push(c));
    stream.on("end", () => {
      clearTimeout(timer);
      resolve(Buffer.concat(chunks));
    });
    stream.on("error", (err: Error) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

const MAX_MOOV_BYTES = 40 * 1024 * 1024;

// The MP4 index (moov) holds the audio description; it can sit at the start or end and run
// past a few MB on long films, so walk the top-level boxes to find and read all of it
async function readMp4Moov(file: any): Promise<Buffer | null> {
  let offset = 0;
  for (let i = 0; i < 16 && offset + 8 <= file.length; i++) {
    const header = await readBytes(file, offset, Math.min(offset + 16, file.length) - 1);
    let size = header.readUInt32BE(0);
    const type = header.toString("latin1", 4, 8);
    if (size === 1) size = Number(header.readBigUInt64BE(8));
    else if (size === 0) size = file.length - offset;
    if (size < 8) return null;
    if (type === "moov") {
      if (size > MAX_MOOV_BYTES) return null;
      return readBytes(file, offset, offset + size - 1);
    }
    offset += size;
  }
  return null;
}

// Reads the file's header (or an MP4's index) to find the audio codec
export async function probeAudio(infoHash: string, fileIndex: number): Promise<AudioInfo | null> {
  const key = `${infoHash.toLowerCase()}:${fileIndex}`;
  const cached = audioCache.get(key);
  if (cached) return cached;

  const torrent = activeTorrents.get(infoHash.toLowerCase());
  const file = torrent?.files[fileIndex];
  if (!torrent || !file) return null;
  touch(infoHash.toLowerCase());

  const head = await readBytes(file, 0, Math.min(PROBE_HEAD_BYTES, file.length) - 1);
  let text = head.toString("latin1");
  const isMkv = head.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  if (!isMkv) {
    const moov = await readMp4Moov(file);
    if (moov) text = moov.toString("latin1");
  }

  const found = AUDIO_MARKERS.filter((m) => text.includes(m.marker));
  const codecs = [...new Set(found.map((m) => m.codec))];
  const labels = [...new Set(found.map((m) => m.label))];
  // Supported if at least one track can play; unknown containers are given the benefit of the doubt
  const supported = codecs.length === 0 || codecs.some((c) => !UNSUPPORTED_AUDIO.has(c));
  const info = { codecs, labels, supported };
  audioCache.set(key, info);
  console.log(`[Probe] ${file.name}: audio ${labels.join(", ") || "unknown"}${supported ? "" : " (unsupported)"}`);
  return info;
}

// Audio results already probed, per torrent (files in one torrent nearly always share a codec)
export function getKnownAudio(): Record<string, AudioInfo> {
  const known: Record<string, AudioInfo> = {};
  for (const [key, info] of audioCache) {
    const hash = key.split(":")[0];
    // If any file in a torrent is unsupported, report that
    if (!known[hash] || !info.supported) known[hash] = info;
  }
  return known;
}

export function getRangeProgress(
  infoHash: string,
  fileIndex: number,
  offset: number,
  length: number
): { readyPieces: number; totalPieces: number } | null {
  const torrent = activeTorrents.get(infoHash.toLowerCase());
  const file = torrent?.files[fileIndex];
  if (!torrent || !file) return null;
  touch(infoHash.toLowerCase());

  const { first, last } = pieceRange(torrent, file, offset, length);
  let readyPieces = 0;
  for (let i = first; i <= last; i++) if (torrent.bitfield.get(i)) readyPieces++;
  return { readyPieces, totalPieces: last - first + 1 };
}

export function streamFile(
  infoHash: string,
  fileIndex: number,
  res: Response,
  range?: string
): boolean {
  const torrent = activeTorrents.get(infoHash.toLowerCase());
  if (!torrent) {
    console.log("[Stream] Torrent not found");
    return false;
  }

  const file = torrent.files[fileIndex];
  if (!file) {
    console.log("[Stream] File not found");
    return false;
  }


  const hash = infoHash.toLowerCase();
  touch(hash);
  openStreams.set(hash, (openStreams.get(hash) ?? 0) + 1);
  lastStreamedAt.set(hash, Date.now());

  const fileSize = file.length;
  const mimeType = getMimeType(file.name);

  console.log(`[Stream] Streaming: ${file.name} (${formatSize(fileSize)})`);

  let stream: any;

  if (range) {
    const [rawStart, rawEnd] = range.replace(/bytes=/, "").split(",")[0].split("-");
    // "bytes=-N" asks for the last N bytes
    const start = rawStart
      ? parseInt(rawStart, 10)
      : Math.max(fileSize - parseInt(rawEnd, 10), 0);
    const end = rawStart && rawEnd ? Math.min(parseInt(rawEnd, 10), fileSize - 1) : fileSize - 1;
    if (isNaN(start) || isNaN(end) || start > end || start >= fileSize) {
      res.writeHead(416, { "Content-Range": `bytes */${fileSize}` });
      res.end();
      return true;
    }
    const chunkSize = end - start + 1;

    res.writeHead(206, {
      "Content-Range": `bytes ${start}-${end}/${fileSize}`,
      "Accept-Ranges": "bytes",
      "Content-Length": chunkSize,
      "Content-Type": mimeType,
    });

    stream = file.createReadStream({ start, end });
  } else {
    res.writeHead(200, {
      "Content-Length": fileSize,
      "Content-Type": mimeType,
      "Accept-Ranges": "bytes",
    });

    stream = file.createReadStream();
  }

  stream.on("error", (err: any) => {
    if (err.code === "PREMATURE_CLOSE") {
      console.log(`[Stream] Client disconnected: ${file.name}`);
    } else {
      console.error(`[Stream] Error: ${err.message}`);
    }
  });

  res.on("close", () => {
    stream.destroy();
    openStreams.set(hash, Math.max((openStreams.get(hash) ?? 1) - 1, 0));
    lastStreamedAt.set(hash, Date.now());
    touch(hash);
  });

  stream.pipe(res);

  return true;
}

export function removeTorrent(infoHash: string): boolean {
  const torrent =
    activeTorrents.get(infoHash.toLowerCase()) ?? client.get(infoHash.toLowerCase());
  if (torrent) {
    torrent.destroy();
    activeTorrents.delete(infoHash.toLowerCase());
    lastAccess.delete(infoHash.toLowerCase());
    openStreams.delete(infoHash.toLowerCase());
    lastStreamedAt.delete(infoHash.toLowerCase());
    console.log(`[Torrent] Removed: ${infoHash}`);
    return true;
  }
  return false;
}

export function getStats() {
  return {
    activeTorrents: activeTorrents.size,
    downloadSpeed: Math.round(client.downloadSpeed / 1024),
    uploadSpeed: Math.round(client.uploadSpeed / 1024),
    torrents: Array.from(activeTorrents.values()).map((t: any) => ({
      infoHash: t.infoHash,
      name: t.name,
      progress: Math.round(t.progress * 100),
      peers: t.numPeers,
    })),
  };
}

function getMimeType(filename: string): string {
  const ext = filename.split(".").pop()?.toLowerCase();
  const types: Record<string, string> = {
    mp4: "video/mp4",
    mkv: "video/x-matroska",
    avi: "video/x-msvideo",
    webm: "video/webm",
    mov: "video/quicktime",
    m4v: "video/x-m4v",
    wmv: "video/x-ms-wmv",
    srt: "text/plain",
    vtt: "text/vtt",
  };
  return types[ext || ""] || "application/octet-stream";
}
