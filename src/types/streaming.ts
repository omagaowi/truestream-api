export interface SearchResult {
  id: number;
  type: "movie" | "tv";
  title: string;
  year: string;
  overview: string;
  poster: string | null;
  rating: number;
}

export interface Trailer {
  key: string;
  name: string;
  type: string;
}

export interface MovieDetails {
  id: number;
  type: "movie";
  title: string;
  year: string;
  overview: string;
  poster: string | null;
  backdrop: string | null;
  rating: number;
  runtime: number;
  genres: string[];
  imdb_id: string | null;
  trailers: Trailer[];
}

export interface CastMember {
  id: number;
  name: string;
  character: string;
  profile: string | null;
}

export interface CastResult {
  page: number;
  total_pages: number;
  total_results: number;
  results: CastMember[];
}

export interface Season {
  season_number: number;
  name: string;
  episode_count: number;
  air_date: string | null;
  poster: string | null;
}

export interface Episode {
  episode_number: number;
  name: string;
  overview: string;
  air_date: string | null;
  runtime: number | null;
  still: string | null;
  rating: number;
}

export interface TVDetails {
  id: number;
  type: "tv";
  title: string;
  year: string;
  overview: string;
  poster: string | null;
  backdrop: string | null;
  rating: number;
  seasons_count: number;
  episodes_count: number;
  genres: string[];
  status: string;
  seasons: Season[];
  imdb_id: string | null;
}

export interface SeasonDetails {
  tv_id: number;
  season_number: number;
  name: string;
  episodes: Episode[];
}

export interface TorrentResult {
  title: string;
  magnet: string;
  quality: string;
  size: string;
  seeds: number;
  peers: number;
  source: string;
}

export interface TorrentSearchOptions {
  imdbId?: string;
  type?: "movie" | "tv";
  season?: number;
  episode?: number;
}

export interface PopularItem {
  id: number;
  type: "movie" | "tv";
  title: string;
  year: string;
  overview: string;
  poster: string | null;
  backdrop: string | null;
  rating: number;
}

export interface PopularResult {
  page: number;
  total_pages: number;
  total_results: number;
  results: PopularItem[];
}
