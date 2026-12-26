import { fetchMoviePageSnapshot, readMoviePageSnapshot } from "./moviePageSnapshot";

const path = "/movies/rope-1948";
const origin = window.location.origin;
const info = {
  "@type": "Movie", url: origin + path, name: "Rope",
  description: "A dinner party.", datePublished: "1948-02-18", duration: "PT1H21M",
  contentRating: "PG", genre: ["Thriller"], director: { name: "Alfred Hitchcock" },
  actor: [{ name: "James Stewart" }], offers: [{ price: 0 }],
};
const markup = (data = info) => '<script type="application/ld+json" data-reelbot-schema="1">' + JSON.stringify(data) + '</script>';
const parse = (data) => readMoviePageSnapshot(new DOMParser().parseFromString(markup(data), "text/html"), origin, path);

test("reads only movie basics for the same public route", () => {
  expect(parse(info)).toEqual({
    title: "Rope", description: "A dinner party.", facts: ["1948", "81 min", "PG", "Thriller"],
    director: "Alfred Hitchcock", cast: ["James Stewart"],
  });
});

test.each([
  { ...info, url: origin + "/movies/rope-1999" },
  { ...info, url: "https://example.com" + path },
  { ...info, url: origin + path + "?pick=sample" },
  { ...info, "@type": "BreadcrumbList" },
  { ...info, name: "" },
])("rejects unrelated or unsupported metadata %#", (data) => {
  expect(parse(data)).toBeNull();
});

test("reads a same-origin HTML response without following redirects; cancellation and non-HTML are neutral", async () => {
  const original = global.fetch;
  global.fetch = jest.fn().mockResolvedValue({ ok: true, headers: new Headers({ "content-type": "text/html" }), text: async () => markup() });
  try {
    await expect(fetchMoviePageSnapshot(path)).resolves.toEqual(parse(info));
    expect(global.fetch).toHaveBeenCalledWith(path, expect.objectContaining({ credentials: "omit", redirect: "error" }));
    const cancelled = new AbortController();
    cancelled.abort();
    await expect(fetchMoviePageSnapshot(path, cancelled.signal)).resolves.toBeNull();
    expect(global.fetch).toHaveBeenCalledTimes(1);
    global.fetch.mockResolvedValue({ ok: true, headers: new Headers({ "content-type": "application/json" }) });
    await expect(fetchMoviePageSnapshot(path)).resolves.toBeNull();
  } finally {
    global.fetch = original;
  }
});

test.each([339, "339", 0, -339, Number.MAX_SAFE_INTEGER + 1])("accepts only a positive integer TMDB identifier: %s", (value) => {
  const movie = parse({ ...info, identifier: { "@type": "PropertyValue", propertyID: "TMDB", value } });
  expect(movie.movieId).toBe(value === 339 ? 339 : undefined);
});

test("an unrelated ID scheme cannot produce a viewing-options destination", () => {
  const movie = parse({ ...info, identifier: { "@type": "PropertyValue", propertyID: "Other", value: 339 } });
  expect(movie.movieId).toBeUndefined();
});

test("undated numeric metadata requires the exact verified ID as well as the route", () => {
  const numericPath="/movies/1772811/seeker";
  const data={...info,name:"Seeker",url:origin+numericPath,datePublished:"",
    identifier:{"@type":"PropertyValue",propertyID:"TMDB",value:1772811}};
  const read=(item)=>readMoviePageSnapshot(new DOMParser().parseFromString(markup(item),"text/html"),origin,numericPath);
  expect(read(data)).toMatchObject({title:"Seeker",movieId:1772811});
  expect(read({...data,identifier:{...data.identifier,value:42}})).toBeNull();
  expect(read({...data,identifier:undefined})).toBeNull();
});
