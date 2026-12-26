export const API_BASE_URL = process.env.REACT_APP_API_URL || "https://movie-review-backend-zevb.onrender.com";

export const VIEW_OPTIONS = [
  { id: "latest", label: "Now Playing" },
  { id: "popular", label: "Trending" },
  { id: "upcoming", label: "Coming Soon" },
];

export const VALID_VIEWS = new Set([...VIEW_OPTIONS.map((option) => option.id), "now_playing"]);

export const FEED_PATHS = {
  latest: "/now-playing",
  now_playing: "/now-playing",
  popular: "/trending",
  upcoming: "/coming-soon",
};

export const FEED_VIEW_BY_PATH = {
  "/now-playing": "latest",
  "/trending": "popular",
  "/coming-soon": "upcoming",
};

export const MOOD_FILTERS = [
  {
    id: "all",
    label: "All",
    hint: "No mood filter",
    predicate: () => true,
  },
  {
    id: "easy_watch",
    label: "Easy Watch",
    hint: "Lighter, low-friction picks",
    predicate: (movie) => [35, 10751, 16, 10749, 12].some((genreId) => movie.genre_ids?.includes(genreId)),
  },
  {
    id: "mind_bending",
    label: "Smart / Twisty",
    hint: "Ideas, twists, and strange energy",
    predicate: (movie) => [878, 9648, 53].some((genreId) => movie.genre_ids?.includes(genreId)),
  },
  {
    id: "dark",
    label: "Dark",
    hint: "Tense, eerie, or gritty",
    predicate: (movie) => [27, 53, 80].some((genreId) => movie.genre_ids?.includes(genreId)),
  },
  {
    id: "funny",
    label: "Funny",
    hint: "Comedy-forward watches",
    predicate: (movie) => movie.genre_ids?.includes(35),
  },
  {
    id: "feel_something",
    label: "Emotional",
    hint: "Moving, reflective, or romantic",
    predicate: (movie) => [18, 10749, 10402, 16].some((genreId) => movie.genre_ids?.includes(genreId)),
  },
];

export const PICK_RUNTIME_OPTIONS = [
  { id: "any", label: "Any length" },
  { id: "under_two_hours", label: "Under 2 hours" },
  { id: "over_two_hours", label: "2+ hours" },
];

export const PICK_COMPANY_OPTIONS = [
  { id: "any", label: "Any setup" },
  { id: "solo", label: "Solo" },
  { id: "pair", label: "Date night" },
  { id: "friends", label: "With friends" },
];

export const DISCOVERY_PROMPT_SETS = [
  [
    "Fun date-night movie",
    "Something tense but not depressing",
    "Smart sci-fi",
    "Easy watch comedy",
  ],
  [
    "A visually stunning movie",
    "Something under 2 hours",
    "Great acting",
    "A dark mystery",
  ],
  [
    "Something weird but accessible",
    "A fun adventure",
    "A comfort movie",
    "Emotionally heavy drama",
  ],
];

export const DISCOVERY_PROMPTS = DISCOVERY_PROMPT_SETS.flat();

export const REELBOT_CAPABILITIES = [
  {
    title: "Quick Take",
    description: "Get the fast spoiler-light read on tone, audience fit, and whether this feels right.",
  },
  {
    title: "Pick for Me",
    description: "Share the vibe and ReelBot gives you one best-fit pick plus a few strong backups.",
  },
  {
    title: "Viewer Q&A",
    description: "Ask quick questions like Is it scary?, Is it slow?, or Is this a good date-night watch?",
  },
  {
    title: "Why Watch It",
    description: "Get the case for why this is worth the runtime — or why it might not be.",
  },
  {
    title: "The Split",
    description: "See what viewers praise most — and what turns others off.",
  },
  {
    title: "Similar Picks",
    description: "Get better next-watch ideas with short reasoning, not just lookalikes.",
  },
];

export const normalizeView = (view) => (view === "now_playing" ? "latest" : VALID_VIEWS.has(view) ? view : "latest");

export const getFeedPath = (view = "latest") => FEED_PATHS[normalizeView(view)] || FEED_PATHS.latest;

export const getViewFromPath = (pathname = "/") => FEED_VIEW_BY_PATH[pathname] || null;

export const getViewLabel = (view) => {
  if (view === "now_playing") {
    return "Now Playing";
  }

  return VIEW_OPTIONS.find((option) => option.id === view)?.label || "Now Playing";
};

export const getReleaseYear = (releaseDate) => {
  if (!releaseDate) return "TBA";
  // TMDB release dates are calendar dates, not local instants. In western
  // time zones UTC midnight on Jan. 1 would otherwise become Dec. 31.
  const dateOnly = typeof releaseDate === "string" && releaseDate.match(/^(\d{4})-\d{2}-\d{2}$/);
  return dateOnly ? Number(dateOnly[1]) : new Date(releaseDate).getFullYear();
};

export const slugifyMovieTitle = (title) =>
  String(title || "movie")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "movie";

export const getMovieSlug = (movie = {}) => {
  const titleSlug = slugifyMovieTitle(movie?.title);
  const releaseYear = getReleaseYear(movie?.release_date);
  return releaseYear === "TBA" ? titleSlug : `${titleSlug}-${releaseYear}`;
};

export const getMoviePath = (movieOrId, title) => {
  if (typeof movieOrId === "object" && movieOrId !== null) {
    const movieSlug = getMovieSlug(movieOrId);
    const releaseYear = getReleaseYear(movieOrId?.release_date);

    // Unreleased/TBA titles cannot safely use a title-only canonical route:
    // another movie can share the same title and win the slug resolver.
    // Keep the TMDB id in the route until a release year is available.
    if (releaseYear === "TBA" && movieOrId?.id) {
      return `/movies/${movieOrId.id}/${movieSlug}`;
    }

    return `/movies/${movieSlug}`;
  }

  // Numeric calls are retained for legacy/internal lookups until movie data is
  // available to construct the canonical title-and-year route.
  return `/movies/${movieOrId}/${slugifyMovieTitle(title)}`;
};

export const slugifyPersonName = (name) => slugifyMovieTitle(name || "person");

export const getPersonPath = (person = {}) => {
  const id = Number(person?.id);
  const idPath = Number.isSafeInteger(id) && id > 0 ? `/person/${id}` : "";
  return idPath && person?.canonical_path === idPath
    ? idPath
    : `/people/${person?.canonical_slug || slugifyPersonName(person?.name)}`;
};

export const getRecommendationMovieState = (movie = {}) => ({
  source: "reelbot_pick",
  recommendationVisit: { movieId: Number(movie?.id) || null },
});

export const isActiveRecommendationMovieVisit = (locationState, movieId) => Boolean(
  locationState?.source === "reelbot_pick"
  && Number(locationState?.recommendationVisit?.movieId) === Number(movieId)
);

export const formatMovieDate = (releaseDate, fallback = "Release date unavailable") => {
  if (!releaseDate) return fallback;
  const date = new Date(releaseDate);
  if (Number.isNaN(date.getTime())) return fallback;
  const isCalendarDate = typeof releaseDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(releaseDate);
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    ...(isCalendarDate ? { timeZone: "UTC" } : {}),
  });
};

export const isContextualDetailPath = (pathname = "") => /^\/(?:movies|movie|people|person|collections)\/[^/]+/.test(pathname);
export const hasUsefulAskContext = (context = {}) => {
  if (!context) return false;
  if (["person", "collection"].includes(context.page)) return Boolean(context.visibleMovieIds?.length);
  if (context.page === "movie_detail") return Boolean(context.movieId || context.movie?.id);
  return false;
};
