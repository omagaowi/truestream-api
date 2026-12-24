import axios from "axios";
import {
  SearchResult,
  MovieDetails,
  TVDetails,
  SeasonDetails,
  PopularResult,
  CastResult,
} from "../types/streaming";

const CAST_PAGE_SIZE = 20;

const TMDB_API_KEY = process.env.TMDB_API_KEY || "";
const TMDB_BASE_URL = "https://api.themoviedb.org/3";
const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p/w500";

class TMDBService {
  private async request<T>(
    endpoint: string,
    params: Record<string, string> = {}
  ): Promise<T> {
    if (!TMDB_API_KEY) {
      throw new Error("TMDB_API_KEY not set");
    }

    const response = await axios.get(`${TMDB_BASE_URL}${endpoint}`, {
      params: { api_key: TMDB_API_KEY, ...params },
    });
    return response.data;
  }

  async search(
    query: string,
    type: "movie" | "tv" | "multi" = "multi",
    page: number = 1
  ): Promise<PopularResult> {
    const data = await this.request<any>(`/search/${type}`, {
      query,
      page: page.toString(),
    });

    const results = data.results
      .filter((item: any) => item.media_type !== "person")
      .map((item: any) => ({
        id: item.id,
        type: item.media_type || type,
        title: item.title || item.name,
        year: (item.release_date || item.first_air_date || "").slice(0, 4),
        overview: (item.overview || "").slice(0, 200),
        poster: item.poster_path
          ? `${TMDB_IMAGE_BASE}${item.poster_path}`
          : null,
        backdrop: item.backdrop_path
          ? `${TMDB_IMAGE_BASE}${item.backdrop_path}`
          : null,
        rating: item.vote_average || 0,
      }));

    return {
      page: data.page,
      total_pages: data.total_pages,
      total_results: data.total_results,
      results,
    };
  }

  async getMovie(id: number): Promise<MovieDetails> {
    const data = await this.request<any>(`/movie/${id}`, {
      append_to_response: "videos",
    });

    const trailers = (data.videos?.results || [])
      .filter(
        (v: any) =>
          v.site === "YouTube" && (v.type === "Trailer" || v.type === "Teaser")
      )
      .sort(
        (a: any, b: any) =>
          Number(b.type === "Trailer") - Number(a.type === "Trailer") ||
          Number(b.official) - Number(a.official) ||
          (b.published_at || "").localeCompare(a.published_at || "")
      )
      .map((v: any) => ({ key: v.key, name: v.name, type: v.type }))
      .slice(0, 5);

    return {
      trailers,
      id: data.id,
      type: "movie",
      title: data.title,
      year: (data.release_date || "").slice(0, 4),
      overview: data.overview,
      poster: data.poster_path ? `${TMDB_IMAGE_BASE}${data.poster_path}` : null,
      backdrop: data.backdrop_path
        ? `${TMDB_IMAGE_BASE}${data.backdrop_path}`
        : null,
      rating: data.vote_average,
      runtime: data.runtime,
      genres: data.genres.map((g: any) => g.name),
      imdb_id: data.imdb_id,
    };
  }

  async getTV(id: number): Promise<TVDetails> {
    const data = await this.request<any>(`/tv/${id}`, {
      append_to_response: "external_ids",
    });

    return {
      id: data.id,
      type: "tv",
      title: data.name,
      year: (data.first_air_date || "").slice(0, 4),
      overview: data.overview,
      poster: data.poster_path ? `${TMDB_IMAGE_BASE}${data.poster_path}` : null,
      backdrop: data.backdrop_path
        ? `${TMDB_IMAGE_BASE}${data.backdrop_path}`
        : null,
      rating: data.vote_average,
      seasons_count: data.number_of_seasons,
      episodes_count: data.number_of_episodes,
      genres: data.genres.map((g: any) => g.name),
      status: data.status,
      seasons: data.seasons
        .filter((s: any) => s.season_number > 0)
        .map((s: any) => ({
          season_number: s.season_number,
          name: s.name,
          episode_count: s.episode_count,
          air_date: s.air_date,
          poster: s.poster_path ? `${TMDB_IMAGE_BASE}${s.poster_path}` : null,
        })),
      imdb_id: data.external_ids?.imdb_id || null,
    };
  }

  async getSeason(tvId: number, seasonNum: number): Promise<SeasonDetails> {
    const data = await this.request<any>(`/tv/${tvId}/season/${seasonNum}`);

    return {
      tv_id: tvId,
      season_number: data.season_number,
      name: data.name,
      episodes: data.episodes.map((ep: any) => ({
        episode_number: ep.episode_number,
        name: ep.name,
        overview: (ep.overview || "").slice(0, 200),
        air_date: ep.air_date,
        runtime: ep.runtime,
        still: ep.still_path ? `${TMDB_IMAGE_BASE}${ep.still_path}` : null,
        rating: ep.vote_average,
      })),
    };
  }

  async getMovieCast(id: number, page: number = 1): Promise<CastResult> {
    const data = await this.request<any>(`/movie/${id}/credits`);
    const cast = data.cast || [];
    const start = (page - 1) * CAST_PAGE_SIZE;

    return {
      page,
      total_pages: Math.max(1, Math.ceil(cast.length / CAST_PAGE_SIZE)),
      total_results: cast.length,
      results: cast.slice(start, start + CAST_PAGE_SIZE).map((c: any) => ({
        id: c.id,
        name: c.name,
        character: c.character || "",
        profile: c.profile_path ? `${TMDB_IMAGE_BASE}${c.profile_path}` : null,
      })),
    };
  }

  async getPopular(
    type: "movie" | "tv",
    page: number = 1
  ): Promise<PopularResult> {
    const data = await this.request<any>(`/${type}/popular`, {
      page: page.toString(),
    });

    return {
      page: data.page,
      total_pages: data.total_pages,
      total_results: data.total_results,
      results: data.results.map((item: any) => ({
        id: item.id,
        type,
        title: item.title || item.name,
        year: (item.release_date || item.first_air_date || "").slice(0, 4),
        overview: (item.overview || "").slice(0, 200),
        poster: item.poster_path
          ? `${TMDB_IMAGE_BASE}${item.poster_path}`
          : null,
        backdrop: item.backdrop_path
          ? `${TMDB_IMAGE_BASE}${item.backdrop_path}`
          : null,
        rating: item.vote_average || 0,
      })),
    };
  }
}

export const tmdbService = new TMDBService();
