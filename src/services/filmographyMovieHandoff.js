import { getMoviePath, getReleaseYear } from "../discovery";

export function buildFilmographyMovieHandoff(movie) {
  if (!Number.isSafeInteger(movie?.id) || movie.id < 1 || typeof movie.title !== "string"
    || !movie.title.trim() || movie.title.length > 300) return null;
  const release_date = typeof movie.release_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(movie.release_date)
    ? movie.release_date : "";
  const year = getReleaseYear(release_date);
  const path = getMoviePath({ id: movie.id, title: movie.title, release_date });
  if (path !== getMoviePath(movie)) return null;
  return { id: movie.id, title: movie.title, year: Number.isInteger(year) && year >= 1000 && year <= 9999 ? year : null, path,
    poster_path: typeof movie.poster_path === "string" && /^\/[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp)$/i.test(movie.poster_path)
      ? movie.poster_path : null };
}

export function readFilmographyMovieHandoff(path, value) {
  if (value?.path !== path || !(value.year === null || (Number.isInteger(value.year) && value.year >= 1000 && value.year <= 9999))) return null;
  const credit = buildFilmographyMovieHandoff({ ...value, release_date: value.year === null ? "" : `${value.year}-01-01` });
  if (!credit || credit.path !== path) return null;
  const year = credit.year;
  return { movieId: credit.id, title: credit.title, facts: Number.isInteger(year) ? [String(year)] : [],
    cast: [], posterPath: credit.poster_path };
}

export function getMovieRetryDelay(error, now = Date.now()) {
  if (error.response?.status !== 429) return 0;
  const headers = error.response.headers;
  const raw = headers?.get?.("retry-after") ?? headers?.["retry-after"];
  const hint = typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) * 1000
    : typeof raw === "string" && /^[A-Za-z]{3}, /.test(raw) ? Date.parse(raw) - now : NaN;
  if (Number.isFinite(hint) && hint >= 0) return Math.min(hint, 86400000);
  const seconds = error.response.data?.retry_after_seconds;
  return Number.isInteger(seconds) && seconds > 0 ? Math.min(86400, seconds) * 1000 : 0;
}
