import { isPlainPickLinkClick } from "../homePickReturn";
import ArtworkFallback from "./ArtworkFallback";
import EditorialBackdrop, { getEditorialBackdrop } from "./EditorialBackdrop";
import PickViewingOptions from "./PickViewingOptions";
import PickCompanion from "./PickCompanion";
import SharePick from "./SharePick";
import MovieCopy from "./MovieCopy";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { trackProductEvent } from "../analytics";
import { Link } from "react-router-dom";
import TasteActionBar from "./TasteActionBar";
import ProviderBadgeRow from "./ProviderBadgeRow";
import useWatchProviderBadges from "../hooks/useWatchProviderBadges";
import { getMoviePath, getRecommendationMovieState, getReleaseYear } from "../discovery";
import { getBackupCardMeta } from "../recommendationInsights";
import { REELBOT_LOADING_QUOTES } from "../reelbotLoadingQuotes";

const getAvailabilityStatus = (movie, providerEntry) =>
  movie?.availability_status || providerEntry?.availability_status || null;

const shouldShowAvailabilityChip = (status) => Boolean(status?.theater_only && status?.label);

function PickResultPanel({
  id,
  homePickEntryKey,
  panelStatus = "idle",
  loading,
  error,
  rationale,
  primaryMovie,
  backupMovies = [],
  vibeLabel = "",
  emptyTitle,
  emptyCopy,
  emptyActionLabel,
  onEmptyAction,
  fallbackTitle,
  fallbackCopy,
  fallbackActionLabel,
  onFallbackAction,
  fallbackSecondaryActionLabel,
  fallbackSecondaryActionPath,
  primaryActionLabel = "",
  onPrimaryAction,
  showDetailLink = true,
  detailActionLabel = "View Details",
  refreshLabel = "Swap Pick",
  resetLabel = "Start fresh",
  backupTitle = "Similar picks, different vibes",
  backupCopy = "",
  onRefreshChoices,
  onResetChoices,
  refreshDisabled = false,
  resetDisabled = false,
  hideRefreshCta = false,
  refreshExhaustionMessage = "",
  recoveryTitle = "",
  recoveryMessage = "",
  recoveryActionLabel = "Try again",
  recoveryPlacement = "primary",
  onRecoveryAction,
  refineActions = [],
  onRefineAction,
  hasActiveSession = false,
  showEmptyState = true,
  showSessionPlaceholder = false,
  refineStatusLabel = "",
  showCompanion = false,
  requestContext = null,
  comparison = null,
  sharePrompt = "",
  tasteActionProps = {},
  loadingCopy = "",
}) {
  const loaderCopy = loadingCopy || "Finding your pick…";
  const [loadingQuoteIndex, setLoadingQuoteIndex] = useState(() => Math.floor(Math.random() * REELBOT_LOADING_QUOTES.length));
  useEffect(() => {
    if (!loading) return undefined;
    const intervalId = window.setInterval(() => {
      setLoadingQuoteIndex((currentIndex) => (currentIndex + 1) % REELBOT_LOADING_QUOTES.length);
    }, 3600);
    return () => window.clearInterval(intervalId);
  }, [loading]);
  const loadingQuote = REELBOT_LOADING_QUOTES[loadingQuoteIndex];
  const visibleBackupMovies = useMemo(
    () => (Array.isArray(backupMovies) ? backupMovies.slice(0, 3) : []),
    [backupMovies]
  );
  const providerMap = useWatchProviderBadges(
    useMemo(() => [primaryMovie?.id, ...visibleBackupMovies.map((movie) => movie.id)].filter(Boolean), [primaryMovie, visibleBackupMovies])
  );
  const reelbotPickLinkState = (movie) => ({ ...getRecommendationMovieState(movie), restorePickSession: true, ...(homePickEntryKey ? { homePickEntryKey } : {}) });
  const hasPrimaryMovie = Boolean(primaryMovie);
  const isActivePickLoading = hasPrimaryMovie && (loading || panelStatus === "loading_swap");
  const shouldShowStandaloneLoading = loading && !hasPrimaryMovie;
  const shouldShowFallbackState = !hasPrimaryMovie && (panelStatus === "exhausted" || panelStatus === "error");
  const shouldShowInlineRecovery = hasPrimaryMovie && !isActivePickLoading && Boolean(recoveryTitle || recoveryMessage);
  const recoveryRef = useRef(null);
  useEffect(() => {
    if (shouldShowInlineRecovery && (panelStatus === "error" || panelStatus === "exhausted")) {
      const frame = window.requestAnimationFrame(() => {
        recoveryRef.current?.focus({ preventScroll: true });
        recoveryRef.current?.scrollIntoView({ behavior: "auto", block: "center" });
      });
      return () => window.cancelAnimationFrame(frame);
    }
  }, [panelStatus, shouldShowInlineRecovery]);
  const availableRefineActions = Array.isArray(refineActions) ? refineActions.filter((action) => action?.id && action?.label) : [];
  const primaryAvailabilityStatus = getAvailabilityStatus(primaryMovie, providerMap[primaryMovie?.id]);
  const primaryProviderEntry = providerMap[primaryMovie?.id];
  const primaryBackdrop = showCompanion ? getEditorialBackdrop(primaryMovie?.backdrop_path) || getEditorialBackdrop(primaryProviderEntry?.backdrop_path) : "";
  const bestFitLabel = rationale?.fitLabel || "Best fit";
  useEffect(() => { if (primaryMovie?.id && !loading) trackProductEvent("pick_presented", { movie_id: Number(primaryMovie.id) }); }, [primaryMovie?.id, loading]);

  const recoveryContent = shouldShowInlineRecovery ? (
                    <div className="pick-session-recovery" ref={recoveryRef} tabIndex={-1} role={panelStatus === "error" ? "alert" : "status"}>
                      {recoveryTitle ? <p className="pick-session-recovery-title">{recoveryTitle}</p> : null}
                      {recoveryMessage ? <p className="pick-session-recovery-copy">{recoveryMessage}</p> : null}
                      {onRecoveryAction ? <button type="button" className="reelbot-inline-button pick-recovery-retry" onClick={onRecoveryAction} disabled={isActivePickLoading}>{recoveryActionLabel}</button> : null}
                    </div>
                  ) : null;

  return (
    <div id={id} aria-busy={loading || undefined} className={`pick-result-stage${showCompanion ? " pick-result-stage--shareable picker-editorial" : ""}${primaryMovie ? " is-live" : ""}${isActivePickLoading ? " is-updating" : ""}${!primaryMovie && !loading ? " pick-result-stage--empty" : ""}`}>
      {error && !shouldShowFallbackState && !shouldShowInlineRecovery ? <p className="error-message" role="status">{error}</p> : null}

      {!error && shouldShowStandaloneLoading ? (
        <div className="reelbot-loading-state" role="status">
          <span className="reelbot-loading-dot" aria-hidden="true"></span>
          <div className="reelbot-loading-copy">
            <p className="reelbot-loading-title"><span>{loaderCopy}</span></p>
            {loadingQuote ? <p className="reelbot-loading-quote"><q>{loadingQuote.quote}</q><span>{loadingQuote.movie}</span></p> : null}
          </div>
        </div>
      ) : null}

      {hasPrimaryMovie ? (
        <>
          {isActivePickLoading ? (
            <div className="reelbot-loading-state pick-active-loading-state" role="status" aria-live="polite">
              <span className="reelbot-loading-dot" aria-hidden="true"></span>
              <div className="reelbot-loading-copy">
                <p className="reelbot-loading-title"><span>{String(refineStatusLabel || loaderCopy).replace(/[.…]+$/u, "")}</span><span className="reelbot-loading-ellipsis" aria-hidden="true"><span>.</span><span>.</span><span>.</span></span></p>
              </div>
            </div>
          ) : null}
          <article className={`pick-primary-card pick-primary-card--hero${primaryBackdrop ? " pick-primary-card--editorial" : ""}${showCompanion ? " film-first-decision" : ""}`} key={primaryMovie.id}>
            {primaryBackdrop && <EditorialBackdrop key={primaryBackdrop} path={primaryBackdrop} />}
            <Link to={getMoviePath(primaryMovie)} state={reelbotPickLinkState(primaryMovie)} className="pick-primary-poster-link">
              {primaryMovie.poster_path ? (
                <img
                  src={`https://image.tmdb.org/t/p/w300${primaryMovie.poster_path}`}
                  alt={primaryMovie.title}
                  className="pick-primary-poster"
                />
              ) : (
                <ArtworkFallback className="pick-primary-poster pick-primary-poster--placeholder" />
              )}
            </Link>
            <div className="pick-primary-content">
              <div className="pick-primary-heading">
              {showCompanion && <p className="film-first-eyebrow"><span aria-hidden="true" />ReelBot’s pick</p>}
              <h3 className="pick-primary-title">
                <Link to={getMoviePath(primaryMovie)} state={reelbotPickLinkState(primaryMovie)} className="movie-title-link">
                  {primaryMovie.title}
                </Link>
              </h3>
              <div className="movie-card-meta">
                <span className="movie-card-chip">{getReleaseYear(primaryMovie.release_date)}</span>
                {primaryMovie.runtime ? <span className="movie-card-chip">{primaryMovie.runtime} min</span> : null}
                {primaryMovie.vote_average ? <span className="movie-card-chip">TMDB {primaryMovie.vote_average.toFixed(1)}</span> : null}
                {shouldShowAvailabilityChip(primaryAvailabilityStatus) ? (
                  <span className="movie-card-chip movie-card-chip--availability">{primaryAvailabilityStatus.label}</span>
                ) : null}
                {primaryMovie.seen ? (
                  <span className="movie-card-chip movie-card-chip--seen">Seen before</span>
                ) : null}
              </div>
              </div>
              <div className="pick-primary-fit-row">
                {(!showCompanion || (rationale?.fitLabel && rationale.fitLabel !== "Best fit")) && <span className="pick-primary-fit-label">{bestFitLabel}</span>}
                {rationale?.summaryLine ? <p className="pick-primary-hook"><MovieCopy titles={[primaryMovie.title]}>{rationale.summaryLine}</MovieCopy></p> : null}
              </div>


              <div className="pick-result-actions-block">
                <div className="pick-primary-actions">
                  {showCompanion ? <div className="film-first-controls">
                    <PickViewingOptions movie={primaryMovie} availability={primaryProviderEntry?.watch_providers} />
                    {onRefreshChoices && !hideRefreshCta ? (
                      <button type="button" className="reelbot-inline-button pick-primary-secondary-action pick-result-refresh" onClick={onRefreshChoices} disabled={refreshDisabled} title="Another movie for the same request">
                        {refreshLabel}
                      </button>
                    ) : null}
                    <TasteActionBar movie={primaryMovie} compact showSaveIcon iconOnlySave className="film-first-save" disabled={refreshDisabled} showSeenAction={false} showSkipAction={false} showVibeAction={false} />
                  </div> : <div className="pick-primary-action-row pick-primary-action-row--primary">
                    {primaryActionLabel && onPrimaryAction && !showCompanion ? (
                      <button type="button" className="reelbot-inline-button reelbot-inline-button--solid pick-primary-main-action" onClick={onPrimaryAction}>
                        {primaryActionLabel}
                      </button>
                    ) : null}
                    {onRefreshChoices && !hideRefreshCta ? (
                      <button type="button" className="reelbot-inline-button pick-primary-secondary-action pick-result-refresh" onClick={onRefreshChoices} disabled={refreshDisabled} title="Another movie for the same request">
                        {refreshLabel}
                      </button>
                    ) : null}
                    {!showCompanion ? <TasteActionBar
                      movie={primaryMovie}
                      vibeLabel={vibeLabel}
                      compact
                      className="pick-taste-actions pick-taste-actions--inline"
                      showVibeAction={false}
                      {...tasteActionProps}
                      buttonClassName="pick-primary-secondary-action"
                    /> : null}
                    {onResetChoices && !showCompanion ? (
                      <button
                        type="button"
                        className="reelbot-inline-button reelbot-inline-button--secondary pick-primary-secondary-action pick-result-reset"
                        onClick={onResetChoices}
                        disabled={resetDisabled}
                      >
                        {resetLabel}
                      </button>
                    ) : null}
                  </div>}
                  {recoveryPlacement !== "refinement" || !showCompanion ? recoveryContent : null}
                  {refreshExhaustionMessage ? (
                    <p className="pick-refresh-hint">{refreshExhaustionMessage}</p>
                  ) : null}
                  {!showCompanion && showDetailLink ? (
                    <div className="pick-primary-action-row pick-primary-action-row--detail">
                      <Link to={getMoviePath(primaryMovie)} state={reelbotPickLinkState(primaryMovie)} className="pick-primary-detail-link">
                        {detailActionLabel}
                      </Link>
                    </div>
                  ) : null}
                  {rationale?.tasteCue ? <p className="pick-taste-cue detail-secondary-text">{rationale.tasteCue}</p> : null}
                  {!showCompanion && availableRefineActions.length && onRefineAction ? (
                  <div className="pick-refine-panel">
                      <div className="pick-refine-label">Refine this</div>
                      <div className="pick-refine-grid">
                        {availableRefineActions.map((action) => (
                          <button
                            key={action.id}
                            type="button"
                            className="reelbot-inline-button pick-refine-button"
                            onClick={() => onRefineAction(action)}
                            disabled={refreshDisabled}
                          >
                            {action.label}
                          </button>
                        ))}
                      </div>

                    </div>
                  ) : null}
                </div>
              </div>
              <ProviderBadgeRow badges={primaryProviderEntry?.provider_badges} compact />
              {showCompanion ? <div className="pick-movie-utilities">
<Link to={getMoviePath(primaryMovie)} state={reelbotPickLinkState(primaryMovie)} className="film-first-quiet-link" onClick={event => { if (isPlainPickLinkClick(event) && primaryActionLabel === "View details" && onPrimaryAction) { event.preventDefault(); onPrimaryAction(); } else trackProductEvent("pick_details_clicked", { movie_id: Number(primaryMovie.id) }); }}>Full details <span aria-hidden="true">→</span></Link>
                {primaryActionLabel === "Watch trailer" && onPrimaryAction ? <button className="pick-share-trigger" type="button" onClick={onPrimaryAction}>Watch trailer</button> : null}
                <SharePick movie={primaryMovie} why={rationale?.summaryLine || rationale?.decisionSentence || primaryMovie.reason || ''} prompt={sharePrompt} disabled={refreshDisabled} />
              </div> : null}

            </div>
          </article>

          {showCompanion && requestContext ? <div className="film-first-request-tools">{requestContext}</div> : null}
          {showCompanion ? <PickCompanion recovery={recoveryPlacement === "refinement" ? recoveryContent : null} movie={primaryMovie} alternatives={visibleBackupMovies} refineActions={availableRefineActions} onRefine={onRefineAction} disabled={refreshDisabled} /> : null}


          {comparison}
          {visibleBackupMovies.length ? (
            <section className="pick-backups-block">
              <div className="pick-backups-head">
                <div>
                  <h3 className="pick-backups-title">{backupTitle}</h3>
                  {backupCopy ? <p className="pick-backups-copy">{backupCopy}</p> : null}
                </div>
              </div>

              <div className="pick-backup-strip">
                {visibleBackupMovies.map((movie, index) => {
                  const backupMeta = getBackupCardMeta(movie, index);
                  const availabilityStatus = getAvailabilityStatus(movie, providerMap[movie.id]);

                  return (
                    <article key={movie.id} className="pick-backup-card">
                      <Link to={getMoviePath(movie)} state={reelbotPickLinkState(movie)} className="pick-backup-poster-link" aria-label={`Open ${movie.title}`} onClick={() => trackProductEvent("alternate_clicked", { movie_id: Number(movie.id), alternate_index: index })}>
                        {movie.poster_path ? (
                          <img
                            src={`https://image.tmdb.org/t/p/w300${movie.poster_path}`}
                            alt={movie.title}
                            className="pick-backup-poster"
                          />
                        ) : (
                          <ArtworkFallback className="pick-backup-poster pick-backup-poster--placeholder" />
                        )}
                      </Link>
                      <div className="pick-backup-meta">
                        <h4 className="pick-backup-title">
                          <Link to={getMoviePath(movie)} state={reelbotPickLinkState(movie)} className="movie-title-link">
                            {movie.title}
                          </Link>
                        </h4>
                        {showCompanion ? <div className="picker-alternative-facts"><span>{getReleaseYear(movie.release_date)}</span>{movie.runtime ? <span>{movie.runtime} min</span> : null}</div> : null}
                        {movie.seen ? (
                          <div className="pick-backup-status">
                            <span className="movie-card-chip movie-card-chip--seen">Seen before</span>
                          </div>
                        ) : null}
                        {shouldShowAvailabilityChip(availabilityStatus) ? (
                          <div className="pick-backup-status">
                            <span className="movie-card-chip movie-card-chip--availability">{availabilityStatus.label}</span>
                          </div>
                        ) : null}
                        {backupMeta.shortLine ? <p className="pick-backup-reason detail-secondary-text"><MovieCopy titles={[movie.title, primaryMovie.title]}>{backupMeta.shortLine}</MovieCopy></p> : null}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ) : null}
        </>
      ) : null}

      {!error && !shouldShowStandaloneLoading && !primaryMovie && showSessionPlaceholder ? (
        <div className="reelbot-loading-state pick-session-placeholder" role="status">
          <span className="reelbot-loading-dot" aria-hidden="true"></span>
          <div className="reelbot-loading-copy">
            <p className="reelbot-loading-title">Restoring your pick…</p>
            <p className="detail-secondary-text reelbot-placeholder-copy">
              Your active ReelBot session is still here.
            </p>
          </div>
        </div>
      ) : null}

      {!error && !loading && !primaryMovie && !hasActiveSession && showEmptyState ? (
        <div className="pick-empty-state pick-empty-state--result">
          {emptyTitle ? <h3 className="pick-empty-title">{emptyTitle}</h3> : null}
          <p className="pick-result-copy detail-secondary-text">{emptyCopy}</p>
          {onEmptyAction && emptyActionLabel ? (
            <div className="pick-empty-actions">
              <button type="button" className="reelbot-inline-button reelbot-inline-button--solid" onClick={onEmptyAction}>
                {emptyActionLabel}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {!loading && shouldShowFallbackState ? (
        <div className="pick-empty-state pick-empty-state--result pick-empty-state-soft">
          {fallbackTitle ? <h3 className="pick-empty-title">{fallbackTitle}</h3> : null}
          {error || fallbackCopy ? <p className="pick-result-copy detail-secondary-text" role={error ? "status" : undefined}>{error || fallbackCopy}</p> : null}
          <div className="pick-empty-actions">
            {onFallbackAction && fallbackActionLabel ? (
              <button type="button" className="reelbot-inline-button reelbot-inline-button--solid" onClick={onFallbackAction}>
                {fallbackActionLabel}
              </button>
            ) : null}
            {fallbackSecondaryActionLabel && fallbackSecondaryActionPath ? (
              <Link to={fallbackSecondaryActionPath} className="reelbot-inline-button">
                {fallbackSecondaryActionLabel}
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default PickResultPanel;
