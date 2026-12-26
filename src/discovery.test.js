import { formatMovieDate, getMoviePath, getPersonPath, getRecommendationMovieState, isActiveRecommendationMovieVisit, hasUsefulAskContext } from "./discovery";

test("contextual help waits for loaded movie or a nonempty film selection", () => {
  expect(hasUsefulAskContext(null)).toBe(false);
  expect(hasUsefulAskContext({ page: "person", visibleMovieIds: [] })).toBe(false);
  expect(hasUsefulAskContext({ page: "person", visibleMovieIds: [1] })).toBe(true);
  expect(hasUsefulAskContext({ page: "movie_detail", movieId: 1 })).toBe(true);
});

test("builds human-readable movie routes with a collision-reducing year", () => {
  expect(getMoviePath({ id: 679, title: "Aliens", release_date: "1986-07-18" })).toBe("/movies/aliens-1986");
});

test("builds human-readable people routes", () => {
  expect(getPersonPath({ id: 2710, name: "James Cameron" })).toBe("/people/james-cameron");
});

test("ties recommendation navigation state to the intended movie", () => {
  const state = getRecommendationMovieState({ id: 679, title: "Aliens" });
  expect(isActiveRecommendationMovieVisit(state, 679)).toBe(true);
  expect(isActiveRecommendationMovieVisit(state, 238)).toBe(false);
  expect(isActiveRecommendationMovieVisit(null, 679)).toBe(false);
});

test("exact numeric people paths preserve credit identity without trusting unrelated paths", () => {
  expect(getPersonPath({ id: 2710, name: "James Cameron", canonical_path: "/person/2710" })).toBe("/person/2710");
  expect(getPersonPath({ id: 2710, name: "James Cameron", canonical_path: "/person/10205" })).toBe("/people/james-cameron");
  expect(getPersonPath({ id: 2710, name: "James Cameron", canonical_path: "https://example.com/person/2710" })).toBe("/people/james-cameron");
});


test("preserves January 1 calendar years and undated numeric routes", () => {
  expect(getMoviePath({ id: 1, title: "January Test", release_date: "2026-01-01" })).toBe("/movies/january-test-2026");
  expect(formatMovieDate("2026-01-01")).toBe("Jan 1, 2026");
  expect(formatMovieDate("bad", "TBA")).toBe("TBA");
  expect(getMoviePath({ id: 1, title: "Undated Film" })).toMatch(/\/1(?:\/|$)/);
});
