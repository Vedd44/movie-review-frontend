import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, Link, useLocation, useNavigate } from "react-router-dom";
import axios from "axios";
import PersonDetails from "./PersonDetails";
import { buildFilmographyMovieHandoff } from "./services/filmographyMovieHandoff";
import MovieDetails from "./MovieDetails";
import { useAuth } from "./context/AuthContext";
import useTasteProfile from "./hooks/useTasteProfile";
import { fetchWatchmodeAvailability } from "./services/watchmodeService";
import * as moviePageSnapshot from "./services/moviePageSnapshot";

jest.mock("axios");
jest.mock("./context/AuthContext", () => ({ useAuth: jest.fn(() => ({ user: null })) }));
jest.mock("./services/watchmodeService");
jest.mock("./hooks/useTasteProfile");

const movie = {
  id: 679,
  title: "Aliens",
  description: "Ripley returns to face the alien threat.",
  release_date: "1986-07-18",
  release_year: 1986,
  runtime: 137,
  status: "Released",
  director: "James Cameron",
  director_credit: { id: 2710, name: "James Cameron", profile_path: "/james.jpg" },
  top_cast: ["Sigourney Weaver"],
  top_cast_credits: [{ id: 10205, name: "Sigourney Weaver", character: "Ripley", profile_path: null }],
  genre_names: ["Action", "Science Fiction"],
  content_signals: { peril: 0.82, scariness: 0.6, stimulation_level: 0.53, emotional_intensity: 0.48 },
  audience_signals: { kid_friendliness: 0, consensus_friendliness: 0.28 },
  rating: 8.0,
  poster_path: "/aliens.jpg",
  trailer: { key: "aliens-trailer", name: "Aliens trailer" },
  watch_providers: {
    region: "US",
    link: "https://www.themoviedb.org/movie/679-aliens/watch?locale=US",
    subscription: [{ id: 8, name: "Netflix", logo_path: "/netflix.jpg" }],
    rent: [],
    buy: [],
  },
  review_highlights: {},
  similar: [{ id: 2787, title: "Pitch Black", release_date: "2000-02-18", poster_path: "/pitch-black.jpg" }],
};

const LocationProbe = () => <div data-testid="location">{useLocation().pathname}</div>;

const generatedTake = {
  assessment: "A pressure-cooker action film that keeps tactical competence and mounting dread in the same frame.",
  good_fit_if: "You want tense, muscular science fiction that rewards full attention.",
  maybe_not_if: "You need a calm, low-threat watch or something suitable for young children.",
};

beforeEach(() => {
  jest.clearAllMocks();
  useAuth.mockReturnValue({ user: null });
  window.localStorage.clear();
  fetchWatchmodeAvailability.mockResolvedValue(null);
  axios.get.mockImplementation((url) => Promise.resolve(
    String(url).includes("/reelbot-take") ? { data: { take: generatedTake } } : { data: movie }
  ));
  useTasteProfile.mockReturnValue({
    profile: { skipped: [] },
    actions: { addRecentMovie: jest.fn().mockResolvedValue(), recordDetailView: jest.fn().mockResolvedValue() },
    getRecommendationContextForMovie: jest.fn(() => null),
    getMovieState: jest.fn(() => ({ inWatchlist: false, seen: false, skipped: false, likedVibe: false })),
    isCloudSyncing: false,
  });
});


const flush = async () => { for (let i=0;i<12;i++) await Promise.resolve(); };
afterEach(() => jest.useRealTimers());
test('healthy collection state and back navigation perform one detail request per route without an effect loop', async()=>{
 const other={...movie,id:2787,title:'Pitch Black',release_date:'2000-02-18',release_year:2000};
 axios.get.mockImplementation(url => Promise.resolve(String(url).includes('/reelbot-take') ? {data:{take:generatedTake}} : {data:String(url).includes('pitch-black')?other:movie}));
 function Nav(){const nav=useNavigate();return <><Link to='/movies/pitch-black-2000'>Next film</Link><button onClick={()=>nav(-1)}>History back</button></>}
 const state={source:'collection',collectionVisit:{slug:'best-movies-of-the-1980s',movieId:679,moviePath:'/movies/aliens-1986'}};
 render(<MemoryRouter initialEntries={[{pathname:'/movies/aliens-1986',state}]}><Nav/><Routes><Route path='/movies/:movieSlug' element={<MovieDetails/>}/></Routes></MemoryRouter>);
 await screen.findByRole('heading',{name:'Aliens'});fireEvent.click(screen.getByText('Next film'));await screen.findByRole('heading',{name:'Pitch Black'});fireEvent.click(screen.getByText('History back'));await screen.findByRole('heading',{name:'Aliens'});
 const detailCalls=axios.get.mock.calls.filter(([url])=>!String(url).includes('/reelbot-take'));
 expect(detailCalls).toHaveLength(3);
 expect(detailCalls.map(([url])=>url.split('/resolve/')[1])).toEqual(['aliens-1986','pitch-black-2000','aliens-1986']);
});
test('navigation away from stalled detail recovers and ignores a late abandoned response', async()=>{
 let release;
 axios.get.mockImplementation(url => String(url).includes('/resolve/stalled-film') ? new Promise(resolve=>{release=resolve;}) : Promise.resolve(String(url).includes('/reelbot-take')?{data:{take:generatedTake}}:{data:movie}));
 render(<MemoryRouter initialEntries={['/movies/stalled-film']}><Link to='/movies/aliens-1986'>Next film</Link><Routes><Route path='/movies/:movieSlug' element={<MovieDetails/>}/></Routes></MemoryRouter>);
 expect(screen.getByText('Loading movie details...')).toBeInTheDocument();
 const signal=axios.get.mock.calls[0][1].signal;
 fireEvent.click(screen.getByText('Next film'));await screen.findByRole('heading',{name:'Aliens'});expect(signal.aborted).toBe(true);
 await act(async()=>{release({data:{...movie,id:1,title:'Stale film'}});await flush();});
 expect(screen.getByRole('heading',{name:'Aliens'})).toBeInTheDocument();expect(screen.queryByRole('heading',{name:'Stale film'})).not.toBeInTheDocument();
});

test('timeout error retries in place and keeps the collection return context', async()=>{
 const state={source:'collection',collectionVisit:{slug:'best-movies-of-the-1980s',movieId:679,moviePath:'/movies/aliens-1986'}};
 axios.get.mockRejectedValueOnce(Object.assign(new Error('timeout'),{code:'ECONNABORTED'}));
 render(<MemoryRouter initialEntries={[{pathname:'/movies/aliens-1986',state}]}><Routes><Route path='/movies/:movieSlug' element={<MovieDetails/>}/></Routes></MemoryRouter>);
 await screen.findByRole('heading',{name:'Unable to load this movie'});
 expect(axios.get).toHaveBeenCalledTimes(1);
 fireEvent.click(screen.getByRole('button',{name:'Try again'}));
 await screen.findByRole('heading',{name:'Aliens'});
 expect(axios.get.mock.calls.filter(([url])=>!String(url).includes('/reelbot-take'))).toHaveLength(2);
 expect(screen.getByRole('link',{name:'Back to Best Movies of the 1980s'})).toHaveAttribute('href','/collections/best-movies-of-the-1980s');
 expect(screen.queryByRole('heading',{name:'Unable to load this movie'})).not.toBeInTheDocument();
});

test('a catalog 429 shows only exact-movie facts, and an explicit retry restores full details', async () => {
  const oldFetch = global.fetch;
  const url = window.location.origin + '/movies/aliens-1986';
  const facts = { '@type': 'Movie', url, name: 'Aliens', duration: 'PT137M', description: 'Cached overview.', identifier: { '@type': 'PropertyValue', propertyID: 'TMDB', value: 679 } };
  global.fetch = jest.fn().mockResolvedValue({
    ok: true, headers: new Headers({ 'content-type': 'text/html' }),
    text: async () => '<script type="application/ld+json" data-reelbot-schema="0">' + JSON.stringify(facts) + '</script>',
  });
  try {
    axios.get.mockRejectedValueOnce({ response: { status: 429, data: {} } });
    render(<MemoryRouter initialEntries={['/movies/aliens-1986']}><Routes><Route path='/movies/:movieSlug' element={<MovieDetails/>}/></Routes></MemoryRouter>);
    await screen.findByText('Cached overview.');
    expect(screen.getByRole('heading', { name: 'Aliens' })).toBeInTheDocument();
    expect(screen.getByText(/rest of the movie details couldn’t load/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Check U.S. viewing options on TMDB' })).toHaveAttribute('href', 'https://www.themoviedb.org/movie/679/watch?locale=US');
    expect(fetchWatchmodeAvailability).not.toHaveBeenCalled();
    expect(global.fetch).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText(movie.description, { exact: false });
    expect(screen.queryByText('Cached overview.')).not.toBeInTheDocument();
    expect(global.fetch).toHaveBeenCalledTimes(1);
  } finally { global.fetch = oldFetch; }
});

test('the initial public ID avoids title search, a mismatched response cannot replace the movie, and a genuine 404 wins', async()=>{
  const snapshot=jest.spyOn(moviePageSnapshot,'getInitialMoviePageSnapshot').mockReturnValue({movieId:679,title:'Aliens',description:'Verified movie facts.',facts:['1986'],cast:[]});
  const visit=()=>render(<MemoryRouter initialEntries={['/movies/aliens-1986']}><Routes><Route path='/movies/:movieSlug' element={<MovieDetails/>}/></Routes></MemoryRouter>);
  try {
    axios.get.mockResolvedValueOnce({data:{...movie,id:2,title:'Wrong movie'}});
    const first=visit();
    expect(await screen.findByText(/rest of the movie details couldn’t load/i)).toBeInTheDocument();
    expect(screen.queryByRole('heading',{name:'Wrong movie'})).not.toBeInTheDocument();
    expect(axios.get.mock.calls[0][0]).toMatch(/\/movies\/679$/);
    expect(fetchWatchmodeAvailability).not.toHaveBeenCalled();
    first.unmount();
    axios.get.mockRejectedValueOnce({response:{status:404}});
    visit();
    expect(await screen.findByRole('heading',{name:'Movie not found'})).toBeInTheDocument();
    expect(screen.queryByRole('link',{name:'Check U.S. viewing options on TMDB'})).not.toBeInTheDocument();
  } finally {snapshot.mockRestore();}
});

test('the shared-pick URL still loads its original private snapshot instead of public metadata', async()=>{
  const snapshot=jest.spyOn(moviePageSnapshot,'getInitialMoviePageSnapshot').mockReturnValue({movieId:999,title:'Unrelated',facts:[],cast:[]});
  try {
    axios.get.mockResolvedValueOnce({data:{v:1,id:679,title:'Aliens',why:'It fits your brief.'}});
    render(<MemoryRouter initialEntries={['/p/abcdefghijkl']}><Routes><Route path='/p/:shareId' element={<MovieDetails/>}/></Routes></MemoryRouter>);
    await screen.findByRole('heading',{name:'Aliens'});
    expect(axios.get.mock.calls[0][0]).toMatch(/\/reelbot\/shares\/abcdefghijkl$/);
    expect(axios.get.mock.calls[1][0]).toMatch(/\/movies\/679$/);
    expect(screen.queryByRole('link',{name:'Check U.S. viewing options on TMDB'})).not.toBeInTheDocument();
  } finally {snapshot.mockRestore();}
});


test("clicking a filmography credit keeps verified facts through throttling, without another lookup", async()=>{
  const actor={id:2710,name:"James Cameron",canonical_slug:"james-cameron",movie_credits:[{...movie,roles:["Director"]}]};
  const oldFetch=global.fetch;
  global.fetch=jest.fn();
  const log=jest.spyOn(console,"error").mockImplementation(()=>{});
  jest.useFakeTimers();
  axios.get.mockResolvedValueOnce({data:actor}).mockRejectedValueOnce({response:{status:429,headers:{"retry-after":"2"},data:{retry_after_seconds:1}}});
  try{
    render(<MemoryRouter initialEntries={["/people/james-cameron"]}><Routes>
      <Route path="/people/:personSlug" element={<PersonDetails/>}/>
      <Route path="/movies/:movieSlug" element={<MovieDetails/>}/>
    </Routes></MemoryRouter>);
    fireEvent.click(await screen.findByRole("link",{name:"Open Aliens"}));
    expect(await screen.findByText(/synopsis, cast, and where to watch, are temporarily unavailable/)).toBeInTheDocument();
    expect(screen.getByRole("heading",{name:"Aliens"})).toBeInTheDocument();
    expect(screen.getByText("1986")).toBeInTheDocument();
    expect(axios.get.mock.calls[1][0]).toMatch(/\/movies\/679$/);
    const retry=screen.getByRole("button",{name:"Try again"});
    expect(retry).toBeDisabled();
    act(()=>jest.advanceTimersByTime(1500));
    expect(retry).toBeDisabled();
    expect(global.fetch).not.toHaveBeenCalled();
    expect(fetchWatchmodeAvailability).not.toHaveBeenCalled();
    expect(axios.get).toHaveBeenCalledTimes(2);
    act(()=>jest.advanceTimersByTime(500));
    expect(retry).toBeEnabled();
    fireEvent.click(retry);
    expect(await screen.findByText(movie.description,{exact:false})).toBeInTheDocument();
  } finally {jest.useRealTimers();global.fetch=oldFetch;log.mockRestore();}
});

test("wrong film identity cannot replace a handoff, but an authoritative 404 can", async()=>{
  const state={filmographyMovie:buildFilmographyMovieHandoff(movie)};
  const visit=()=>render(<MemoryRouter initialEntries={[{pathname:"/movies/aliens-1986",state}]}><Routes><Route path="/movies/:movieSlug" element={<MovieDetails/>}/></Routes></MemoryRouter>);
  const log=jest.spyOn(console,"error").mockImplementation(()=>{});
  try {
    axios.get.mockResolvedValueOnce({data:{...movie,id:999,title:"Wrong edition"}});
    const page=visit();
    await screen.findByText(/synopsis, cast, and where to watch, are temporarily unavailable/);
    expect(screen.queryByRole("heading",{name:"Wrong edition"})).not.toBeInTheDocument();
    expect(axios.get.mock.calls[0][0]).toMatch(/\/movies\/679$/);
    page.unmount();
    axios.get.mockRejectedValueOnce({response:{status:404}});
    visit();
    expect(await screen.findByRole("heading",{name:"Movie not found"})).toBeInTheDocument();
    expect(screen.queryByRole("heading",{name:"Aliens"})).not.toBeInTheDocument();
  } finally {log.mockRestore();}
});


test("a handoff from another path is ignored rather than used to look up or label the movie", async()=>{
  const state={filmographyMovie:buildFilmographyMovieHandoff(movie)};
  const other={...movie,id:157336,title:"Interstellar",release_date:"2014-11-05"};
  axios.get.mockResolvedValueOnce({data:other});
  render(<MemoryRouter initialEntries={[{pathname:"/movies/interstellar-2014",state}]}><Routes>
    <Route path="/movies/:movieSlug" element={<MovieDetails/>}/>
  </Routes></MemoryRouter>);
  expect(await screen.findByRole("heading",{name:"Interstellar"})).toBeInTheDocument();
  expect(axios.get.mock.calls[0][0]).toMatch(/\/movies\/resolve\/interstellar-2014$/);
  expect(screen.queryByRole("heading",{name:"Aliens"})).not.toBeInTheDocument();
});

test("exact stale movie skips Take and provider lookups, then refreshes once explicitly", async()=>{
  const stale={...movie,catalog_stale:true,watch_providers:null,availability_status:null};
  const log=jest.spyOn(console,"error").mockImplementation(()=>{});
  jest.useFakeTimers();
  axios.get.mockResolvedValueOnce({data:stale})
    .mockRejectedValueOnce({response:{status:429,headers:{"retry-after":"2"},data:{retry_after_seconds:2}}})
    .mockResolvedValueOnce({data:movie});
  try {
    render(<MemoryRouter initialEntries={["/movies/aliens-1986"]}><Routes><Route path="/movies/:movieSlug" element={<MovieDetails/>}/></Routes></MemoryRouter>);
    expect(await screen.findByText("Viewing options are temporarily unconfirmed.")).toBeInTheDocument();
    expect(screen.getByRole("heading",{name:"Aliens"})).toBeInTheDocument();
    expect(screen.getByRole("link",{name:"Check U.S. viewing options on TMDB"})).toHaveAttribute("href","https://www.themoviedb.org/movie/679/watch?locale=US");
    expect(fetchWatchmodeAvailability).not.toHaveBeenCalled();
    expect(axios.get).toHaveBeenCalledTimes(1);
    const refresh=screen.getByRole("button",{name:"Refresh movie details"});
    await act(async()=>fireEvent.click(refresh));
    expect(refresh).toBeDisabled();
    expect(screen.getByRole("heading",{name:"Aliens"})).toBeInTheDocument();
    expect(axios.get.mock.calls[1][0]).toMatch(/\/movies\/679$/);
    act(()=>jest.advanceTimersByTime(2000));
    expect(refresh).toBeEnabled();
    expect(axios.get).toHaveBeenCalledTimes(2);
    expect(fetchWatchmodeAvailability).not.toHaveBeenCalled();
    fireEvent.click(refresh);
    await waitFor(()=>expect(screen.queryByRole("button",{name:"Refresh movie details"})).not.toBeInTheDocument());
    expect(screen.queryByText("Viewing options are temporarily unconfirmed.")).not.toBeInTheDocument();
    expect(axios.get.mock.calls[2][0]).toMatch(/\/movies\/679$/);
    expect(axios.get.mock.calls[3][0]).toMatch(/\/movies\/679\/reelbot-take$/);
    expect(fetchWatchmodeAvailability).toHaveBeenCalledTimes(1);
  } finally {jest.useRealTimers();log.mockRestore();}
});
