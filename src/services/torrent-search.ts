import axios from "axios";
import { TorrentResult, TorrentSearchOptions } from "../types/streaming";

// Added when a torrent starts, not embedded in every magnet, to keep source lists small
export const PUBLIC_TRACKERS = [
  "udp://tracker.opentrackr.org:1337/announce",
  "udp://open.stealth.si:80/announce",
  "udp://tracker.torrent.eu.org:451/announce",
  "udp://tracker.bittor.pw:1337/announce",
  "udp://public.popcorn-tracker.org:6969/announce",
  "udp://tracker.dler.org:6969/announce",
  "udp://exodus.desync.com:6969",
  "udp://open.demonii.com:1337/announce",
];

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

async function searchTorrentio(
  imdbId: string,
  type: "movie" | "series",
  season?: number,
  episode?: number
): Promise<TorrentResult[]> {
  try {
    let path = `stream/${type}/${imdbId}`;
    if (type === "series" && season && episode) {
      path += `:${season}:${episode}`;
    }
    path += ".json";

    const url = `https://torrentio.strem.fun/${path}`;
    console.log(`[Torrentio] Fetching: ${url}`);

    const response = await axios.get(url, {
      timeout: 15000,
      headers: { "User-Agent": USER_AGENT },
    });

    const streams = response.data?.streams || [];
    const results: TorrentResult[] = streams
      .map((s: any) => {
        const titleParts = (s.title || "").split("\n");
        const title = titleParts[0] || s.name || "Unknown";
        const quality =
          `${s.name || ""} ${title}`.match(/720p|1080p|2160p|4K|HDRip|WEB-DL|BluRay|BRRip/i)?.[0] ||
          "Unknown";

        const seedMatch = (s.title || "").match(/👤\s*(\d+)/);
        const seeds = seedMatch ? parseInt(seedMatch[1]) : 0;

        const sizeMatch = (s.title || "").match(/💾\s*([\d.]+\s*(?:GB|MB))/i);
        const size = sizeMatch ? sizeMatch[1] : "Unknown";

        const magnet = s.infoHash
          ? `magnet:?xt=urn:btih:${s.infoHash}&dn=${encodeURIComponent(title)}`
          : "";

        return {
          title,
          magnet,
          quality,
          size,
          seeds,
          peers: 0,
          source: s.name?.split(/\s/)[0] || "Torrentio",
        };
      })
      .filter((r: TorrentResult) => r.magnet);

    console.log(`[Torrentio] Found ${results.length} results`);
    return results;
  } catch (error: any) {
    console.log(`[Torrentio] Failed: ${error.message}`);
    return [];
  }
}

async function searchYTS(
  query: string,
  imdbId?: string
): Promise<TorrentResult[]> {
  const mirrors = [
    "https://yts.mx/api/v2/list_movies.json",
    "https://yts.torrentbay.st/api/v2/list_movies.json",
    "https://yts.rs/api/v2/list_movies.json",
  ];

  for (const mirror of mirrors) {
    try {
      const params: Record<string, string> = { limit: "20" };
      params.query_term = imdbId || query;

      const response = await axios.get(mirror, { params, timeout: 8000 });

      const movies = response.data?.data?.movies || [];
      if (movies.length === 0) continue;

      const results: TorrentResult[] = [];
      for (const movie of movies) {
        for (const torrent of movie.torrents || []) {
          const magnet = `magnet:?xt=urn:btih:${torrent.hash}&dn=${encodeURIComponent(movie.title)}`;
          results.push({
            title: `${movie.title} (${movie.year}) [${torrent.quality}]`,
            magnet,
            quality: torrent.quality,
            size: torrent.size,
            seeds: torrent.seeds,
            peers: torrent.peers,
            source: "YTS",
          });
        }
      }
      console.log(`[YTS] Found ${results.length} results from ${mirror}`);
      return results.sort((a, b) => b.seeds - a.seeds);
    } catch (error: any) {
      console.log(`[YTS] Mirror ${mirror} failed: ${error.message}`);
      continue;
    }
  }
  return [];
}

const SEARCH_CACHE_TTL_MS = 10 * 60 * 1000;
const searchCache = new Map<string, { expires: number; results: TorrentResult[] }>();

export async function searchTorrents(
  query: string,
  options: TorrentSearchOptions = {}
): Promise<TorrentResult[]> {
  const key = JSON.stringify({ query, ...options });
  const cached = searchCache.get(key);
  if (cached && cached.expires > Date.now()) return cached.results;

  const results = await runSearch(query, options);
  if (results.length > 0) {
    searchCache.set(key, { expires: Date.now() + SEARCH_CACHE_TTL_MS, results });
  }
  return results;
}

async function runSearch(
  query: string,
  options: TorrentSearchOptions
): Promise<TorrentResult[]> {
  const { imdbId, type, season, episode } = options;

  let searchQuery = query;
  if (type === "tv" && season && episode) {
    searchQuery = `${query} S${String(season).padStart(2, "0")}E${String(episode).padStart(2, "0")}`;
  }

  console.log(
    `[Search] Query: "${searchQuery}" Type: ${type || "any"} IMDB: ${imdbId || "none"}`
  );

  const searches: Promise<TorrentResult[]>[] = [];

  if (imdbId) {
    const stremioType = type === "tv" ? "series" : "movie";
    searches.push(searchTorrentio(imdbId, stremioType, season, episode));
  }

  if (type === "movie" || !type) {
    searches.push(searchYTS(query, imdbId));
  }


  const results = await Promise.all(searches);
  const combined = results.flat();

  const seen = new Set<string>();
  const unique = combined.filter((r) => {
    const hash = r.magnet
      .match(/btih:([a-fA-F0-9]{40})/i)?.[1]
      ?.toLowerCase();
    if (!hash || seen.has(hash)) return false;
    seen.add(hash);
    return true;
  });

  console.log(`[Search] Total unique results: ${unique.length}`);
  return unique.sort((a, b) => b.seeds - a.seeds);
}
