import axios from "axios";
import * as cheerio from "cheerio";
import { TorrentResult, TorrentSearchOptions } from "../types/streaming";

const TRACKERS = [
  "udp://tracker.opentrackr.org:1337/announce",
  "udp://open.stealth.si:80/announce",
  "udp://tracker.torrent.eu.org:451/announce",
  "udp://tracker.bittor.pw:1337/announce",
  "udp://public.popcorn-tracker.org:6969/announce",
  "udp://tracker.dler.org:6969/announce",
  "udp://exodus.desync.com:6969",
  "udp://open.demonii.com:1337/announce",
]
  .map((t) => `&tr=${encodeURIComponent(t)}`)
  .join("");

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
          ? `magnet:?xt=urn:btih:${s.infoHash}&dn=${encodeURIComponent(title)}${TRACKERS}`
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
          const magnet = `magnet:?xt=urn:btih:${torrent.hash}&dn=${encodeURIComponent(movie.title)}${TRACKERS}`;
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

async function searchEZTV(imdbId: string): Promise<TorrentResult[]> {
  const mirrors = [
    "https://eztvx.to/api/get-torrents",
    "https://eztv.re/api/get-torrents",
  ];

  for (const mirror of mirrors) {
    try {
      const id = imdbId.replace("tt", "");
      const response = await axios.get(mirror, {
        params: { imdb_id: id, limit: 50 },
        timeout: 10000,
      });

      const torrents = response.data?.torrents || [];
      if (torrents.length === 0) continue;

      const results = torrents
        .map((t: any) => ({
          title: t.title,
          magnet: t.magnet_url,
          quality: t.title.match(/720p|1080p|2160p|4K/i)?.[0] || "Unknown",
          size: t.size_bytes
            ? `${(t.size_bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
            : "Unknown",
          seeds: t.seeds || 0,
          peers: t.peers || 0,
          source: "EZTV",
        }))
        .sort((a: TorrentResult, b: TorrentResult) => b.seeds - a.seeds);

      console.log(`[EZTV] Found ${results.length} results`);
      return results;
    } catch (error: any) {
      console.log(`[EZTV] Mirror ${mirror} failed: ${error.message}`);
      continue;
    }
  }
  return [];
}

async function search1337x(query: string): Promise<TorrentResult[]> {
  const mirrors = ["https://1337x.to", "https://1337x.st", "https://x1337x.ws"];

  for (const mirror of mirrors) {
    try {
      const searchUrl = `${mirror}/search/${encodeURIComponent(query)}/1/`;
      const response = await axios.get(searchUrl, {
        timeout: 10000,
        headers: { "User-Agent": USER_AGENT },
      });

      const $ = cheerio.load(response.data);
      const results: TorrentResult[] = [];
      const links: string[] = [];

      $("td.name a:nth-child(2)").each((_, el) => {
        links.push(mirror + $(el).attr("href"));
      });

      if (links.length === 0) continue;

      for (const link of links.slice(0, 5)) {
        try {
          const detailRes = await axios.get(link, {
            timeout: 10000,
            headers: { "User-Agent": USER_AGENT },
          });
          const $detail = cheerio.load(detailRes.data);
          const magnet = $detail('a[href^="magnet:"]').first().attr("href");
          const title = $detail("h1").text().trim();
          const seedsText = $detail(".seeds").text().trim();
          const peersText = $detail(".leeches").text().trim();

          if (magnet) {
            results.push({
              title,
              magnet,
              quality:
                title.match(
                  /720p|1080p|2160p|4K|HDRip|BRRip|WEB-DL|BluRay/i
                )?.[0] || "Unknown",
              size: "Unknown",
              seeds: parseInt(seedsText) || 0,
              peers: parseInt(peersText) || 0,
              source: "1337x",
            });
          }
        } catch {
          continue;
        }
      }
      console.log(`[1337x] Found ${results.length} results from ${mirror}`);
      return results.sort((a, b) => b.seeds - a.seeds);
    } catch (error: any) {
      console.log(`[1337x] Mirror ${mirror} failed: ${error.message}`);
      continue;
    }
  }
  return [];
}

async function searchTGX(query: string): Promise<TorrentResult[]> {
  try {
    const searchUrl = `https://torrentgalaxy.to/torrents.php?search=${encodeURIComponent(query)}&sort=seeders&order=desc`;
    const response = await axios.get(searchUrl, {
      timeout: 10000,
      headers: { "User-Agent": USER_AGENT },
    });

    const $ = cheerio.load(response.data);
    const results: TorrentResult[] = [];

    $("div.tgxtablerow").each((_, row) => {
      const $row = $(row);
      const magnet = $row.find('a[href^="magnet:"]').attr("href");
      const title = $row.find("a.txlight").first().text().trim();
      const seeds =
        parseInt($row.find('span[title="Seeders"] font').text()) || 0;
      const peers =
        parseInt($row.find('span[title="Leechers"] font').text()) || 0;
      const size = $row.find("span.badge-secondary").first().text().trim();

      if (magnet && title) {
        results.push({
          title,
          magnet,
          quality:
            title.match(/720p|1080p|2160p|4K|HDRip|BRRip|WEB-DL|BluRay/i)?.[0] ||
            "Unknown",
          size: size || "Unknown",
          seeds,
          peers,
          source: "TGX",
        });
      }
    });

    console.log(`[TGX] Found ${results.length} results`);
    return results.sort((a, b) => b.seeds - a.seeds).slice(0, 10);
  } catch (error: any) {
    console.log(`[TGX] Failed: ${error.message}`);
    return [];
  }
}

export async function searchTorrents(
  query: string,
  options: TorrentSearchOptions = {}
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

  if (type === "tv" && imdbId) {
    searches.push(searchEZTV(imdbId));
  }

  searches.push(search1337x(searchQuery));
  searches.push(searchTGX(searchQuery));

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
