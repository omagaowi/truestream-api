import express from "express";
import {
  searchController,
  getMovieController,
  getTVController,
  getSeasonController,
  getMovieTorrentsController,
  getTVTorrentsController,
  getPopularController,
  getMovieCastController,
} from "../../controllers/streaming/streaming-cts";
import {
  addTorrentController,
  getTorrentStatusController,
  selectFileController,
  streamFileController,
  removeTorrentController,
  getStatsController,
  rangeProgressController,
  audioInfoController,
  knownAudioController,
  durationController,
  convertedStreamController,
} from "../../controllers/streaming/stream-cts";

const streamingRouter = express.Router();

// Search TMDB
streamingRouter.get("/search", searchController as express.RequestHandler);

// Popular movies/TV shows (paginated)
streamingRouter.get(
  "/popular/:type",
  getPopularController as express.RequestHandler
);

// Movie details
streamingRouter.get(
  "/movie/:id",
  getMovieController as express.RequestHandler
);

// Movie cast (paginated)
streamingRouter.get(
  "/movie/:id/cast",
  getMovieCastController as express.RequestHandler
);

// TV details
streamingRouter.get("/tv/:id", getTVController as express.RequestHandler);

// Season episodes
streamingRouter.get(
  "/tv/:id/season/:season",
  getSeasonController as express.RequestHandler
);

// Movie torrents
streamingRouter.get(
  "/torrents/movie/:id",
  getMovieTorrentsController as express.RequestHandler
);

// TV episode torrents
streamingRouter.get(
  "/torrents/tv/:id/season/:season/episode/:episode",
  getTVTorrentsController as express.RequestHandler
);

// === Torrent Streaming Endpoints ===

// Add torrent and get file list
streamingRouter.post(
  "/stream/add",
  addTorrentController as express.RequestHandler
);

// Get torrent status
streamingRouter.get(
  "/stream/:infoHash",
  getTorrentStatusController as express.RequestHandler
);

// Select a file to download
streamingRouter.post(
  "/stream/:infoHash/select/:fileIndex",
  selectFileController as express.RequestHandler
);

// Audio results already probed, keyed by info hash (for labelling sources)
streamingRouter.get("/audio-known", knownAudioController as express.RequestHandler);

// Length of a file in seconds (for converted streams, which don't report it themselves)
streamingRouter.get(
  "/stream/:infoHash/duration/:fileIndex",
  durationController as express.RequestHandler
);

// The file with audio converted to AAC stereo; ?start=<seconds> to seek
streamingRouter.get(
  "/stream/:infoHash/converted/:fileIndex",
  convertedStreamController as express.RequestHandler
);

// Audio codecs in a file, and whether phones can usually play them
streamingRouter.get(
  "/stream/:infoHash/audio/:fileIndex",
  audioInfoController as express.RequestHandler
);

// How much of a byte range of a file has downloaded
streamingRouter.get(
  "/stream/:infoHash/range/:fileIndex",
  rangeProgressController as express.RequestHandler
);

// Stream a file
streamingRouter.get(
  "/stream/:infoHash/file/:fileIndex",
  streamFileController as express.RequestHandler
);

// Remove torrent
streamingRouter.delete(
  "/stream/:infoHash",
  removeTorrentController as express.RequestHandler
);

// Get streaming stats
streamingRouter.get(
  "/stream-stats",
  getStatsController as express.RequestHandler
);

export default streamingRouter;
