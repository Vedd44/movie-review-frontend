import { consumeHomePickReturn, getHomePickReturn, isPlainPickLinkClick, rememberHomePickReturn } from "./homePickReturn";
import { MovieNewsHome } from "./news/MovieNews";
import { createActivityRequestId, recordRequestActivity, deferProductTelemetry } from "./productTelemetry";
import productCopy from "./productCopy";
import WatchCheckIn from "./components/WatchCheckIn";
import ArtworkFallback from "./components/ArtworkFallback";
import HomeHeadline from "./components/HomeHeadline";
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useNavigationType } from "react-router-dom";
import axios from "axios";
import "./App.css";
import MovieCardMeta from "./components/MovieCardMeta";
import {
  API_BASE_URL,
  MOOD_FILTERS,
  VIEW_OPTIONS,
  formatMovieDate,
  getFeedPath,
  getViewLabel,
  getMoviePath,
  getRecommendationMovieState,
} from "./discovery";
import PickResultPanel from "./components/PickResultPanel";
import PickContender, { useHomeContender } from "./components/PickContender";
import PickRequestContext from "./components/PickRequestContext";
import ReelbotPromptComposer from "./components/ReelbotPromptComposer";
import TrailerModal from "./components/TrailerModal";
import { hasBehavioralSignals, scoreMovieForBehavioralMemory } from "./behavioralMemory";
import { useAuth } from "./context/AuthContext";
import useTasteProfile from "./hooks/useTasteProfile";
import { buildRecommendationRationale, getBackupRoleLabel } from "./recommendationInsights";
import { buildSwapQueueFromPayload, dedupeIds, getPickSessionMovieIds, normalizePickPayload } from "./reelbotSession";
import { buildBreadcrumbJsonLd, buildItemListJsonLd, usePageMetadata } from "./seo";
import { buildAbsoluteUrl, DEFAULT_SOCIAL_IMAGE, SITE_DESCRIPTION, SITE_NAME } from "./siteConfig";
import { homeFeedService } from "./services/homeFeedService";
import { tasteProfileService } from "./services/tasteProfileService";
import { useAskReelbotPageContext } from "./context/AskReelbotContext";
import { getPromptCategory, trackProductEvent } from "./analytics";
import { COLLECTIONS } from "./collections";
import CollectionPreviewCard from "./components/CollectionPreviewCard";
import useFeaturedCollections from "./hooks/useFeaturedCollections";

const PICK_LOADING_MESSAGES = ["Finding your pick…"];

const MAGIC_PROMPT_CARDS = [
  {
    title: "The Nice Guys",
    posterPath: "/clq4So9spa9cXk3MZy2iMdqkxP2.jpg",
    prompt: "“Something fun and stupid, but actually good.”",
    note: "Say it the way you'd say it to a friend.",
  },
  {
    title: "Knives Out",
    posterPath: "/pThyQovXQrw2m0s9x82twj48Jq4.jpg",
    prompt: "“A thriller, but I don't want to be stressed for two hours.”",
    note: "Tone and commitment matter as much as genre.",
  },
  {
    title: "Everything Everywhere All at Once",
    posterPath: "/w3LxiVYdWWRvEVdn5RYq6jIqkb1.jpg",
    prompt: "“My partner hates horror. I want something weird.”",
    note: "Dealbreakers count too.",
  },
];

const HOMEPAGE_PROMPT_POOL = [
  "Date night",
  "Smart but easy",
  "Family safe",
  "Under 100 minutes",
  "Funny but not dumb",
  "A great thriller",
  "Comfort movie",
  "Something weird",
  "Big and cinematic",
  "Easy Sunday watch",
  "90s action",
  "A clever mystery",
  "Not too stressful",
  "Good with friends",
  "Something romantic",
  "Dark but not bleak",
  "Fast-paced",
  "A hidden gem",
  "Great sci-fi",
  "Actually scary",
  "Low commitment",
  "Critically loved",
  "Pure escapism",
  "Something beautiful",
];

const HOMEPAGE_PROMPT_COUNT = 10;
const MIN_CURATED_FEED_SIZE = 8;
const HOMEPAGE_DESKTOP_COLUMNS = 5;
const HOMEPAGE_DESKTOP_DISPLAY_COUNT = 10;
const HOMEPAGE_TABLET_DISPLAY_COUNT = 9;
const HOMEPAGE_MOBILE_DISPLAY_COUNT = 6;
const HOMEPAGE_BASE_DISPLAY_COUNT = HOMEPAGE_DESKTOP_DISPLAY_COUNT;
const HOMEPAGE_EXPANDED_DISPLAY_COUNT = 18;
const HOMEPAGE_MAX_RELEASE_WINDOW_DAYS = 210;
const SOFT_SWAP_MESSAGE = "I couldn’t find another close fit for this request. Your last pick is still here. Adjust this pick below, or start fresh.";
const RESTORE_STATUS_TIMEOUT_MS = 1000;
const SWAP_LOADING_MESSAGE = "Finding your pick…";
const PICK_REQUEST_FALLBACK_MESSAGE = "Try loosening one detail.";
const PICK_REQUEST_ERROR_MESSAGE = "ReelBot hit a snag. Try that again.";
const SWAP_REQUEST_ERROR_MESSAGE = "ReelBot hit a snag. Your last pick is still here.";
const PICK_REFINE_ACTIONS = [
  { id: "lighter", label: "Lighter", loadingMessage: "Looking for something a little lighter…" },
  { id: "darker", label: "Darker", loadingMessage: "Taking this in a darker direction…" },
  { id: "shorter", label: "Shorter", loadingMessage: "Tightening the runtime a bit…" },
  { id: "more_like_this", label: "More like this", loadingMessage: "Staying close to this pick…" },
  { id: "different_angle", label: "Alternate take", loadingMessage: "Finding an alternate take…" },
];

const getContextualRefineActions = (movie = {}, prompt = "", resolvedIntent = {}) => {
  const genres = new Set(movie.genre_names || []);
  const actions = [];
  const add = (id) => {
    const action = PICK_REFINE_ACTIONS.find((item) => item.id === id)
      || (id === "funnier" ? { id, label: "Funnier", loadingMessage: "Finding a funnier version…" } : null)
      || (id === "less_intense" ? { id, label: "Less intense", loadingMessage: "Dialing the intensity down…" } : null);
    if (action && !actions.some((item) => item.id === id)) actions.push(action);
  };

  if (Number(movie.runtime || 0) > 120) add("shorter");
  if (["Horror", "Thriller", "Crime"].some((genre) => genres.has(genre))) add("lighter");
  if (/\b(kids?|family|child|children)\b/i.test(prompt)) {
    add("less_intense");
    add("funnier");
  }
  if (resolvedIntent?.entity_anchor?.kind === "movie_title" || resolvedIntent?.prompt_type === "title_similarity") add("more_like_this");
  add("different_angle");
  if (actions.length < 3) add(genres.has("Comedy") ? "darker" : "lighter");
  if (actions.length < 3) add("more_like_this");
  return actions.slice(0, 4);
};

const getAvailabilityStatus = (movie) => movie?.availability_status || null;
const shouldShowAvailabilityChip = (status) => Boolean(status?.theater_only && status?.label);

const PICK_STATUS = {
  IDLE: "idle",
  RESTORING: "restoring",
  LOADING: "loading",
  LOADING_SWAP: "loading_swap",
  READY: "ready",
  EXHAUSTED: "exhausted",
  ERROR: "error",
};

const MAX_FRESH_PICK_ATTEMPTS = 5;

const HOMEPAGE_USER_STATE = {
  NEW: "new",
  SESSION: "session",
  AUTHENTICATED: "authenticated",
};

const ONBOARDING_COMPLETED_STORAGE_KEY = "reelbotOnboardingCompleted";
const ONBOARDING_DISMISSED_SESSION_KEY = "reelbotOnboardingDismissed";
const FIRST_PICK_SUMMARY_SEEN_STORAGE_KEY = "reelbotHasSeenFirstPickSummary";

const FEED_METADATA = {
  latest: {
    title: "Movies in Theaters Now | ReelBot",
    description: "See what’s in theaters now, then let ReelBot help narrow the best pick.",
    path: "/now-playing",
    heading: "Now Playing & Trending",
  },
  popular: {
    title: "Trending Movies | ReelBot",
    description: "Browse trending movie picks, then use ReelBot to narrow what to watch next.",
    path: "/trending",
    heading: "Trending This Week",
  },
  upcoming: {
    title: "Coming Soon Movies | ReelBot",
    description: "See upcoming releases and use ReelBot to track what’s worth watching next.",
    path: "/coming-soon",
    heading: "Coming Soon",
  },
};

const ONBOARDING_TASTE_FEED_VIEWS = ["latest", "popular"];
const ONBOARDING_POSTER_TARGET = 8;
const ONBOARDING_VIBES = [
  {
    id: "easy_fun",
    label: "Something easy / fun",
    shortLabel: "Easy / fun",
    promptLead: "Pick an easy, fun movie that feels immediately watchable and not too heavy.",
    deckGenres: [35, 12, 16, 10751, 10749, 14],
  },
  {
    id: "intense",
    label: "Something intense",
    shortLabel: "Intense",
    promptLead: "Pick something intense with real tension, urgency, or emotional pressure.",
    deckGenres: [53, 80, 28, 27, 9648, 18],
  },
  {
    id: "thought_provoking",
    label: "Something thought-provoking",
    shortLabel: "Thought-provoking",
    promptLead: "Pick something thought-provoking that feels smart, distinctive, and worth talking about after.",
    deckGenres: [878, 9648, 18, 99, 36, 14],
  },
  {
    id: "emotional",
    label: "Emotional",
    shortLabel: "Emotional",
    promptLead: "Pick something emotional that feels grounded, character-first, and worth sitting with.",
    deckGenres: [18, 10749, 10402, 36],
  },
  {
    id: "surprise_me",
    label: "Surprise me",
    shortLabel: "Surprise me",
    promptLead: "Pick one strong surprise recommendation that still feels broadly crowd-pleasing and worth the time.",
    deckGenres: [12, 878, 53, 35, 18, 16],
  },
];

const ONBOARDING_BUCKETS = [
  { id: "easy_fun", genreIds: [35, 16, 10751, 10749, 12], fallbackTag: "Easy watch" },
  { id: "intense", genreIds: [53, 80, 28, 27], fallbackTag: "Intense" },
  { id: "thought_provoking", genreIds: [878, 9648, 18, 99, 36], fallbackTag: "Thought-provoking" },
  { id: "adventurous", genreIds: [12, 14, 878, 28], fallbackTag: "Big world" },
  { id: "emotional", genreIds: [18, 10749, 10402], fallbackTag: "Emotional" },
  { id: "offbeat", genreIds: [14, 16, 9648], fallbackTag: "Distinctive" },
];

const readLocalFlag = (key) => {
  if (typeof window === "undefined") {
    return false;
  }

  return window.localStorage.getItem(key) === "true";
};

const readSessionFlag = (key) => {
  if (typeof window === "undefined") {
    return false;
  }

  return window.sessionStorage.getItem(key) === "true";
};

const writeLocalFlag = (key, value) => {
  if (typeof window === "undefined") {
    return;
  }

  if (value) {
    window.localStorage.setItem(key, "true");
    return;
  }

  window.localStorage.removeItem(key);
};

const writeSessionFlag = (key, value) => {
  if (typeof window === "undefined") {
    return;
  }

  if (value) {
    window.sessionStorage.setItem(key, "true");
    return;
  }

  window.sessionStorage.removeItem(key);
};

const pickPromptSuggestions = (pool, count) => {
  const workingPool = [...pool];

  // Shuffle outside render so each page load gets a fresh, stable suggestion rail.
  for (let index = workingPool.length - 1; index > 0; index -= 1) {
    const randomValue = typeof window !== "undefined" && window.crypto?.getRandomValues
      ? window.crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296
      : 0.5;
    const swapIndex = Math.floor(randomValue * (index + 1));
    [workingPool[index], workingPool[swapIndex]] = [workingPool[swapIndex], workingPool[index]];
  }

  return workingPool.slice(0, count);
};

const getDaysSinceRelease = (releaseDate) => {
  if (!releaseDate) {
    return Number.POSITIVE_INFINITY;
  }

  const parsedDate = new Date(releaseDate);
  if (Number.isNaN(parsedDate.getTime())) {
    return Number.POSITIVE_INFINITY;
  }

  return Math.floor((Date.now() - parsedDate.getTime()) / (1000 * 60 * 60 * 24));
};

const isRecentRelease = (releaseDate, days = 45) => {
  const daysSinceRelease = getDaysSinceRelease(releaseDate);
  return Number.isFinite(daysSinceRelease) && daysSinceRelease >= 0 && daysSinceRelease <= days;
};

const isHighConfidenceCuratedMovie = (movie, view) => {
  const voteCount = Number(movie?.vote_count || 0);
  const voteAverage = Number(movie?.vote_average || 0);
  const popularity = Number(movie?.popularity || 0);
  const daysSinceRelease = getDaysSinceRelease(movie?.release_date);
  const sourceType = movie?.source_type || movie?.homepage_feed_source || view;

  if (!movie?.poster_path) {
    return false;
  }

  if (view === "latest") {
    return (
      (sourceType === "now_playing" || sourceType === "latest") &&
      daysSinceRelease <= 90 &&
      voteAverage >= 6.4 &&
      (voteCount >= 120 || popularity >= 55)
    );
  }

  if (view === "popular") {
    return voteAverage >= 6.3 && (voteCount >= 240 || popularity >= 85);
  }

  return voteAverage >= 6.2 && (voteCount >= 80 || popularity >= 45);
};

export const trimMoviesToDisplayCount = (items = [], view = "latest", baseDisplayCount = HOMEPAGE_BASE_DISPLAY_COUNT) => {
  const expandedCandidates = items.slice(0, HOMEPAGE_EXPANDED_DISPLAY_COUNT);
  const highConfidenceExpandedCount = expandedCandidates.filter((movie) => isHighConfidenceCuratedMovie(movie, view)).length;

  if (expandedCandidates.length >= HOMEPAGE_EXPANDED_DISPLAY_COUNT && highConfidenceExpandedCount >= 18) {
    return expandedCandidates;
  }

  if (items.length >= baseDisplayCount) {
    return items.slice(0, baseDisplayCount);
  }

  // A partial final row is preferable to turning a small but valid API response
  // into an empty feed.
  const fallbackCount = Math.max(
    Math.min(items.length, Math.min(HOMEPAGE_DESKTOP_COLUMNS, baseDisplayCount)),
    Math.floor(items.length / Math.min(HOMEPAGE_DESKTOP_COLUMNS, baseDisplayCount)) * Math.min(HOMEPAGE_DESKTOP_COLUMNS, baseDisplayCount)
  );
  return items.slice(0, fallbackCount);
};

const passesFeedQualityCheck = (movie, view) => {
  if (!movie?.poster_path) {
    return false;
  }

  const voteCount = Number(movie.vote_count || 0);
  const voteAverage = Number(movie.vote_average || 0);
  const popularity = Number(movie.popularity || 0);
  const daysSinceRelease = getDaysSinceRelease(movie.release_date);
  const sourceType = movie.source_type || movie.homepage_feed_source || view;

  if (view === "upcoming") {
    return popularity >= 8 || getDaysSinceRelease(movie.release_date) <= 45;
  }

  if (voteCount >= 25 && voteAverage > 0 && voteAverage < 5.9) {
    return false;
  }

  if (voteCount < 18 && popularity < 24) {
    return false;
  }

  if (view === "latest" && voteCount < 35 && popularity < 28) {
    return false;
  }

  if (view === "latest") {
    if (voteAverage > 0 && voteAverage < 6.1 && voteCount >= 20) {
      return false;
    }

    if (voteCount < 55 && popularity < 38) {
      return false;
    }

    if (daysSinceRelease > 75 && popularity < 52 && voteCount < 140) {
      return false;
    }
  }

  if (view === "popular" && voteCount < 45 && popularity < 42) {
    return false;
  }

  if (sourceType === "popular" && daysSinceRelease > HOMEPAGE_MAX_RELEASE_WINDOW_DAYS && popularity < 82 && voteCount < 260) {
    return false;
  }

  if (daysSinceRelease > 120 && voteAverage > 0 && voteAverage < 6.4 && popularity < 44) {
    return false;
  }

  return true;
};

const getFeedCurationScore = (movie, view) => {
  const voteCount = Number(movie.vote_count || 0);
  const voteAverage = Number(movie.vote_average || 0);
  const popularity = Number(movie.popularity || 0);
  const daysSinceRelease = getDaysSinceRelease(movie.release_date);
  const sourceType = movie.source_type || movie.homepage_feed_source || view;
  const ratingScore = voteAverage > 0 ? voteAverage * 11 : 0;
  const popularityScore = Math.min(popularity, 160) * 0.82;
  const engagementScore = Math.min(voteCount, 2400) / 24;
  const posterBoost = movie.poster_path ? 12 : 0;
  const nowPlayingBoost = sourceType === "now_playing" ? 30 : 0;
  const trendingBoost = sourceType === "popular" ? 24 : 0;
  const recognizabilityBoost =
    voteCount >= 1200 ? 16 : voteCount >= 450 ? 11 : voteCount >= 180 ? 6 : popularity >= 75 ? 5 : 0;
  const releaseWindowBoost =
    !Number.isFinite(daysSinceRelease)
      ? 0
      : daysSinceRelease <= 30
        ? 34
        : daysSinceRelease <= 60
          ? 24
          : daysSinceRelease <= 120
            ? 16
            : daysSinceRelease <= HOMEPAGE_MAX_RELEASE_WINDOW_DAYS
              ? 6
              : -8;
  const latestCredibilityBoost =
    view === "latest"
      ? voteCount >= 300
        ? 14
        : voteCount >= 120
          ? 9
          : popularity >= 60
            ? 5
            : -10
      : 0;
  const trendingMomentumBoost =
    view === "popular"
      ? popularity >= 110
        ? 14
        : popularity >= 85
          ? 10
          : voteCount >= 350
            ? 6
            : 0
      : 0;
  const lowSignalPenalty =
    voteCount < 60 && popularity < 42
      ? 18
      : voteCount < 100 && popularity < 52
        ? 8
        : 0;

  return (
    posterBoost +
    ratingScore +
    popularityScore +
    engagementScore +
    nowPlayingBoost +
    trendingBoost +
    recognizabilityBoost +
    releaseWindowBoost +
    latestCredibilityBoost +
    trendingMomentumBoost -
    lowSignalPenalty
  );
};

const getHomepageCardLabel = (movie, view) => {
  const voteCount = Number(movie.vote_count || 0);
  const voteAverage = Number(movie.vote_average || 0);
  const popularity = Number(movie.popularity || 0);
  const sourceType = movie.source_type || movie.homepage_feed_source || view;

  if (sourceType === "now_playing" && isRecentRelease(movie.release_date, 35)) {
    return "New Release";
  }

  if (sourceType === "popular" || popularity >= 90) {
    return "Trending";
  }

  if (voteCount >= 500 || (voteCount >= 180 && popularity >= 55)) {
    return "Popular Now";
  }

  if (voteAverage >= 7.1 && voteCount >= 80) {
    return "Worth a Look";
  }

  return "Worth a Look";
};

const hasGenreMatch = (movie, genreIds = []) => genreIds.some((genreId) => movie?.genre_ids?.includes(genreId));

const getOnboardingBucketOrder = (vibeId = "") => {
  const preferredOrder = {
    easy_fun: ["easy_fun", "adventurous", "offbeat", "emotional", "thought_provoking", "intense"],
    intense: ["intense", "thought_provoking", "adventurous", "emotional", "offbeat", "easy_fun"],
    thought_provoking: ["thought_provoking", "intense", "offbeat", "emotional", "adventurous", "easy_fun"],
    emotional: ["emotional", "thought_provoking", "easy_fun", "offbeat", "intense", "adventurous"],
    surprise_me: ["adventurous", "thought_provoking", "easy_fun", "intense", "offbeat", "emotional"],
  };
  const order = preferredOrder[vibeId] || preferredOrder.surprise_me;
  return order.map((bucketId) => ONBOARDING_BUCKETS.find((bucket) => bucket.id === bucketId)).filter(Boolean);
};

const buildOnboardingPosterDeck = (movies = [], vibeId = "surprise_me", view = "latest") => {
  const dedupedMovies = dedupeIds((Array.isArray(movies) ? movies : []).map((movie) => movie?.id))
    .map((movieId) => (Array.isArray(movies) ? movies : []).find((movie) => Number(movie?.id) === Number(movieId)))
    .filter((movie) => movie?.id && movie?.poster_path);

  if (!dedupedMovies.length) {
    return [];
  }

  const sortedPool = [...dedupedMovies].sort((leftMovie, rightMovie) => getFeedCurationScore(rightMovie, view) - getFeedCurationScore(leftMovie, view));
  const selectedMovies = [];
  const selectedIds = new Set();
  const selectedGenreIds = new Set();

  const commitMovie = (movie) => {
    if (!movie?.id || selectedIds.has(movie.id)) {
      return false;
    }

    selectedMovies.push(movie);
    selectedIds.add(movie.id);
    (Array.isArray(movie.genre_ids) ? movie.genre_ids : []).forEach((genreId) => selectedGenreIds.add(genreId));
    return true;
  };

  getOnboardingBucketOrder(vibeId).forEach((bucket) => {
    if (selectedMovies.length >= ONBOARDING_POSTER_TARGET) {
      return;
    }

    const match = sortedPool.find((movie) => !selectedIds.has(movie.id) && hasGenreMatch(movie, bucket.genreIds));
    if (match) {
      commitMovie(match);
    }
  });

  sortedPool.forEach((movie) => {
    if (selectedMovies.length >= ONBOARDING_POSTER_TARGET || selectedIds.has(movie.id)) {
      return;
    }

    const introducesNewGenre = (Array.isArray(movie.genre_ids) ? movie.genre_ids : []).some((genreId) => !selectedGenreIds.has(genreId));
    if (introducesNewGenre || selectedMovies.length < 3) {
      commitMovie(movie);
    }
  });

  sortedPool.forEach((movie) => {
    if (selectedMovies.length < ONBOARDING_POSTER_TARGET) {
      commitMovie(movie);
    }
  });

  return selectedMovies.slice(0, ONBOARDING_POSTER_TARGET);
};

const countNames = (movies = []) => {
  const counts = new Map();

  (Array.isArray(movies) ? movies : []).forEach((movie) => {
    const names = Array.isArray(movie?.genre_names) && movie.genre_names.length
      ? movie.genre_names
      : Array.isArray(movie?.genre_ids)
        ? movie.genre_ids.map((genreId) => ONBOARDING_BUCKETS.find((bucket) => bucket.genreIds.includes(genreId))?.fallbackTag).filter(Boolean)
        : [];

    names.forEach((name) => {
      counts.set(name, (counts.get(name) || 0) + 1);
    });
  });

  return Array.from(counts.entries()).sort((left, right) => right[1] - left[1]);
};

const formatGenreCue = (value = "") => {
  const normalized = String(value || "").trim();
  if (!normalized) {
    return "";
  }

  return normalized.toLowerCase();
};

const buildOnboardingReasoningCopy = ({ vibe, likedMovies = [], dislikedMovies = [], activePick }) => {
  const likedGenre = formatGenreCue(countNames(likedMovies)[0]?.[0] || "");
  const dislikedGenre = formatGenreCue(countNames(dislikedMovies)[0]?.[0] || "");

  if (vibe?.id === "easy_fun") {
    return dislikedGenre
      ? `Keeps the mood easy and clear, without drifting into the ${dislikedGenre} lane you passed on.`
      : "Keeps the mood easy and clear, with enough personality to feel like a real pick.";
  }

  if (vibe?.id === "intense") {
    return likedGenre
      ? `Leans into the darker, higher-pressure movies you kept picking, with real pull from the start.`
      : "Leans into tension and momentum, not just noise.";
  }

  if (vibe?.id === "thought_provoking") {
    return likedGenre
      ? `Stays close to the smarter, more idea-driven picks you reacted to.`
      : "Feels smart and specific without getting lost in itself.";
  }

  if (vibe?.id === "surprise_me") {
    return likedGenre
      ? `A clean surprise pick that still lines up with the ${likedGenre} side of your taste.`
      : "A strong wildcard that still feels intentional.";
  }

  if (vibe?.id === "emotional") {
    return likedGenre
      ? `Leans into the more character-driven picks you kept choosing, without going flat or cold.`
      : "Leans emotional, but still has shape and momentum.";
  }

  if (likedGenre && dislikedGenre) {
    return `Pulls toward ${likedGenre} without circling back to the ${dislikedGenre} picks you ruled out.`;
  }

  if (likedGenre) {
    return `Pulls toward the ${likedGenre} side of your taste.`;
  }

  return "Keeps the same feel, just with a different angle.";
};

const normalizeFeedMovies = (items = [], view = "latest") =>
  (Array.isArray(items) ? items : []).map((movie) => ({
    ...movie,
    homepage_feed_source: movie?.source_type || movie?.homepage_feed_source || view,
  }));

const getInitialFeedState = (view = "latest", page = 1) => {
  const cachedSnapshot = homeFeedService.getCachedFeedSnapshot(view, page);
  const cachedMovies = normalizeFeedMovies(cachedSnapshot?.payload?.results || [], view);

  return {
    movies: cachedMovies,
    totalPages: Number(cachedSnapshot?.payload?.total_pages || 1),
    loading: !cachedMovies.length,
    refreshing: Boolean(cachedMovies.length),
    error: null,
  };
};

function Home({ routeView = "popular", isFeedRoute = false }) {
  const featured = useFeaturedCollections(COLLECTIONS);
  const location = useLocation();
  const navigate = useNavigate();
  const { user, openAuthPrompt } = useAuth();
  const navigationType = useNavigationType();
  const pickIdentity = user?.id || "guest";
  const initialPickSessionRef = useRef(null);
  const initialFeedStateRef = useRef(null);

  if (initialPickSessionRef.current === null) {
    initialPickSessionRef.current = tasteProfileService.loadHomePickSession() || {};
  }

  if (initialFeedStateRef.current === null) {
    initialFeedStateRef.current = getInitialFeedState(routeView, 1);
  }

  const initialPickSession = initialPickSessionRef.current;
  const initialFeedState = initialFeedStateRef.current;
  const hasInitialLocalSession = Boolean(
    initialPickSession?.currentPick?.primary
      || String(initialPickSession?.originalPrompt || "").trim()
      || (Array.isArray(initialPickSession?.swapHistory) && initialPickSession.swapHistory.length)
  );
  const hasCompletedOnboardingRef = useRef(readLocalFlag(ONBOARDING_COMPLETED_STORAGE_KEY));
  const hasDismissedOnboardingRef = useRef(readSessionFlag(ONBOARDING_DISMISSED_SESSION_KEY));

  const [movies, setMovies] = useState(() => initialFeedState.movies);
  const [loading, setLoading] = useState(() => initialFeedState.loading);
  const [, setIsFeedRefreshing] = useState(() => initialFeedState.refreshing);
  const [error, setError] = useState(() => initialFeedState.error);
  const [movieType, setMovieType] = useState(routeView);
  const routePage = Math.min(500, Math.max(1, Number.parseInt(new URLSearchParams(location.search).get("page"), 10) || 1));
  const [currentPage, setCurrentPage] = useState(isFeedRoute ? routePage : 1);
  const [totalPages, setTotalPages] = useState(() => initialFeedState.totalPages);
  const [selectedMood, setSelectedMood] = useState("all");
  const [pickPrompt, setPickPrompt] = useState(() => String(initialPickSession.originalPrompt || ""));
  const [includeTheatrical, setIncludeTheatrical] = useState(() => Boolean(
    initialPickSession.includeTheatrical ?? initialPickSession.currentPick?.resolved_preferences?.include_theatrical
  ));
  const [isRequestEditing, setIsRequestEditing] = useState(false);
  const [draftIncludeTheatrical, setDraftIncludeTheatrical] = useState(includeTheatrical);
  const [headlineInteractionVersion, setHeadlineInteractionVersion] = useState(0);
  const [originalPickPrompt, setOriginalPickPrompt] = useState(() => String(initialPickSession.originalPrompt || ""));
  const [activePromptSuggestion, setActivePromptSuggestion] = useState("");
  const [isHeroInputFocused, setIsHeroInputFocused] = useState(false);
  const [pickError, setPickError] = useState(null);
  const [pickValidation, setPickValidation] = useState("");
  const [pickResult, setPickResult] = useState(() => initialPickSession.currentPick || null);
  const [heldContender, setHeldContender] = useHomeContender();
  const [, setHasCompletedOnboarding] = useState(() => hasCompletedOnboardingRef.current);
  const [, setOnboardingDismissed] = useState(() => hasDismissedOnboardingRef.current);
  const [hasSeenFirstPickSummary, setHasSeenFirstPickSummary] = useState(() => readLocalFlag(FIRST_PICK_SUMMARY_SEEN_STORAGE_KEY));
  const [isFirstPickIntroActive, setIsFirstPickIntroActive] = useState(false);
  const [onboardingFeedMovies, setOnboardingFeedMovies] = useState([]);
  const [, setOnboardingStep] = useState(() => (initialPickSession.currentPick?.primary ? "complete" : "intent"));
  const [onboardingVibeId, setOnboardingVibeId] = useState(() => String(initialPickSession.onboardingVibeId || ""));
  const [onboardingLikedIds, setOnboardingLikedIds] = useState(() => (Array.isArray(initialPickSession.onboardingLikedIds) ? initialPickSession.onboardingLikedIds : []));
  const [onboardingDislikedIds, setOnboardingDislikedIds] = useState(() => (Array.isArray(initialPickSession.onboardingDislikedIds) ? initialPickSession.onboardingDislikedIds : []));
  const [onboardingSkippedIds, setOnboardingSkippedIds] = useState(() => (Array.isArray(initialPickSession.onboardingSkippedIds) ? initialPickSession.onboardingSkippedIds : []));
  const [onboardingResultActive, setOnboardingResultActive] = useState(() => Boolean(initialPickSession.currentPick?.primary));
  const [, setIsVibeEditorOpen] = useState(false);
  const [, setIsPickComposerOpen] = useState(false);
  const [isPickTrailerOpen, setIsPickTrailerOpen] = useState(false);
  const [swapHistory, setSwapHistory] = useState(() => (Array.isArray(initialPickSession.swapHistory) ? initialPickSession.swapHistory : []));
  const [swapQueue, setSwapQueue] = useState(() => (Array.isArray(initialPickSession.swapQueue) ? initialPickSession.swapQueue : []));
  const [lastPickMode, setLastPickMode] = useState(() => (initialPickSession.lastPickMode === "surprise" ? "surprise" : "prompt"));
  const [swapCount, setSwapCount] = useState(() => Number(initialPickSession.swapCount || 0));
  const [candidatePoolIds, setCandidatePoolIds] = useState(() => (Array.isArray(initialPickSession.candidatePool) ? initialPickSession.candidatePool : []));
  const [refinementState, setRefinementState] = useState(() => initialPickSession.refinementState || null);
  const [hasExpandedSwapPool, setHasExpandedSwapPool] = useState(() => Boolean(initialPickSession.hasExpandedSwapPool));
  const [pickStatus, setPickStatus] = useState(() => (initialPickSession.currentPick?.primary ? PICK_STATUS.RESTORING : PICK_STATUS.IDLE));
  const [pickLoadingMessageOverride, setPickLoadingMessageOverride] = useState("");
  const [visiblePromptSuggestions] = useState(() => pickPromptSuggestions(HOMEPAGE_PROMPT_POOL, HOMEPAGE_PROMPT_COUNT));
  const pickResultSectionRef = useRef(null);
  const closePickComparison = () => {
    setHeldContender(null);
    // The comparison controls disappear after a decision. Move keyboard focus
    // to the chosen movie instead of leaving it on a detached control.
    window.requestAnimationFrame(() => pickResultSectionRef.current?.querySelector(".pick-primary-title a")?.focus());
  };
  const primaryPickId = pickResult?.primary?.id;
  const restoredPickEntryRef = useRef(null);
  const returningToPick = !isFeedRoute && navigationType === "POP"
    ? getHomePickReturn(location.key, pickIdentity, primaryPickId) : null;
  const capturePickReturn = (event) => {
    if (!primaryPickId || !isPlainPickLinkClick(event)) return;
    const link = event.target.closest?.('a[href^="/movies/"]');
    if (!link) return;
    const href = link?.getAttribute("href");
    const matchingLinks = [...event.currentTarget.querySelectorAll("a[href]")]
      .filter((candidate) => candidate.getAttribute("href") === href);
    const linkIndex = matchingLinks.indexOf(link);
    if (linkIndex < 0 || (link.target && link.target !== "_self")) return;
    rememberHomePickReturn({
      entryKey: location.key, identity: pickIdentity, primaryId: primaryPickId, href, linkIndex,
      viewportTop: link.getBoundingClientRect().top,
    });
  };
  useLayoutEffect(() => {
    if (!returningToPick) return undefined;
    // Wait until the result has remounted, then restore the triggering link
    // relative to the viewport, rather than the old document's pixel offset.
    const frame = window.requestAnimationFrame(() => {
      const section = pickResultSectionRef.current;
      if (!section) return;
      const links = [...section.querySelectorAll("a[href]")]
        .filter((link) => link.getAttribute("href") === returningToPick.href);
      const target = links[returningToPick.linkIndex] || links[0];
      if (target) {
        target.focus({ preventScroll: true });
        window.scrollTo({ top: Math.max(0, window.scrollY + target.getBoundingClientRect().top - returningToPick.viewportTop), behavior: "instant" });
      } else {
        section.scrollIntoView({ block: "start", behavior: "instant" });
      }
      restoredPickEntryRef.current = location.key;
      consumeHomePickReturn(location.key);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [location.key, returningToPick]);
  const restoreStatusTimeoutRef = useRef(null);
  const pickRequestVersionRef = useRef(0);
  const pickControllerRef = useRef(null);
  const [failedPickRequest, setFailedPickRequest] = useState(null);
  useEffect(() => () => { pickControllerRef.current?.abort(); pickRequestVersionRef.current += 1; }, []);
  const restoreVersionRef = useRef(0);
  const [isCompactHeroPreview, setIsCompactHeroPreview] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.matchMedia("(max-width: 560px)").matches;
  });
  const [homepageBaseDisplayCount, setHomepageBaseDisplayCount] = useState(() => {
    if (typeof window === "undefined") return HOMEPAGE_DESKTOP_DISPLAY_COUNT;
    if (window.matchMedia("(max-width: 599px)").matches) return HOMEPAGE_MOBILE_DISPLAY_COUNT;
    if (window.matchMedia("(max-width: 900px)").matches) return HOMEPAGE_TABLET_DISPLAY_COUNT;
    return HOMEPAGE_DESKTOP_DISPLAY_COUNT;
  });

  useEffect(() => {
    const updateHomepageDisplayCount = () => {
      if (window.matchMedia("(max-width: 599px)").matches) {
        setHomepageBaseDisplayCount(HOMEPAGE_MOBILE_DISPLAY_COUNT);
      } else if (window.matchMedia("(max-width: 900px)").matches) {
        setHomepageBaseDisplayCount(HOMEPAGE_TABLET_DISPLAY_COUNT);
      } else {
        setHomepageBaseDisplayCount(HOMEPAGE_DESKTOP_DISPLAY_COUNT);
      }
    };
    updateHomepageDisplayCount();
    window.addEventListener("resize", updateHomepageDisplayCount);
    return () => window.removeEventListener("resize", updateHomepageDisplayCount);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;

    const mediaQuery = window.matchMedia("(max-width: 560px)");
    const handleChange = (event) => setIsCompactHeroPreview(event.matches);

    setIsCompactHeroPreview(mediaQuery.matches);

    if (typeof mediaQuery.addEventListener === "function") {
      mediaQuery.addEventListener("change", handleChange);
      return () => mediaQuery.removeEventListener("change", handleChange);
    }

    mediaQuery.addListener(handleChange);
    return () => mediaQuery.removeListener(handleChange);
  }, []);

  const { profile, behavioralMemory, actions: tasteActions, getPickExcludedIds } = useTasteProfile();
  const isPickLoading = pickStatus === PICK_STATUS.LOADING;
  const isSwapLoading = pickStatus === PICK_STATUS.LOADING_SWAP;
  const isPickBusy = isPickLoading || isSwapLoading;

  const getStickyOffset = useCallback(() => (window.matchMedia("(max-width: 720px)").matches ? 88 : 112), []);

  const scrollToNode = useCallback((node, options = {}) => {
    if (!node) {
      return;
    }

    const currentTop = node.getBoundingClientRect().top;
    const offset = options.offset ?? getStickyOffset();
    const destination = Math.max(0, window.scrollY + currentTop - offset);
    const alreadyVisible = currentTop >= offset - 16 && currentTop <= window.innerHeight * 0.4;

    if (options.skipIfVisible && alreadyVisible) {
      return;
    }

    window.scrollTo({ top: destination, behavior: options.behavior || "smooth" });
  }, [getStickyOffset]);

  const scrollToSection = useCallback((id, options = {}) => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        scrollToNode(document.getElementById(id), options);
      });
    });
  }, [scrollToNode]);

  const scrollToPickResults = useCallback((options = {}) => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        scrollToNode(pickResultSectionRef.current, options);
      });
    });
  }, [scrollToNode]);

  const handleRefinePick = useCallback(() => {
    const hasSavedOnboardingSelections = Boolean(
      onboardingVibeId
        || onboardingLikedIds.length
        || onboardingDislikedIds.length
        || onboardingSkippedIds.length
        || onboardingResultActive
    );

    writeSessionFlag(ONBOARDING_DISMISSED_SESSION_KEY, false);
    setOnboardingDismissed(false);
    setIsFirstPickIntroActive(false);
    setOnboardingResultActive(false);
    setPickError(null);
    setPickValidation("");
    setIsPickComposerOpen(false);
    setIsVibeEditorOpen(true);
    if (!hasSavedOnboardingSelections) {
      setOnboardingLikedIds([]);
      setOnboardingDislikedIds([]);
      setOnboardingSkippedIds([]);
    }
    setOnboardingStep(onboardingVibeId ? "taste" : "intent");
    scrollToSection("pick-for-me", { skipIfVisible: true });
  }, [
    onboardingDislikedIds.length,
    onboardingLikedIds.length,
    onboardingResultActive,
    onboardingSkippedIds.length,
    onboardingVibeId,
    scrollToSection,
  ]);

  const focusPickPromptComposer = useCallback(() => {
    window.setTimeout(() => {
      document.getElementById("pick-prompt-input")?.focus();
    }, 140);
  }, []);

  const clearRestoreTimer = useCallback(() => {
    if (restoreStatusTimeoutRef.current) {
      window.clearTimeout(restoreStatusTimeoutRef.current);
      restoreStatusTimeoutRef.current = null;
    }
  }, []);

  const cancelRestoreState = useCallback((nextStatus = PICK_STATUS.IDLE) => {
    clearRestoreTimer();
    setPickStatus((currentStatus) => {
      if (currentStatus === PICK_STATUS.RESTORING) {
        pickRequestVersionRef.current += 1;
        return nextStatus;
      }

      return currentStatus;
    });
  }, [clearRestoreTimer]);

  const replaceHomePickSession = useCallback((session) => {
    tasteProfileService.saveHomePickSession(session);
  }, []);

  const restoreHomePickSession = () => {
    const storedSession = tasteProfileService.loadHomePickSession();
    if (!storedSession) {
      setPickResult(null);
      setOnboardingResultActive(false);
      setSwapHistory([]);
      setSwapQueue([]);
      setCandidatePoolIds([]);
      setRefinementState(null);
      setPickStatus(PICK_STATUS.IDLE);
      return false;
    }

    setPickPrompt(String(storedSession.originalPrompt || ""));
    setOriginalPickPrompt(String(storedSession.originalPrompt || ""));
    setPickResult(storedSession.currentPick || null);
    setSwapHistory(Array.isArray(storedSession.swapHistory) ? storedSession.swapHistory : []);
    setSwapQueue(Array.isArray(storedSession.swapQueue) ? storedSession.swapQueue : []);
    setLastPickMode(storedSession.lastPickMode === "surprise" ? "surprise" : "prompt");
    setIncludeTheatrical(Boolean(storedSession.includeTheatrical ?? storedSession.currentPick?.resolved_preferences?.include_theatrical));
    setSwapCount(Number(storedSession.swapCount || 0));
    setCandidatePoolIds(Array.isArray(storedSession.candidatePool) ? storedSession.candidatePool : []);
    setRefinementState(storedSession.refinementState || null);
    setHasExpandedSwapPool(Boolean(storedSession.hasExpandedSwapPool));
    setPickError(null);
    setPickValidation("");
    setPickLoadingMessageOverride("");
    setOnboardingResultActive(Boolean(storedSession.currentPick?.primary));
    setOnboardingVibeId(String(storedSession.onboardingVibeId || ""));
    setOnboardingLikedIds(Array.isArray(storedSession.onboardingLikedIds) ? storedSession.onboardingLikedIds : []);
    setOnboardingDislikedIds(Array.isArray(storedSession.onboardingDislikedIds) ? storedSession.onboardingDislikedIds : []);
    setOnboardingSkippedIds(Array.isArray(storedSession.onboardingSkippedIds) ? storedSession.onboardingSkippedIds : []);
    setIsVibeEditorOpen(false);
    setIsPickComposerOpen(false);
    setOnboardingStep(storedSession.currentPick?.primary ? "complete" : "intent");
    restoreVersionRef.current = pickRequestVersionRef.current;
    setPickStatus(storedSession.currentPick?.primary ? PICK_STATUS.RESTORING : PICK_STATUS.IDLE);
    return Boolean(storedSession.currentPick?.primary);
  };


  useEffect(() => {
    setMovieType(routeView);
    setCurrentPage(isFeedRoute ? routePage : 1);
  }, [routeView, routePage, isFeedRoute]);

  useEffect(() => {
    const needsOnboardingPosterPool = !isFeedRoute
      && !user
      && !hasInitialLocalSession
      && !hasCompletedOnboardingRef.current
      && !hasDismissedOnboardingRef.current;

    if (!needsOnboardingPosterPool) {
      return undefined;
    }

    let cancelled = false;

    Promise.allSettled(ONBOARDING_TASTE_FEED_VIEWS.map((view) => homeFeedService.prefetchHomeFeed(view, 1)))
      .then((results) => {
        if (cancelled) {
          return;
        }

        const nextMovies = results.flatMap((result, index) => {
          if (result.status !== "fulfilled") {
            return [];
          }

          return normalizeFeedMovies(result.value?.results || [], ONBOARDING_TASTE_FEED_VIEWS[index]);
        });

        setOnboardingFeedMovies(nextMovies);
      })
      .catch((prefetchError) => {
        console.error("Failed to warm onboarding poster pool:", prefetchError);
      });

    return () => {
      cancelled = true;
    };
  }, [hasInitialLocalSession, isFeedRoute, user]);

  useEffect(() => {
    if (isFeedRoute) {
      const timeoutId = window.setTimeout(() => {
        document.getElementById("movie-grid")?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 60);

      return () => window.clearTimeout(timeoutId);
    }

    return undefined;
  }, [isFeedRoute, location.pathname]);

  useEffect(() => {
    if (!location.hash || returningToPick || restoredPickEntryRef.current === location.key) {
      return;
    }

    const targetId = location.hash.replace("#", "");
    if (!targetId) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      if (targetId === "pick-result" || targetId === "your-pick") {
        scrollToPickResults();
        return;
      }

      scrollToSection(targetId);
    }, 90);

    return () => window.clearTimeout(timeoutId);
  // An anchor is a navigation request, not a standing scroll target. Feed
  // updates must not pull someone back to the hero after they start browsing.
  }, [location.key, location.pathname, location.hash, returningToPick, scrollToPickResults, scrollToSection]);

  useEffect(() => {
    if (!location.state?.restorePickSession && !location.state?.scrollToPickResult && !location.state?.focusPickPrompt) {
      return;
    }

    const restored = restoreHomePickSession();
    const timeoutId = window.setTimeout(() => {
      if (location.state?.focusPickPrompt) {
        handleRefinePick();
        return;
      }

      if (restored || location.state?.scrollToPickResult) {
        scrollToPickResults();
      }
    }, 140);

    navigate(`${location.pathname}${location.hash || ""}`, { replace: true, state: {} });
    return () => window.clearTimeout(timeoutId);
  }, [handleRefinePick, location.hash, location.pathname, location.state, navigate, scrollToPickResults]);

  useEffect(
    () => () => {
      clearRestoreTimer();
    },
    [clearRestoreTimer]
  );

  useEffect(() => {
    if (pickStatus !== PICK_STATUS.RESTORING) {
      clearRestoreTimer();
      return undefined;
    }

    const restoreVersion = restoreVersionRef.current;
    restoreStatusTimeoutRef.current = window.setTimeout(() => {
      if (restoreVersion !== pickRequestVersionRef.current) {
        restoreStatusTimeoutRef.current = null;
        return;
      }

      setPickStatus((currentStatus) =>
        currentStatus === PICK_STATUS.RESTORING
          ? (pickResult?.primary ? PICK_STATUS.READY : PICK_STATUS.IDLE)
          : currentStatus
      );
      restoreStatusTimeoutRef.current = null;
    }, RESTORE_STATUS_TIMEOUT_MS);

    return clearRestoreTimer;
  }, [clearRestoreTimer, pickResult, pickStatus]);

  useEffect(() => {
    let cancelled = false;
    const cachedSnapshot = homeFeedService.getCachedFeedSnapshot(movieType, currentPage);
    const cachedMovies = normalizeFeedMovies(cachedSnapshot?.payload?.results || [], movieType);
    const hasCachedMovies = cachedMovies.length > 0;

    if (hasCachedMovies) {
      setMovies(cachedMovies);
      setTotalPages(Number(cachedSnapshot?.payload?.total_pages || 1));
      setLoading(false);
      setIsFeedRefreshing(cachedSnapshot.isStale !== false);
      setError(null);
      if (cachedSnapshot.isStale === false) return undefined;
    } else {
      setLoading(true);
      setIsFeedRefreshing(false);
      setError(null);
    }

    homeFeedService.requestFeed(movieType, currentPage)
      .then((payload) => {
        if (cancelled) {
          return;
        }

        setMovies(normalizeFeedMovies(payload.results || [], movieType));
        setTotalPages(Number(payload.total_pages || 1));
        setError(null);
      })
      .catch((requestError) => {
        if (cancelled) {
          return;
        }

        console.error(`Error fetching ${movieType} movies:`, requestError);
        if (!hasCachedMovies) {
          setError(`Failed to fetch ${movieType} movies.`);
        }
      })
      .finally(() => {
        if (cancelled) {
          return;
        }

        setLoading(false);
        setIsFeedRefreshing(false);
      });

    return () => {
      cancelled = true;
    };
  }, [currentPage, movieType]);

  useEffect(() => {
    setPickError(null);
    setPickValidation("");
  }, [pickPrompt]);

  useEffect(() => {
    setPickError(null);
    setPickValidation("");
    setPickLoadingMessageOverride("");
    setActivePromptSuggestion("");
  }, [movieType]);

  useEffect(() => {
    setIsPickTrailerOpen(false);
  }, [pickResult?.primary?.id]);

  useEffect(() => {
    if (!pickResult?.primary) {
      return;
    }

    replaceHomePickSession({
      originalPrompt: originalPickPrompt,
      currentPick: pickResult,
      swapHistory,
      swapQueue,
      lastPickMode,
      includeTheatrical,
      swapCount,
      candidatePool: candidatePoolIds,
      refinementState,
      hasExpandedSwapPool,
      onboardingVibeId,
      onboardingLikedIds,
      onboardingDislikedIds,
      onboardingSkippedIds,
    });
  }, [
    candidatePoolIds,
    hasExpandedSwapPool,
    includeTheatrical,
    lastPickMode,
    onboardingDislikedIds,
    onboardingLikedIds,
    onboardingSkippedIds,
    onboardingVibeId,
    originalPickPrompt,
    pickResult,
    refinementState,
    replaceHomePickSession,
    swapCount,
    swapHistory,
    swapQueue,
  ]);

  const handleViewChange = (view) => {
    setCurrentPage(1);
    if (isFeedRoute) {
      navigate(getFeedPath(view));
      return;
    }
    setMovieType(view);
  };

  const handleExploreMoodChange = (moodId) => {
    setSelectedMood(moodId);
    scrollToSection("movie-grid");
  };

  const selectedMoodConfig = useMemo(
    () => MOOD_FILTERS.find((filter) => filter.id === selectedMood) || MOOD_FILTERS[0],
    [selectedMood]
  );

  const suppressedMovieIds = useMemo(
    () => new Set((profile.skipped || []).map((item) => item.id).filter(Boolean)),
    [profile.skipped]
  );
  const seenMovieIds = useMemo(
    () => new Set((profile.seen || []).map((item) => item.id).filter(Boolean)),
    [profile.seen]
  );
  const visibleMovies = useMemo(() => movies.filter((movie) => !suppressedMovieIds.has(movie.id)), [movies, suppressedMovieIds]);
  const curatedMovies = useMemo(() => {
    const qualityFiltered = visibleMovies.filter((movie) => passesFeedQualityCheck(movie, movieType));
    const fallbackPool = qualityFiltered.length >= Math.min(MIN_CURATED_FEED_SIZE, visibleMovies.length) ? qualityFiltered : visibleMovies;

    return [...fallbackPool].sort((leftMovie, rightMovie) => {
      const leftBaseScore = getFeedCurationScore(leftMovie, movieType);
      const rightBaseScore = getFeedCurationScore(rightMovie, movieType);

      if (!hasBehavioralSignals(behavioralMemory)) {
        return rightBaseScore - leftBaseScore;
      }

      const leftMemoryScore = scoreMovieForBehavioralMemory(leftMovie, behavioralMemory, { surface: "home" }).score;
      const rightMemoryScore = scoreMovieForBehavioralMemory(rightMovie, behavioralMemory, { surface: "home" }).score;

      return (rightBaseScore + rightMemoryScore) - (leftBaseScore + leftMemoryScore);
    });
  }, [behavioralMemory, movieType, visibleMovies]);

  const filteredMovies = useMemo(
    () => curatedMovies.filter((movie) => selectedMoodConfig.predicate(movie)),
    [curatedMovies, selectedMoodConfig]
  );

  const displayedMovies = useMemo(() => {
    if (!filteredMovies.length) {
      return [];
    }

    const trimmedMovies = trimMoviesToDisplayCount(filteredMovies, movieType, homepageBaseDisplayCount);

    if (trimmedMovies.length) {
      return trimmedMovies;
    }

    return trimMoviesToDisplayCount(curatedMovies, movieType, homepageBaseDisplayCount);
  }, [curatedMovies, filteredMovies, homepageBaseDisplayCount, movieType]);

  const heroPreviewMovies = useMemo(() => {
    // Keep this rail distinct from the browse grid below it.
    const gridIds = new Set(displayedMovies.slice(0, isFeedRoute ? displayedMovies.length : isCompactHeroPreview ? 6 : HOMEPAGE_BASE_DISPLAY_COUNT).map((movie) => movie.id));
    const seen = new Set();
    const available = [...curatedMovies, ...filteredMovies].filter(movie => movie?.id && movie?.poster_path && !seen.has(movie.id) && seen.add(movie.id));
    return [...available.filter(movie => !gridIds.has(movie.id)), ...available.filter(movie => gridIds.has(movie.id))].slice(0, 3);
  }, [curatedMovies, displayedMovies, filteredMovies, isCompactHeroPreview, isFeedRoute]);
  const onboardingVibe = useMemo(
    () => ONBOARDING_VIBES.find((option) => option.id === onboardingVibeId) || null,
    [onboardingVibeId]
  );
  const onboardingPosterPool = useMemo(
    () => [...displayedMovies, ...curatedMovies, ...onboardingFeedMovies],
    [curatedMovies, displayedMovies, onboardingFeedMovies]
  );
  const onboardingPosterDeck = useMemo(
    () => buildOnboardingPosterDeck(onboardingPosterPool, onboardingVibeId || "surprise_me", movieType),
    [movieType, onboardingPosterPool, onboardingVibeId]
  );
  const onboardingLikedMovies = useMemo(
    () => onboardingPosterDeck.filter((movie) => onboardingLikedIds.includes(movie.id)),
    [onboardingLikedIds, onboardingPosterDeck]
  );
  const onboardingDislikedMovies = useMemo(
    () => onboardingPosterDeck.filter((movie) => onboardingDislikedIds.includes(movie.id)),
    [onboardingDislikedIds, onboardingPosterDeck]
  );
  const homepageUserState = user
    ? HOMEPAGE_USER_STATE.AUTHENTICATED
    : hasInitialLocalSession
      ? HOMEPAGE_USER_STATE.SESSION
      : HOMEPAGE_USER_STATE.NEW;
  const isNewHomepageUser = homepageUserState === HOMEPAGE_USER_STATE.NEW;
  const isSessionHomepageUser = homepageUserState === HOMEPAGE_USER_STATE.SESSION;
  const heading = FEED_METADATA[movieType]?.heading || getViewLabel(movieType);

  const hasVisibleFeedContent = displayedMovies.length > 0;
  const shouldShowFeedSkeletons = loading && !curatedMovies.length;
  const heroPreviewLabel = "Popular now";
  const browseLibraryPath = `/browse${selectedMood !== "all" ? `?mood=${selectedMood}` : ""}`;
  const browseLibraryResultsPath = `${browseLibraryPath}${browseLibraryPath.includes("?") ? "&" : "?"}view=${movieType}#library-results`;
  const activePick = pickResult?.primary || null;
  const backupPicks = useMemo(() => pickResult?.alternates || [], [pickResult]);
  const recommendationRationale = useMemo(
    () => buildRecommendationRationale({ pickResult, activePick, profile, surpriseMode: lastPickMode === "surprise" }),
    [pickResult, activePick, profile, lastPickMode]
  );

  const onboardingReasoning = useMemo(() => (
    onboardingResultActive && activePick
      ? buildOnboardingReasoningCopy({
          vibe: onboardingVibe,
          likedMovies: onboardingLikedMovies,
          dislikedMovies: onboardingDislikedMovies,
          activePick,
        })
      : ""
  ), [activePick, onboardingDislikedMovies, onboardingLikedMovies, onboardingResultActive, onboardingVibe]);
  const shouldShowFirstPickIntro = isNewHomepageUser && onboardingResultActive && Boolean(activePick) && isFirstPickIntroActive && !hasSeenFirstPickSummary;
  const resultRationale = useMemo(() => {
    if (!recommendationRationale) {
      return recommendationRationale;
    }

    return {
      ...recommendationRationale,
      summaryLine: recommendationRationale.decisionSentence || recommendationRationale.summaryLine,
      decisionSentence: onboardingReasoning || recommendationRationale.decisionSentence,
      contextAnchor: "",
    };
  }, [onboardingReasoning, recommendationRationale]);
  const lastPickMeta = useMemo(() => {
    const title = activePick?.title || "";
    const reason =
      resultRationale?.primary_reason ||
      resultRationale?.decisionSentence ||
      activePick?.reason ||
      "";

    return {
      lastPickTitle: title.trim(),
      lastPickReason: reason.trim(),
    };
  }, [activePick, resultRationale]);
  const backupPicksWithRoles = useMemo(
    () => backupPicks.map((movie, index) => ({ ...movie, backupRole: movie.backupRole || getBackupRoleLabel(movie, index) })),
    [backupPicks]
  );
  const visibleBackupPicks = useMemo(() => {
    const theatricalSafeBackups = includeTheatrical
      ? backupPicksWithRoles
      : backupPicksWithRoles.filter((movie) => !shouldShowAvailabilityChip(getAvailabilityStatus(movie)));

    return theatricalSafeBackups.slice(0, 3);
  }, [backupPicksWithRoles, includeTheatrical]);
  const contextualRefineActions = useMemo(
    () => activePick ? getContextualRefineActions(activePick, originalPickPrompt || pickPrompt, pickResult?.resolved_intent || {}) : [],
    [activePick, originalPickPrompt, pickPrompt, pickResult?.resolved_intent]
  );
  const swapHistoryExcludedIds = useMemo(
    () => Array.from(new Set(swapHistory.map((entry) => entry?.primary?.id).filter(Boolean))),
    [swapHistory]
  );
  const persistentExcludedIds = useMemo(
    () =>
      Array.from(
        new Set((profile.skipped || []).map((item) => item.id).filter(Boolean))
      ),
    [profile.skipped]
  );
  const hasActivePickSession = Boolean(activePick || swapHistory.length);
  const shouldShowEmptyPickState = pickStatus === PICK_STATUS.IDLE && !activePick && !hasActivePickSession;
  const shouldShowPickSessionPlaceholder = pickStatus === PICK_STATUS.RESTORING;
  const shouldShowPickFallbackState = !activePick && (pickStatus === PICK_STATUS.EXHAUSTED || pickStatus === PICK_STATUS.ERROR);
  const pickFallbackTitle = pickStatus === PICK_STATUS.ERROR ? "ReelBot hit a snag." : "Nothing great matched that exactly.";
  const pickFallbackCopy = pickError || PICK_REQUEST_FALLBACK_MESSAGE;
  const candidatePoolExhausted = pickStatus === PICK_STATUS.EXHAUSTED;
  const refreshExhausted = swapCount >= MAX_FRESH_PICK_ATTEMPTS;
  const refreshExhaustionMessage = refreshExhausted
    ? "That’s five fresh tries. Start fresh with a new request."
    : candidatePoolExhausted
      ? "I couldn’t find another close fit for this request. Your last pick is still here."
      : "";
  const pickRecoveryTitle =
    pickStatus === PICK_STATUS.LOADING_SWAP
      ? "Swapping your pick…"
      : pickStatus === PICK_STATUS.ERROR
        ? "Your last pick is still here"
        : pickStatus === PICK_STATUS.EXHAUSTED && activePick
          ? (refreshExhausted ? "Try a new request" : "Try a different direction")
          : "";
  const pickRecoveryMessage = activePick
    ? (pickStatus === PICK_STATUS.LOADING_SWAP
        ? (pickLoadingMessageOverride || SWAP_LOADING_MESSAGE)
        : pickStatus === PICK_STATUS.LOADING
          ? (pickLoadingMessageOverride || PICK_LOADING_MESSAGES[0])
        : pickStatus === PICK_STATUS.ERROR
          ? (pickError || SWAP_REQUEST_ERROR_MESSAGE)
          : pickStatus === PICK_STATUS.EXHAUSTED
            ? (refreshExhausted ? `${refreshExhaustionMessage} Your last pick is still here.` : SOFT_SWAP_MESSAGE)
            : "")
    : "";
  const inlineRefineStatus = activePick && isPickBusy ? (pickLoadingMessageOverride || (isSwapLoading ? SWAP_LOADING_MESSAGE : PICK_LOADING_MESSAGES[0])) : "";
  const shouldRenderPickResultSection = Boolean(activePick || isPickBusy || shouldShowPickFallbackState || shouldShowPickSessionPlaceholder);

  const homeStructuredData = useMemo(() => {
    if (isFeedRoute) {
      return [
        buildBreadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: heading, path: FEED_METADATA[movieType]?.path || "/now-playing" },
        ]),
        displayedMovies.length
          ? buildItemListJsonLd(
              displayedMovies.slice(0, 12).map((movie) => ({
                name: movie.title,
                path: getMoviePath(movie),
              }))
            )
          : null,
      ].filter(Boolean);
    }

    return [
      {
        "@context": "https://schema.org",
        "@type": "Organization",
        name: SITE_NAME,
        description: SITE_DESCRIPTION,
        url: buildAbsoluteUrl("/"),
        logo: buildAbsoluteUrl("/brand/reelbot-logo.svg"),
      },
      {
        "@context": "https://schema.org",
        "@type": "WebSite",
        name: SITE_NAME,
        url: buildAbsoluteUrl("/"),
        potentialAction: {
          "@type": "SearchAction",
          target: `${buildAbsoluteUrl("/search")}?q={search_term_string}`,
          "query-input": "required name=search_term_string",
        },
      },
      {
        "@context": "https://schema.org",
        "@type": "WebApplication",
        name: SITE_NAME,
        url: buildAbsoluteUrl("/"),
        applicationCategory: "EntertainmentApplication",
        operatingSystem: "Web",
        description: SITE_DESCRIPTION,
      },
      buildBreadcrumbJsonLd([{ name: "Home", path: "/" }]),
    ];
  }, [displayedMovies, heading, isFeedRoute, movieType]);

  usePageMetadata(
    isFeedRoute
      ? {
          title: currentPage > 1 ? `${heading} — Page ${currentPage} | ReelBot` : FEED_METADATA[movieType]?.title || "Now Playing Movies | ReelBot",
          description: FEED_METADATA[movieType]?.description || SITE_DESCRIPTION,
          path: `${FEED_METADATA[movieType]?.path || "/now-playing"}${currentPage > 1 ? `?page=${currentPage}` : ""}`,
          structuredData: homeStructuredData,
        }
      : {
          title: productCopy.title,
          description: SITE_DESCRIPTION,
          path: "/",
          image: DEFAULT_SOCIAL_IMAGE,
          structuredData: homeStructuredData,
        }
  );

  const pickVibeLabel = useMemo(() => {
    if (shouldShowFirstPickIntro && onboardingVibe?.shortLabel) {
      return onboardingVibe.shortLabel;
    }

    return originalPickPrompt.trim() || pickPrompt.trim();
  }, [onboardingVibe?.shortLabel, originalPickPrompt, pickPrompt, shouldShowFirstPickIntro]);

  const markFirstPickSummarySeen = useCallback(() => {
    if (!isFirstPickIntroActive && hasSeenFirstPickSummary) {
      return;
    }

    writeLocalFlag(FIRST_PICK_SUMMARY_SEEN_STORAGE_KEY, true);
    setHasSeenFirstPickSummary(true);
    setIsFirstPickIntroActive(false);
  }, [hasSeenFirstPickSummary, isFirstPickIntroActive]);

  const runPickRequest = async (nextPreferences, options = {}, retryCount = 0, retryExcludedIds = []) => {
    const baseExcludedIds = options.customExcludedIds || getPickExcludedIds({ ...nextPreferences, is_swap: Boolean(options.isSwap) }, options.extraExcludedIds || []);
    const excludedIds = dedupeIds([...(Array.isArray(baseExcludedIds) ? baseExcludedIds : []), ...retryExcludedIds]);
    const requestPayload = {
      ...nextPreferences,
      excluded_ids: excludedIds,
      behavioral_memory: behavioralMemory,
      trigger: "user_click",
      is_swap: Boolean(options.isSwap),
      ...(options.isSwap ? { original_prompt: nextPreferences.prompt } : {}),
    };

    if (options.intentSnapshot || ((options.isSwap || options.isRefinement) && pickResult?.resolved_intent)) {
      requestPayload.intent_snapshot = options.intentSnapshot || pickResult?.resolved_intent;
    }

    if (!options.disableCandidatePoolReuse && (options.candidatePoolIds || ((options.isSwap || options.isRefinement) && candidatePoolIds.length))) {
      requestPayload.candidate_pool_ids = options.candidatePoolIds || candidatePoolIds;
    }

    if (options.refreshKey) {
      requestPayload.refresh_key = options.refreshKey;
    }

    if (options.refinement) {
      requestPayload.refinement = options.refinement;
    }

    const response = await axios.post(`${API_BASE_URL}/reelbot/pick`, requestPayload, {
      signal: options.signal, timeout: 90000,
      headers: {
        "X-ReelBot-Trigger": "user_click",
      },
    });

    const normalizedPayload = normalizePickPayload(response.data, requestPayload.excluded_ids);
    if (normalizedPayload) {
      return normalizedPayload;
    }

    if (response.data?.no_pick_reason) {
      const noPickError = new Error("No matching pick.");
      noPickError.code = PICK_STATUS.EXHAUSTED;
      noPickError.userMessage = response.data.user_message;
      noPickError.intent = response.data.intent;
      throw noPickError;
    }

    if (retryCount >= 1) {
      const noValidPickError = new Error("No valid ReelBot pick returned.");
      noValidPickError.code = PICK_STATUS.EXHAUSTED;
      throw noValidPickError;
    }

    const returnedIds = dedupeIds([response.data?.primary?.id, ...((response.data?.alternates || []).map((movie) => movie?.id))]);
    return runPickRequest(
      nextPreferences,
      {
        ...options,
        disableCandidatePoolReuse: true,
        refreshKey: `fallback-${Date.now()}-${retryCount + 1}`,
      },
      retryCount + 1,
      [...retryExcludedIds, ...returnedIds]
    );
  };

  const requestPick = async (nextPreferences, options = {}) => {
    const activityRequestId = createActivityRequestId();
    const startedAt = Date.now();
    const previousPick = options.isSwap ? pickResult : null;
    pickControllerRef.current?.abort();
    const controller = new AbortController();
    pickControllerRef.current = controller;
    const requestVersion = pickRequestVersionRef.current + 1;
    pickRequestVersionRef.current = requestVersion;
    const finishTelemetryRequest = deferProductTelemetry(controller.signal);

    try {
      setPickStatus(options.isSwap ? PICK_STATUS.LOADING_SWAP : PICK_STATUS.LOADING);
      setPickLoadingMessageOverride(options.loadingMessage || "");
      setFailedPickRequest(null);
      setPickError(null);
      setPickValidation("");
      trackProductEvent("recommendation_requested", {
        page: "home",
        request_type: options.isRefinement ? "refinement" : options.isSwap ? "another_pick" : "initial",
        prompt_category: getPromptCategory(nextPreferences.prompt),
        theaters_toggle: Boolean(nextPreferences.include_theatrical),
        authenticated: Boolean(user),
      });
      void tasteActions.savePickPreferences({ ...nextPreferences, log_prompt_submission: !options.isSwap }).catch(() => {});

      if (options.scrollToResults) {
        scrollToPickResults();
      }

      const nextPayload = await runPickRequest(nextPreferences, { ...options, signal: controller.signal });
      if (requestVersion !== pickRequestVersionRef.current) {
        return null;
      }

      // Remember only the immediately prior successful pick for this request.
      // A failed request leaves this pair untouched; refinements change the criteria.
      if (options.isRefinement) {
        setHeldContender(null);
      } else if (options.isSwap && previousPick?.primary && String(previousPick.primary.id) !== String(nextPayload.primary?.id)) {
        setHeldContender({ pick: previousPick, prompt: originalPickPrompt, includeTheatrical });
      }
      setPickResult(nextPayload);
      setSwapQueue(buildSwapQueueFromPayload(nextPayload));
      setCandidatePoolIds(Array.isArray(nextPayload.candidate_pool_ids) ? nextPayload.candidate_pool_ids : []);
      setRefinementState(nextPayload.resolved_refinement || options.refinement || null);
      setPickStatus(PICK_STATUS.READY);
      setIsPickComposerOpen(false);
      if (options.isSwap && previousPick?.primary) {
        setSwapHistory((currentHistory) => [...currentHistory, previousPick].slice(-10));
      } else {
        setSwapHistory([]);
      }
      void tasteActions.recordPickResult(nextPreferences, nextPayload).catch(() => {});
      recordRequestActivity({request_id:activityRequestId,started_at:startedAt,prompt:nextPreferences.prompt,page:"home",kind:nextPayload.intent === "MOVIE_IDENTIFICATION" ? "identification" : "recommendation",movie_id:Number(nextPayload.primary?.id),movie_title:nextPayload.primary?.title,alternate_ids:(nextPayload.alternates||[]).map(movie=>Number(movie.id)),alternate_titles:(nextPayload.alternates||[]).map(movie=>movie.title).join(" · "),result_text:nextPayload.rationale?.primary_reason || nextPayload.rationale?.decisionSentence || nextPayload.primary?.reason || nextPayload.summary,outcome:nextPayload.performance?.outcome || "pick",latency_ms:Date.now()-startedAt});
      trackProductEvent("recommendation_returned", {
        kind: nextPayload.intent === "MOVIE_IDENTIFICATION" ? "identification" : "recommendation",
        latency_ms: Date.now() - startedAt,
        outcome: nextPayload.intent === "MOVIE_IDENTIFICATION" ? "identification" : nextPayload.performance?.outcome || "pick",
        fit_tier: nextPayload.fit_tier || "unknown",
        theaters_toggle: Boolean(nextPreferences.include_theatrical),
      });

      if (options.scrollToResults) {
        scrollToPickResults({ skipIfVisible: true });
      }

      return nextPayload;
    } catch (requestError) {
      if (requestVersion !== pickRequestVersionRef.current) {
        return null;
      }

      recordRequestActivity({request_id:activityRequestId,started_at:startedAt,prompt:nextPreferences.prompt,page:"home",kind:requestError?.intent === "MOVIE_IDENTIFICATION"?"identification":"recommendation",result_text:requestError?.userMessage,outcome:requestError?.code === PICK_STATUS.EXHAUSTED ? "no_match" : "failed",latency_ms:Date.now()-startedAt});
      console.error("Error fetching ReelBot pick:", requestError);
      trackProductEvent("recommendation_failed", { kind: requestError?.intent === "MOVIE_IDENTIFICATION" ? "identification" : "recommendation", outcome: requestError?.code === PICK_STATUS.EXHAUSTED ? "no_match" : "failed", latency_ms: Date.now() - startedAt, theaters_toggle: Boolean(nextPreferences.include_theatrical) });
      const nextStatus = requestError?.code === PICK_STATUS.EXHAUSTED ? PICK_STATUS.EXHAUSTED : PICK_STATUS.ERROR;
      if (nextStatus === PICK_STATUS.ERROR && previousPick?.primary) {
        setFailedPickRequest({ preferences: nextPreferences, options });
      }

      if (options.isSwap && previousPick?.primary) {
        setPickResult(previousPick);
        setPickStatus(nextStatus);
        setPickError(nextStatus === PICK_STATUS.EXHAUSTED ? SOFT_SWAP_MESSAGE : SWAP_REQUEST_ERROR_MESSAGE);
      } else {
        setPickResult(previousPick || null);
        setPickStatus(previousPick?.primary ? PICK_STATUS.ERROR : nextStatus);
        setPickError(requestError.userMessage || (nextStatus === PICK_STATUS.EXHAUSTED ? PICK_REQUEST_FALLBACK_MESSAGE : PICK_REQUEST_ERROR_MESSAGE));
      }

      return null;
    } finally {
      finishTelemetryRequest();
      if (requestVersion === pickRequestVersionRef.current) {
        setPickLoadingMessageOverride("");
      }
    }
  };


  const submitPick = async (
    overrides = {},
    options = {},
    variationFocus = null,
    lastPickMeta = { lastPickTitle: "", lastPickReason: "" }
  ) => {
    const normalizedLastPickTitle = String(lastPickMeta?.lastPickTitle || "").trim();
    const normalizedLastPickReason = String(lastPickMeta?.lastPickReason || "").trim();

    const nextPreferences = {
      view: movieType,
      mood: "all",
      runtime: "any",
      source: "library",
      company: "any",
      prompt: pickPrompt,
      include_theatrical: includeTheatrical,
      ...(options.isSwap ? pickResult?.resolved_preferences : {}),
      ...overrides,
    };

    if (normalizedLastPickTitle) {
      nextPreferences.last_pick_title = normalizedLastPickTitle;
    }

    if (normalizedLastPickReason) {
      nextPreferences.last_pick_reason = normalizedLastPickReason;
    }

    if (variationFocus) {
      nextPreferences.variation_focus = variationFocus;
    }

    if (Object.prototype.hasOwnProperty.call(overrides, "prompt") && !options.isSwap) {
      setPickPrompt(nextPreferences.prompt);
    }

    if (!options.isSwap) {
      setHeldContender(null);
      setPickResult(null);
      const nextPrompt = String(nextPreferences.prompt || "").trim();

      clearRestoreTimer();
      setOriginalPickPrompt(nextPrompt);
      setIsRequestEditing(false);
      setSwapHistory([]);
      setSwapQueue([]);
      setSwapCount(0);
      setCandidatePoolIds([]);
      setRefinementState(null);
      setHasExpandedSwapPool(false);
      setPickError(null);
      replaceHomePickSession({
        originalPrompt: nextPrompt,
        currentPick: pickResult,
        swapHistory: [],
        swapQueue: [],
        lastPickMode: nextPreferences.prompt?.trim() ? "prompt" : "surprise",
        swapCount: 0,
        candidatePool: [],
        refinementState: null,
        hasExpandedSwapPool: false,
      });
    }

    await requestPick(nextPreferences, options);
  };

  const resetOnboardingSignals = useCallback(() => {
    setOnboardingLikedIds([]);
    setOnboardingDislikedIds([]);
    setOnboardingSkippedIds([]);
  }, []);

  const clearOnboardingCompletion = useCallback(() => {
    writeLocalFlag(ONBOARDING_COMPLETED_STORAGE_KEY, false);
    setHasCompletedOnboarding(false);
  }, []);

  const clearOnboardingDismissal = useCallback(() => {
    writeSessionFlag(ONBOARDING_DISMISSED_SESSION_KEY, false);
    setOnboardingDismissed(false);
  }, []);

  const handleStartFresh = useCallback(() => {
    trackProductEvent("start_fresh_clicked", { page: "home" });
    setHeldContender(null);
    pickControllerRef.current?.abort();
    pickRequestVersionRef.current += 1;
    clearRestoreTimer();
    setPickPrompt("");
    setIncludeTheatrical(false);
    setOriginalPickPrompt("");
    setFailedPickRequest(null);
    setIsRequestEditing(false);
    setActivePromptSuggestion("");
    setPickError(null);
    setPickValidation("");
    setPickResult(null);
    setSwapHistory([]);
    setSwapQueue([]);
    setLastPickMode("prompt");
    setSwapCount(0);
    setCandidatePoolIds([]);
    setRefinementState(null);
    setHasExpandedSwapPool(false);
    setPickStatus(PICK_STATUS.IDLE);
    setPickLoadingMessageOverride("");
    setOnboardingVibeId("");
    resetOnboardingSignals();
    setOnboardingResultActive(false);
    setIsVibeEditorOpen(false);
    setOnboardingStep("intent");
    setIsFirstPickIntroActive(false);
    setIsPickTrailerOpen(false);
    setIsPickComposerOpen(false);
    replaceHomePickSession(null);
    void tasteActions.clearActiveHomePick(getPickSessionMovieIds(pickResult)).catch(() => {});

    if (isNewHomepageUser) {
      clearOnboardingDismissal();
      clearOnboardingCompletion();
    }

    navigate("/", { replace: true });
    scrollToSection("pick-for-me", { skipIfVisible: true });

    if (!isNewHomepageUser) {
      focusPickPromptComposer();
    }
  }, [clearOnboardingCompletion, clearOnboardingDismissal, clearRestoreTimer, focusPickPromptComposer, isNewHomepageUser, navigate, pickResult, replaceHomePickSession, resetOnboardingSignals, scrollToSection, tasteActions, setHeldContender]);

  const handleRefreshPick = async () => {
    if (isPickBusy || !pickResult?.primary || swapCount >= MAX_FRESH_PICK_ATTEMPTS) {
      return;
    }

    trackProductEvent("another_pick_clicked", { page: "home", theaters_toggle: includeTheatrical });

    const previousPick = pickResult;
    const nextSwapCount = swapCount + 1;
    const currentDeckIds = [previousPick.primary?.id].filter(Boolean);
    const excludedIds = dedupeIds([
      ...currentDeckIds,
      ...swapHistoryExcludedIds,
      ...persistentExcludedIds,
    ]);

    const swapPreferences = {
      view: movieType,
      mood: "all",
      runtime: "any",
      source: "library",
      company: "any",
      prompt: originalPickPrompt || pickPrompt,
      include_theatrical: includeTheatrical,
    };

    void tasteActions.recordSwapFeedback(
      previousPick.primary,
      swapPreferences,
      { swapCount: nextSwapCount }
    ).catch(() => {});

    setSwapCount(nextSwapCount);
    setHasExpandedSwapPool(true);
    setSwapQueue([]);
    setPickStatus(PICK_STATUS.LOADING_SWAP);
    setPickLoadingMessageOverride("Finding a fresh pick…");
    scrollToPickResults({ skipIfVisible: true });

    // Another pick preserves the request and excludes previous main picks.
    // An unselected alternative remains eligible; it may be the next best fit.
    await submitPick(
      { prompt: originalPickPrompt },
      {
        isSwap: true,
        scrollToResults: true,
        intentSnapshot: previousPick?.resolved_intent,
        disableCandidatePoolReuse: true,
        candidatePoolIds: [],
        customExcludedIds: excludedIds,
        extraExcludedIds: excludedIds,
        loadingMessage: "Finding a fresh pick…",
      },
      null,
      lastPickMeta
    );
  };

  const handleInlineRefinement = async (action) => {
    if (isPickBusy || !pickResult?.primary || !action?.id) {
      return;
    }
    trackProductEvent("refine_clicked", { page: "home", refinement: action.id, theaters_toggle: includeTheatrical });

    await submitPick(
      { prompt: originalPickPrompt },
      {
        isSwap: true,
        isRefinement: true,
        scrollToResults: true,
        intentSnapshot: pickResult?.resolved_intent,
        // Refine against the preserved intent, but search beyond the old deck.
        disableCandidatePoolReuse: true,
        candidatePoolIds: [],
        extraExcludedIds: [pickResult.primary.id],
        loadingMessage: action.loadingMessage || "Refining your pick…",
        refreshKey: `refine-${action.id}-${Date.now()}`,
        refinement: {
          id: action.id,
          label: action.label,
          source_movie_id: pickResult.primary.id,
          source_movie_title: pickResult.primary.title,
          source_movie_runtime: pickResult.primary.runtime,
        },
      },
      null,
      lastPickMeta
    );
  };

  const handlePickSubmit = async () => {
    cancelRestoreState(activePick ? PICK_STATUS.READY : PICK_STATUS.IDLE);

    if (!pickPrompt.trim()) {
      setPickValidation("Enter a vibe or choose Surprise me.");
      return;
    }

    // Preserve the submitted value in request/session state, but make the
    // visible composer ready for the next request as soon as submission starts.
    setPickPrompt("");
    clearRestoreTimer();
    const nextIncludeTheatrical = isRequestEditing ? draftIncludeTheatrical : includeTheatrical;
    trackProductEvent("prompt_submitted", { prompt_category: getPromptCategory(pickPrompt), theaters_toggle: nextIncludeTheatrical });
    setOnboardingResultActive(false);
    setLastPickMode("prompt");
    setOriginalPickPrompt(pickPrompt.trim());
    setSwapCount(0);
    setHasExpandedSwapPool(false);
    setIncludeTheatrical(nextIncludeTheatrical);
    await submitPick({ include_theatrical: nextIncludeTheatrical }, { scrollToResults: true });
  };

  const handleSurprisePick = async () => {
    const nextIncludeTheatrical = isRequestEditing ? draftIncludeTheatrical : includeTheatrical;
    setIncludeTheatrical(nextIncludeTheatrical);
    cancelRestoreState(PICK_STATUS.LOADING);
    setPickResult(null);
    setSwapQueue([]);
    setCandidatePoolIds([]);
    trackProductEvent("surprise_me_clicked", { page: "home", theaters_toggle: nextIncludeTheatrical });
    clearRestoreTimer();
    setPickValidation("");
    setOnboardingResultActive(false);
    setLastPickMode("surprise");
    setOriginalPickPrompt("");
    setFailedPickRequest(null);
    setIsRequestEditing(false);
    setSwapCount(0);
    setHasExpandedSwapPool(false);
    await submitPick(
      {
        prompt: "",
        source: "library",
        include_theatrical: nextIncludeTheatrical,
      },
      {
        scrollToResults: true,
        refreshKey: `surprise-${Date.now()}`,
      },
      null,
      lastPickMeta
    );
  };

  const handleRetryPick = async () => {
    cancelRestoreState(activePick ? PICK_STATUS.READY : PICK_STATUS.IDLE);
    setPickError(null);

    if (lastPickMode === "surprise" && !originalPickPrompt.trim() && !pickPrompt.trim()) {
      clearRestoreTimer();
      setPickValidation("");
      setLastPickMode("surprise");
      setOriginalPickPrompt("");
    setFailedPickRequest(null);
    setIsRequestEditing(false);
      setSwapCount(0);
      setHasExpandedSwapPool(false);
      await submitPick(
        {
          prompt: "",
          source: "library",
        },
        {
          scrollToResults: true,
          refreshKey: `surprise-retry-${Date.now()}`,
        },
        null,
        lastPickMeta
      );
      return;
    }

    const nextPrompt = originalPickPrompt.trim() || pickPrompt.trim();
    if (!nextPrompt) {
      handleRefinePick();
      return;
    }

    setPickPrompt(nextPrompt);
    clearRestoreTimer();
    setPickValidation("");
    setLastPickMode("prompt");
    setOriginalPickPrompt(nextPrompt);
    setSwapCount(0);
    setHasExpandedSwapPool(false);
    await submitPick(
      { prompt: nextPrompt },
      { scrollToResults: true, refreshKey: `retry-${Date.now()}` },
      null,
      lastPickMeta
    );
  };

  const handleEmptyPickCta = () => {
    scrollToSection("pick-for-me", { skipIfVisible: true });
  };

  const handlePromptKeyDown = (event) => {
    if (event.key !== "Enter" || event.shiftKey) {
      return;
    }

    event.preventDefault();
    cancelRestoreState(activePick ? PICK_STATUS.READY : PICK_STATUS.IDLE);
    if (!isPickBusy) {
      handlePickSubmit();
    }
  };

  const askReelbotPageContext = useMemo(() => ({
    page: isFeedRoute && movieType === "now_playing" ? "now_playing" : "home",
    originalPrompt: originalPickPrompt || pickPrompt,
    currentPick: activePick ? { id: activePick.id, title: activePick.title } : null,
    alternateIds: visibleBackupPicks.map((movie) => movie.id).filter(Boolean),
    includeTheatrical,
    activeConstraints: { includeTheatrical },
    excludedMovieIds: [...swapHistoryExcludedIds, ...persistentExcludedIds],
    visibleMovieIds: displayedMovies.slice(0, 12).map((movie) => movie.id).filter(Boolean),
    activeFilters: { view: movieType, mood: selectedMood, runtime: "any", genre: "all" },
  }), [activePick, displayedMovies, includeTheatrical, isFeedRoute, movieType, originalPickPrompt, persistentExcludedIds, pickPrompt, selectedMood, swapHistoryExcludedIds, visibleBackupPicks]);
  useAskReelbotPageContext(askReelbotPageContext);

  const featuredCollectionSection = !isFeedRoute ? (
    <section className={`home-collections-section${featured.isOctober ? " home-collections-section--october" : ""}`} aria-labelledby="home-collections-title">
      <div className="section-header home-collections-head">
        <div>
          <h2 id="home-collections-title" className="section-title">{featured.heading}</h2>
          <p className="section-subtitle">{featured.description}</p>
        </div>
        <Link to="/collections" className="home-collections-view-all">View all collections <span aria-hidden="true">→</span></Link>
      </div>
      <div className="home-collections-grid">
        {featured.collections.map((collection) => <CollectionPreviewCard key={collection.slug} collection={collection} compact note={featured.notes[collection.slug]} />)}
      </div>
    </section>
  ) : null;

  const requestContext = (<PickRequestContext includeTheatrical={includeTheatrical} prompt={originalPickPrompt} disabled={isPickBusy} onReset={activePick ? handleStartFresh : undefined} onEdit={() => {
                  setPickPrompt(originalPickPrompt); setDraftIncludeTheatrical(includeTheatrical); setIsRequestEditing(true);
                  setFailedPickRequest(null); setPickError(null);
                  setPickStatus(activePick ? PICK_STATUS.READY : PICK_STATUS.IDLE);
                  window.requestAnimationFrame(() => {
                    document.getElementById("pick-for-me")?.scrollIntoView({ behavior: "smooth", block: "start" });
                    document.getElementById("pick-prompt-input")?.focus({ preventScroll: true });
                  });
                }} />);

  return (
    <div className={`browse-page home-page${isFeedRoute ? " feed-page" : ""}`}>
      {!isFeedRoute ? <section id="pick-for-me" className={`rb-intro${shouldRenderPickResultSection ? " rb-intro--has-pick" : ""}${shouldRenderPickResultSection && !isRequestEditing ? " rb-intro--request-sent" : ""}`} aria-labelledby="home-hero-title">
        <div className="rb-intro-copy">
          {shouldRenderPickResultSection && !isRequestEditing ? <h1 id="home-hero-title">What should I watch?</h1> : <HomeHeadline
            paused={isPickBusy}
            interactionVersion={headlineInteractionVersion}
            onSelect={(request) => {
              if (isPickBusy) return;
              cancelRestoreState(activePick ? PICK_STATUS.READY : PICK_STATUS.IDLE);
              setPickPrompt(request);
              setActivePromptSuggestion("");
              if (pickValidation) setPickValidation("");
              document.getElementById("pick-prompt-input")?.focus({ preventScroll: true });
            }}
          />}
          <p className="rb-intro-dek">{productCopy.intro}</p>
          {!activePick ? <WatchCheckIn /> : null}
          <div hidden={shouldRenderPickResultSection && !isRequestEditing} className={`rb-night-composer${isHeroInputFocused ? " is-focused" : ""}`}>
              <ReelbotPromptComposer
                multiline
                collapseSuggestionsOnMobile={!shouldRenderPickResultSection}
                inputId="pick-prompt-input"
                introText=""
                suggestions={visiblePromptSuggestions.slice(0, 4)}
                activeSuggestion={activePromptSuggestion}
                value={pickPrompt}
                onSuggestionSelect={(value) => {
                  setHeadlineInteractionVersion(version => version + 1);
                  cancelRestoreState(activePick ? PICK_STATUS.READY : PICK_STATUS.IDLE);
                  setPickPrompt(value);
                  setActivePromptSuggestion(value);
                  if (pickValidation) {
                    setPickValidation("");
                  }
                }}
                onInputChange={(value) => {
                  setHeadlineInteractionVersion(version => version + 1);
                  cancelRestoreState(activePick ? PICK_STATUS.READY : PICK_STATUS.IDLE);
                  setPickPrompt(value);
                  if (activePromptSuggestion && value.trim() !== activePromptSuggestion) {
                    setActivePromptSuggestion("");
                  }
                  if (pickValidation) {
                    setPickValidation("");
                  }
                }}
                onKeyDown={handlePromptKeyDown}
                onFocus={() => { setIsHeroInputFocused(true); trackProductEvent("prompt_started", { page: "home" }); }}
                onBlur={() => setIsHeroInputFocused(false)}
                placeholder={productCopy.placeholder}
                errorText={pickValidation}
              />
            <label className="rb-check"><input type="checkbox" checked={isRequestEditing ? draftIncludeTheatrical : includeTheatrical} onChange={(event) => (isRequestEditing ? setDraftIncludeTheatrical : setIncludeTheatrical)(event.target.checked)} disabled={isPickBusy} /><span>Include theater-only movies</span></label>
            <div className="rb-composer-actions">
              <button type="button" className="rb-button rb-button--primary" onClick={handlePickSubmit} disabled={isPickBusy}>
                {isPickLoading && lastPickMode === "prompt" ? "Finding your movie…" : "Find my movie"}<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6" /></svg>
              </button>
              <button type="button" className="rb-text-button" onClick={handleSurprisePick} disabled={isPickBusy}>{isPickLoading && lastPickMode === "surprise" ? "Finding a surprise…" : "Surprise me"}</button>
              {isRequestEditing ? <button type="button" className="rb-text-button" disabled={isPickBusy} onClick={() => { setIsRequestEditing(false); setPickPrompt(""); }}>Cancel edit</button> : null}
            </div>
          </div>
        </div>
        <aside className="rb-intro-films" aria-label="Popular movies">
          <div className="rb-film-strip">
            {heroPreviewMovies.map((movie) => <Link key={movie.id} to={getMoviePath(movie)} className="rb-film-strip-item" aria-label={`Open ${movie.title}`}>
              {movie.poster_path ? <img src={`https://image.tmdb.org/t/p/w342${movie.poster_path}`} alt={movie.title} width="342" height="513" decoding="async" /> : <ArtworkFallback />}
              <span>{movie.title}</span>
            </Link>)}
          </div>
          <div className="rb-intro-film-caption"><span>{heroPreviewLabel}</span><Link to="/browse">Explore the movies <span aria-hidden="true">→</span></Link></div>
        </aside>
      </section> : null}

      <div className="container browse-shell home-shell">
        {!isFeedRoute && shouldRenderPickResultSection ? (
        <section id="your-pick" ref={pickResultSectionRef} onClickCapture={capturePickReturn} className={`pick-result-section home-result-section${activePick ? " has-film-first-pick" : ""}`} aria-live="polite">
          <div id="pick-result" aria-hidden="true"></div>
          <div className="section-header section-header--compact section-header--stacked-mobile">
            <div>
                <h1 className="section-title">ReelBot’s pick</h1>
                {!activePick && requestContext}
            </div>
          </div>

          <PickResultPanel
            homePickEntryKey={location.key}
            panelStatus={pickStatus}
            loading={isPickLoading}
            error={pickStatus === PICK_STATUS.ERROR ? pickError : ""}
            rationale={resultRationale}
            summary={null}
            primaryMovie={activePick}
            sharePrompt={originalPickPrompt}
            backupMovies={visibleBackupPicks}
            vibeLabel={pickVibeLabel}
            emptyCopy="Nothing here yet. Tell ReelBot what you want to watch."
            emptyActionLabel="Get a pick"
            onEmptyAction={handleEmptyPickCta}
            fallbackTitle={shouldShowPickFallbackState ? pickFallbackTitle : ""}
            fallbackCopy={shouldShowPickFallbackState ? pickFallbackCopy : ""}
            fallbackActionLabel={shouldShowPickFallbackState ? "Try again" : ""}
            onFallbackAction={shouldShowPickFallbackState ? handleRetryPick : undefined}
            fallbackSecondaryActionLabel={shouldShowPickFallbackState ? "Browse movies" : ""}
            fallbackSecondaryActionPath={shouldShowPickFallbackState ? browseLibraryPath : ""}
            primaryActionLabel={activePick?.trailer ? "Watch trailer" : "View details"}
            onPrimaryAction={activePick ? () => {
              trackProductEvent(activePick.trailer ? "pick_trailer_clicked" : "pick_details_clicked", { movie_id: Number(activePick.id) });
              markFirstPickSummarySeen();
              if (activePick.trailer) {
                setIsPickTrailerOpen(true);
                return;
              }
              navigate(getMoviePath(activePick), { state: { ...getRecommendationMovieState(activePick), restorePickSession: true, homePickEntryKey: location.key } });
            } : undefined}
            showDetailLink={false}
            refreshLabel={isSwapLoading ? "Swapping…" : "Get another pick"}
            resetLabel="Start fresh"
            backupTitle="Also worth considering"
            backupCopy="More options for your request."
            onRefreshChoices={pickResult?.primary ? () => {
              markFirstPickSummarySeen();
              return handleRefreshPick();
            } : undefined}
            onResetChoices={activePick ? handleStartFresh : undefined}
            refreshDisabled={isPickBusy || refreshExhausted}
            resetDisabled={false}
            recoveryTitle={pickRecoveryTitle}
            recoveryMessage={pickRecoveryMessage}
            recoveryPlacement={failedPickRequest?.options?.isRefinement ? "refinement" : "primary"}
            recoveryActionLabel={failedPickRequest?.options?.isRefinement ? "Retry adjustment" : "Retry another pick"}
            onRecoveryAction={failedPickRequest ? () => requestPick(failedPickRequest.preferences, failedPickRequest.options) : undefined}
            refineActions={contextualRefineActions}
            onRefineAction={activePick ? handleInlineRefinement : undefined}
            refineStatusLabel={inlineRefineStatus}
            hasActiveSession={hasActivePickSession}
            showEmptyState={shouldShowEmptyPickState}
            showSessionPlaceholder={shouldShowPickSessionPlaceholder}
            showExpandedReasoning
            showCompanion
            requestContext={requestContext}
            comparison={activePick ? <PickContender
            current={pickResult}
            held={heldContender?.prompt === originalPickPrompt && heldContender?.includeTheatrical === includeTheatrical ? heldContender.pick : null}
            disabled={isPickBusy || isRequestEditing}
            onStay={() => {
              if (!isPickBusy && !isRequestEditing) closePickComparison();
            }}
            onReturn={() => {
              if (isPickBusy || isRequestEditing || !heldContender?.pick?.primary) return;
              const previous = pickResult;
              const next = heldContender.pick;
              setPickResult(next);
              setSwapQueue(buildSwapQueueFromPayload(next));
              setCandidatePoolIds(next.candidate_pool_ids || []);
              setRefinementState(next.resolved_refinement || null);
              setSwapHistory(history => [...history.filter(item => String(item?.primary?.id) !== String(previous?.primary?.id)), previous].slice(-10));
              setPickStatus(PICK_STATUS.READY);
              setPickError(null);
              setFailedPickRequest(null);
              closePickComparison();
            }}
          /> : null}
            tasteActionProps={{
              showSeenAction: false,
              showSkipAction: false,
              showVibeAction: false,
              saveLabel: "Save",
              savedLabel: "Saved",
              onInteraction: markFirstPickSummarySeen,
            }}
            hideRefreshCta={refreshExhausted}
            refreshExhaustionMessage={candidatePoolExhausted ? "" : refreshExhaustionMessage}
          />
          {isSessionHomepageUser && activePick ? (
            <div className="session-save-nudge">
              <p className="session-save-nudge-copy">Save your picks across devices</p>
              <button type="button" className="reelbot-inline-button" onClick={() => openAuthPrompt("session_home_inline")}>
                Create account
              </button>
            </div>
          ) : null}

        </section>
        ) : null}

        {featured.isOctober ? featuredCollectionSection : null}

        <section id="movie-grid" className="home-browse-section">
          <div className="section-header section-header--compact section-header--stacked-mobile">
            <div>
              {isFeedRoute ? <h1 className="section-title feed-title">{heading}</h1> : <h2 className="section-title">Browse movies</h2>}
            </div>
          </div>

          <div className="tabs browse-tabs browse-tabs--secondary">
            {VIEW_OPTIONS.map((option) => (
              <button key={option.id} aria-pressed={movieType === option.id} className={movieType === option.id ? "active" : ""} onClick={() => handleViewChange(option.id)}>
                {option.label}
              </button>
            ))}
          </div>

          {isFeedRoute ? <div className="mood-rail mood-rail--secondary mood-rail--grid" aria-label="Filter poster grid by mood">
            {MOOD_FILTERS.map((filter) => (
              <button
                key={filter.id}
                type="button"
                className={`mood-rail-chip${selectedMood === filter.id ? " is-active" : ""}`}
                onClick={() => handleExploreMoodChange(filter.id)}
                title={filter.hint}
                aria-pressed={selectedMood === filter.id}
              >
                <span className="mood-rail-chip-label">{filter.label}</span>
              </button>
            ))}
          </div> : null}
        {error && !hasVisibleFeedContent ? <p className="error-message">{error}</p> : null}

        {!error || hasVisibleFeedContent ? (
          <>
            <div className="movie-list home-poster-grid">
              {shouldShowFeedSkeletons ? (
                Array.from({ length: isCompactHeroPreview ? 6 : HOMEPAGE_BASE_DISPLAY_COUNT }).map((_, index) => (
                  <article key={`feed-skeleton-${index}`} className="movie-card home-movie-card home-movie-card--skeleton" aria-hidden="true">
                    <div className="home-movie-card-link">
                      <div className="home-movie-card-poster-shell home-feed-skeleton-block home-feed-skeleton-poster">
                        <span className="home-movie-card-label home-feed-skeleton-line home-feed-skeleton-line--chip"></span>
                        <span className="home-movie-card-overlay" aria-hidden="true"></span>
                      </div>

                      <div className="movie-card-content">
                        <div className="movie-card-meta">
                          <span className="movie-card-chip home-feed-skeleton-line home-feed-skeleton-line--chip"></span>
                          <span className="movie-card-chip home-feed-skeleton-line home-feed-skeleton-line--chip"></span>
                        </div>

                        <div className="home-feed-skeleton-line home-feed-skeleton-line--title"></div>
                        <div className="home-feed-skeleton-line home-feed-skeleton-line--date"></div>
                      </div>
                    </div>
                  </article>
                ))
              ) : displayedMovies.length > 0 ? (
                displayedMovies.slice(0, isFeedRoute ? displayedMovies.length : isCompactHeroPreview ? 6 : HOMEPAGE_BASE_DISPLAY_COUNT).map((movie) => (
                  <article key={movie.id} className="movie-card home-movie-card">
                    <Link to={getMoviePath(movie)} className="home-movie-card-link" aria-label={`Open ${movie.title}`}>
                      <div className="home-movie-card-poster-shell">
                        <span className="home-movie-card-label">{getHomepageCardLabel(movie, movieType)}</span>
                        {movie.poster_path ? (
                          <img
                            src={`https://image.tmdb.org/t/p/w185${movie.poster_path}`}
                            alt={movie.title}
                            className="movie-poster"
                            width="300"
                            height="450"
                            loading="lazy"
                            decoding="async"
                          />
                        ) : (
                          <ArtworkFallback className="no-poster" />
                        )}
                        <span className="home-movie-card-overlay" aria-hidden="true"></span>
                      </div>

                      <div className="movie-card-content">
                        <MovieCardMeta movie={movie}>
                          {shouldShowAvailabilityChip(getAvailabilityStatus(movie)) ? (
                            <span className="movie-card-chip movie-card-chip--availability">{getAvailabilityStatus(movie).label}</span>
                          ) : null}
                          {seenMovieIds.has(movie.id) ? (
                            <span className="movie-card-chip movie-card-chip--seen">Seen before</span>
                          ) : null}
                        </MovieCardMeta>

                        <h3 className="movie-card-title">{movie.title}</h3>
                        {movie.release_date > new Date().toISOString().slice(0, 10) ? <p className="movie-card-date">{formatMovieDate(movie.release_date)}</p> : null}
                      </div>
                    </Link>
                  </article>
                ))
              ) : (
                <div className="empty-state feed-empty-state">
                  <span className="status-glyph" aria-hidden="true"></span>
                  <span>{selectedMood === "all" ? "Nothing is landing in this feed right now." : "Nothing in this feed fits that mood right now."}</span>
                  <Link to={browseLibraryResultsPath} className="card-link">
                    Browse Movies
                  </Link>
                </div>
              )}
            </div>

            {selectedMood !== "all" && displayedMovies.length > 0 && displayedMovies.length < HOMEPAGE_BASE_DISPLAY_COUNT ? (
              <div className="feed-followup-card">
                <div>
                  <div className="detail-description-label">Want more {selectedMoodConfig.label.toLowerCase()} picks?</div>
                  <p className="detail-secondary-text">
                    This homepage feed is just a slice of the lineup. Browse Library goes wider when you want more options.
                  </p>
                </div>
                <Link to={browseLibraryResultsPath} className="card-link">
                  Browse Movies
                </Link>
              </div>
            ) : null}
          </>
        ) : null}

        {isFeedRoute && totalPages > 1 ? (
          <div className="pagination browse-pagination">
            {currentPage > 1 ? <Link rel="prev" to={`${getFeedPath(movieType)}${currentPage > 2 ? `?page=${currentPage - 1}` : ""}`}>← Previous</Link> : <span aria-disabled="true">← Previous</span>}
            <span>Page {currentPage} of {totalPages}</span>
            {currentPage < totalPages ? <Link rel="next" to={`${getFeedPath(movieType)}?page=${currentPage + 1}`}>Next →</Link> : null}
          </div>
        ) : null}
        </section>

        {!featured.isOctober ? featuredCollectionSection : null}

        {!isFeedRoute ? <section className="home-magic-section" aria-labelledby="home-magic-title">
          <div className="home-magic-intro">
            <h2 id="home-magic-title" className="home-magic-title">Tell ReelBot the part you can't put into a filter.</h2>
            <p>Just say what you're looking for.</p>
          </div>
          <div className="home-magic-grid">
            {MAGIC_PROMPT_CARDS.map((card, index) => (
              <article key={card.title} className={`home-magic-card${index === 0 ? " home-magic-card--wide" : ""}`}>
                <div
                  className="home-magic-card-art"
                  style={{ backgroundImage: `url("https://image.tmdb.org/t/p/w342${card.posterPath}")` }}
                  role="img"
                  aria-label={card.title}
                ></div>
                <div className="home-magic-card-copy">
                  <span className="home-magic-prompt">{card.prompt}</span>
                  <p>{card.note}</p>
                </div>
              </article>
            ))}
          </div>
          <button
            type="button"
            className="home-magic-cta"
            onClick={() => {
              scrollToSection("pick-for-me");
              focusPickPromptComposer();
            }}
          >
            Try it with your own request <span aria-hidden="true">→</span>
          </button>
        </section> : null}

        {!isFeedRoute && <MovieNewsHome />}

      </div>

      <TrailerModal
        isOpen={isPickTrailerOpen}
        video={activePick?.trailer || null}
        movieTitle={activePick?.title || ""}
        onClose={() => setIsPickTrailerOpen(false)}
      />

    </div>
  );
}

export default Home;
