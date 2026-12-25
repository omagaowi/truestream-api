import { Request, Response } from "express";
import { tryCatch } from "../../utils/tryCatch";
import { tmdbService } from "../../services/tmdb";
import { searchTorrents } from "../../services/torrent-search";

const MAX_SOURCES = 50;

export const searchController = async (req: Request, res: Response) => {
  const query = req.query.q as string;
  const type = req.query.type as "movie" | "tv" | "multi" | undefined;
  const page = parseInt(req.query.page as string, 10) || 1;

  if (!query) {
    return res.status(400).json({ error: "Query parameter 'q' is required" });
  }

  if (page < 1 || page > 500) {
    return res.status(400).json({ error: "Page must be between 1 and 500" });
  }

  const { data, error } = await tryCatch(
    tmdbService.search(query, type || "multi", page)
  );

  if (error) {
    return res.status(500).json({ error: error.message });
  }

  return res.json(data);
};

export const getMovieController = async (req: Request, res: Response) => {
  const id = parseInt(req.params.id, 10);

  if (isNaN(id)) {
    return res.status(400).json({ error: "Invalid movie ID" });
  }

  const { data, error } = await tryCatch(tmdbService.getMovie(id));

  if (error) {
    return res.status(500).json({ error: error.message });
  }

  return res.json(data);
};

export const getMovieCastController = async (req: Request, res: Response) => {
  const id = parseInt(req.params.id, 10);
  const page = parseInt(req.query.page as string, 10) || 1;

  if (isNaN(id)) {
    return res.status(400).json({ error: "Invalid movie ID" });
  }

  if (page < 1) {
    return res.status(400).json({ error: "Page must be 1 or greater" });
  }

  const { data, error } = await tryCatch(tmdbService.getMovieCast(id, page));

  if (error) {
    return res.status(500).json({ error: error.message });
  }

  return res.json(data);
};

export const getTVController = async (req: Request, res: Response) => {
  const id = parseInt(req.params.id, 10);

  if (isNaN(id)) {
    return res.status(400).json({ error: "Invalid TV ID" });
  }

  const { data, error } = await tryCatch(tmdbService.getTV(id));

  if (error) {
    return res.status(500).json({ error: error.message });
  }

  return res.json(data);
};

export const getSeasonController = async (req: Request, res: Response) => {
  const tvId = parseInt(req.params.id, 10);
  const seasonNum = parseInt(req.params.season, 10);

  if (isNaN(tvId) || isNaN(seasonNum)) {
    return res.status(400).json({ error: "Invalid TV ID or season number" });
  }

  const { data, error } = await tryCatch(tmdbService.getSeason(tvId, seasonNum));

  if (error) {
    return res.status(500).json({ error: error.message });
  }

  return res.json(data);
};

export const getMovieTorrentsController = async (
  req: Request,
  res: Response
) => {
  const id = parseInt(req.params.id, 10);

  if (isNaN(id)) {
    return res.status(400).json({ error: "Invalid movie ID" });
  }

  const { data: movie, error: movieError } = await tryCatch(
    tmdbService.getMovie(id)
  );

  if (movieError) {
    return res.status(500).json({ error: movieError.message });
  }

  if (!movie) {
    return res.status(404).json({ error: "Movie not found" });
  }

  const { data: torrents, error: torrentError } = await tryCatch(
    searchTorrents(movie.title, {
      imdbId: movie.imdb_id || undefined,
      type: "movie",
    })
  );

  if (torrentError) {
    return res.status(500).json({ error: torrentError.message });
  }

  return res.json({
    movie: {
      id: movie.id,
      title: movie.title,
      year: movie.year,
      imdb_id: movie.imdb_id,
    },
    torrents: torrents?.slice(0, MAX_SOURCES),
  });
};

export const getTVTorrentsController = async (req: Request, res: Response) => {
  const id = parseInt(req.params.id, 10);
  const season = parseInt(req.params.season, 10);
  const episode = parseInt(req.params.episode, 10);

  if (isNaN(id) || isNaN(season) || isNaN(episode)) {
    return res
      .status(400)
      .json({ error: "Invalid TV ID, season, or episode number" });
  }

  const { data: tv, error: tvError } = await tryCatch(tmdbService.getTV(id));

  if (tvError) {
    return res.status(500).json({ error: tvError.message });
  }

  if (!tv) {
    return res.status(404).json({ error: "TV show not found" });
  }

  const { data: torrents, error: torrentError } = await tryCatch(
    searchTorrents(tv.title, {
      imdbId: tv.imdb_id || undefined,
      type: "tv",
      season,
      episode,
    })
  );

  if (torrentError) {
    return res.status(500).json({ error: torrentError.message });
  }

  return res.json({
    tv: {
      id: tv.id,
      title: tv.title,
      year: tv.year,
      imdb_id: tv.imdb_id,
    },
    season,
    episode,
    torrents: torrents?.slice(0, MAX_SOURCES),
  });
};

export const getPopularController = async (req: Request, res: Response) => {
  const type = req.params.type as "movie" | "tv";
  const page = parseInt(req.query.page as string, 10) || 1;

  if (type !== "movie" && type !== "tv") {
    return res
      .status(400)
      .json({ error: "Type must be 'movie' or 'tv'" });
  }

  if (page < 1 || page > 500) {
    return res.status(400).json({ error: "Page must be between 1 and 500" });
  }

  const { data, error } = await tryCatch(tmdbService.getPopular(type, page));

  if (error) {
    return res.status(500).json({ error: error.message });
  }

  return res.json(data);
};
