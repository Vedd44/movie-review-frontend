import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import axios from "axios";
import Home from "./Home";
import useTasteProfile from "./hooks/useTasteProfile";
import { trackProductEvent } from "./analytics";
import { recordRequestActivity } from "./productTelemetry";
import { tasteProfileService } from "./services/tasteProfileService";
import { homeFeedService } from "./services/homeFeedService";

jest.mock("axios");
jest.mock("./hooks/useTasteProfile");
jest.mock("./analytics", () => ({ ...jest.requireActual("./analytics"), trackProductEvent: jest.fn() }));
jest.mock("./productTelemetry", () => ({ ...jest.requireActual("./productTelemetry"), recordRequestActivity: jest.fn() }));
jest.mock("./context/AuthContext", () => ({
  useAuth: () => ({ user: null, openAuthPrompt: jest.fn() }),
}));

const pickPayload = {
  primary: { id: 679, title: "Aliens", genre_ids: [28, 878], release_date: "1986-07-18" },
  alternates: [],
  resolved_intent: { prompt: "Under 100 minutes" },
  candidate_pool_ids: [679],
};

beforeEach(() => {
  trackProductEvent.mockImplementation(jest.requireActual("./analytics").trackProductEvent);
  recordRequestActivity.mockImplementation(jest.requireActual("./productTelemetry").recordRequestActivity);
  Element.prototype.scrollIntoView = jest.fn();
  window.localStorage.clear();
  useTasteProfile.mockReturnValue({
    profile: { skipped: [], seen: [] },
    behavioralMemory: {},
    actions: {
      clearActiveHomePick: jest.fn().mockResolvedValue(),
      recordPickResult: jest.fn().mockResolvedValue(),
      recordSwapFeedback: jest.fn().mockResolvedValue(),
      savePickPreferences: jest.fn().mockResolvedValue(),
    },
    getPickExcludedIds: jest.fn(() => []),
    getMovieState: jest.fn(() => ({ inWatchlist: false, seen: false, skipped: false, likedVibe: false })),
  });
  axios.get.mockResolvedValue({
    data: { results: [{ id: 1, title: "Arrival", release_date: "2016-11-10" }], total_pages: 1 },
  });
  axios.post.mockResolvedValue({ data: pickPayload });
});

test("clears the homepage picker after accepting a prompt while preserving the request prompt", async () => {
  render(<MemoryRouter><Home /></MemoryRouter>);

  const input = await screen.findByPlaceholderText(/A mood, a movie you love/i);
  fireEvent.change(input, { target: { value: "Under 100 minutes" } });
  fireEvent.click(screen.getByRole("button", { name: "Find my movie" }));

  await waitFor(() => expect(axios.post).toHaveBeenCalledWith(
    expect.stringContaining("/reelbot/pick"),
    expect.objectContaining({ prompt: "Under 100 minutes" }),
    expect.anything()
  ));
  expect(input).toHaveValue("");
});

test("does not clear an invalid homepage prompt", async () => {
  render(<MemoryRouter><Home /></MemoryRouter>);

  const input = await screen.findByPlaceholderText(/A mood, a movie you love/i);
  fireEvent.change(input, { target: { value: "   " } });
  fireEvent.click(screen.getByRole("button", { name: "Find my movie" }));

  expect(input).toHaveValue("   ");
  expect(screen.getByRole("alert")).toHaveTextContent(/Enter a vibe/i);
  expect(axios.post).not.toHaveBeenCalledWith(expect.stringContaining("/reelbot/pick"), expect.anything(), expect.anything());
});

test('a feed route starts with its own heading and exposes crawlable pagination', async()=>{
  const cache = jest.spyOn(homeFeedService, 'getCachedFeedSnapshot').mockReturnValue(null);
  try {
    axios.get.mockResolvedValue({data:{results:[{id:1,title:'Arrival',release_date:'2016-11-10'}],total_pages:3}});
    render(<MemoryRouter initialEntries={['/trending']}><Home routeView="popular" isFeedRoute/></MemoryRouter>);
    expect(await screen.findByRole('heading',{level:1,name:'Trending This Week'})).toBeInTheDocument();
    expect(screen.queryByRole('heading',{name:'What should I watch?'})).not.toBeInTheDocument();
    expect(await screen.findByRole('link',{name:'Next →'})).toHaveAttribute('href','/trending?page=2');
  } finally { cache.mockRestore(); }
});

test('keeps submitted request beside the pick and Edit restores it without another request',async()=>{
  HTMLElement.prototype.scrollIntoView = jest.fn();
  render(<MemoryRouter><Home /></MemoryRouter>);
  const input=await screen.findByPlaceholderText(/A mood, a movie you love/i);
  fireEvent.change(input,{target:{value:'A clever mystery under 100 minutes'}});
  fireEvent.click(screen.getByRole('button',{name:'Find my movie'}));
  await screen.findByRole('heading',{name:'Aliens'});
  const brief = screen.getByRole('group', { name: 'Your request' });
  expect(within(brief).getByText('A clever mystery under 100 minutes')).toBeVisible();
  expect(within(brief).getByRole('button', { name: 'Edit', exact: true })).toBeVisible();
  expect(within(brief).queryByText('Search includes theater-only movies')).not.toBeInTheDocument();
  expect(input).not.toBeVisible();
  const calls=axios.post.mock.calls.length;
  fireEvent.click(screen.getByRole('button',{name:'Edit',exact:true}));
  expect(input).toHaveValue('A clever mystery under 100 minutes');
  expect(axios.post.mock.calls.length).toBe(calls);
  const firstExample = screen.getByRole('button', { name: /^Use this example:/ });
  fireEvent.click(firstExample);
  expect(firstExample).toHaveClass('is-settled');
  fireEvent.click(screen.getByRole('button',{name:'Cancel edit'}));
  expect(screen.queryByRole('button', { name: /^Use this example:/ })).not.toBeInTheDocument();
  expect(input).not.toBeVisible();
  expect(screen.getByText('A clever mystery under 100 minutes')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Edit', exact: true }));
  expect(input).toHaveValue('A clever mystery under 100 minutes');
  const freshExample = screen.getByRole('button', { name: /^Use this example:/ });
  expect(freshExample).not.toHaveClass('is-settled');
  fireEvent.click(screen.getByRole('button', { name: 'Clear prompt' }));
  expect(freshExample).toHaveClass('is-settled');
  expect(input).toHaveValue('');
  expect(axios.post.mock.calls.length).toBe(calls);
});


test('another pick preserves the committed request after the composer is cleared',async()=>{
  const prompt='Movie where people work late night at a food place';
  axios.post.mockResolvedValueOnce({data:{...pickPayload,resolved_preferences:{prompt},primary:{...pickPayload.primary,title:'The Last Shift'}}})
    .mockResolvedValueOnce({data:{...pickPayload,resolved_preferences:{prompt},primary:{...pickPayload.primary,id:78,title:'Waiting…'}}});
  render(<MemoryRouter><Home /></MemoryRouter>);
  const input=await screen.findByPlaceholderText(/A mood, a movie you love/i);
  fireEvent.change(input,{target:{value:prompt}});fireEvent.click(screen.getByRole('button',{name:'Find my movie'}));
  await screen.findByRole('heading',{name:'The Last Shift'});expect(input).toHaveValue('');
  fireEvent.click(screen.getByRole('button',{name:'Get another pick'}));
  await screen.findByRole('heading',{name:'Waiting…'});
  expect(axios.post.mock.calls[1][1]).toEqual(expect.objectContaining({prompt,original_prompt:prompt,is_swap:true}));
  expect(axios.post.mock.calls[1][1].excluded_ids).toContain(679);
  expect(input).toHaveValue('');
});

test('refining a pick uses the committed request rather than the empty composer',async()=>{
  const prompt='A sci-fi movie under 150 minutes';
  axios.post.mockResolvedValueOnce({data:{...pickPayload,resolved_preferences:{prompt},primary:{...pickPayload.primary,runtime:137}}})
    .mockResolvedValueOnce({data:{...pickPayload,resolved_preferences:{prompt},primary:{...pickPayload.primary,id:78,title:'Arrival'}}});
  render(<MemoryRouter><Home /></MemoryRouter>);
  const input=await screen.findByPlaceholderText(/A mood, a movie you love/i);
  fireEvent.change(input,{target:{value:prompt}});fireEvent.click(screen.getByRole('button',{name:'Find my movie'}));
  await screen.findByRole('heading',{name:'Aliens'});
  fireEvent.click(screen.getByText('Adjust this pick'));
  fireEvent.click(screen.getByRole('button',{name:'Alternate take'}));
  await screen.findByRole('heading',{name:'Arrival'});
  expect(axios.post.mock.calls[1][1]).toEqual(expect.objectContaining({prompt,original_prompt:prompt,refinement:expect.objectContaining({id:'different_angle'})}));
});


test('a single exhausted swap does not claim five tries',async()=>{
 axios.post.mockResolvedValueOnce({data:pickPayload}).mockResolvedValueOnce({data:{primary:null,alternates:[],no_pick_reason:'no_suitable_candidate'}});
 render(<MemoryRouter><Home /></MemoryRouter>);
 fireEvent.change(await screen.findByPlaceholderText(/A mood, a movie you love/i),{target:{value:'A movie about a night shift'}});
 fireEvent.click(screen.getByRole('button',{name:'Find my movie'}));
 await screen.findByRole('heading',{name:'Aliens'});
 fireEvent.click(screen.getByRole('button',{name:'Get another pick'}));
 expect(await screen.findByText(/couldn’t find another close fit/)).toBeVisible();
 expect(screen.queryByText(/five fresh tries/)).not.toBeInTheDocument();
 expect(screen.getAllByText(/couldn’t find another close fit/)).toHaveLength(1);
 expect(screen.getByText('Try a different direction')).toBeVisible();
 expect(screen.queryByText(/Want more options/)).not.toBeInTheDocument();
 expect(screen.getByRole('heading',{name:'Aliens'})).toBeInTheDocument();
});

const headlineExamples = [
  ["something that'll keep me guessing.", "Something that'll keep me guessing"],
  ['a movie everyone will love.', 'A movie everyone will love'],
  ["something that'll make me laugh.", "Something that'll make me laugh"],
  ["something I've never heard of.", "Something I've never heard of"],
  ["a movie I won't stop thinking about.", "A movie I won't stop thinking about"],
];

test.each(headlineExamples.map(([phrase, request], index) => [phrase, request, index]))('headline %s populates an editable request and only submits through the existing flow', async (phrase, request, index) => {
  const random = jest.spyOn(Math, 'random').mockReturnValue((index + .1) / headlineExamples.length);
  try {
    render(<MemoryRouter><Home /></MemoryRouter>);
    const input = await screen.findByRole('textbox', {name: 'Describe the movie you want'});
    const calls = axios.post.mock.calls.length;
    fireEvent.click(screen.getByRole('button', {name: `Use this example: ${phrase}`}));
    expect(input).toHaveValue(request);
    expect(input).toHaveFocus();
    expect(axios.post.mock.calls.length).toBe(calls);
    fireEvent.change(input, {target: {value: `${request} tonight`}});
    expect(input).toHaveValue(`${request} tonight`);
    fireEvent.change(input, {target: {value: request}});
    fireEvent.click(screen.getByRole('button', {name: 'Find my movie'}));
    await waitFor(() => expect(axios.post).toHaveBeenCalledWith(
      expect.stringContaining('/reelbot/pick'),
      expect.objectContaining({prompt: request, view: 'popular', mood: 'all', runtime: 'any', source: 'library', company: 'any', include_theatrical: false, is_swap: false}),
      expect.anything()
    ));
    await screen.findByRole('heading', {name: 'Aliens'});
  } finally { random.mockRestore(); }
});

test.each(['My own request', '   '])('headline replaces existing input %p only after explicit selection without submitting', async existing => {
  render(<MemoryRouter><Home /></MemoryRouter>);
  const input = await screen.findByRole('textbox', {name: 'Describe the movie you want'});
  fireEvent.change(input, {target: {value: existing}});
  const calls = axios.post.mock.calls.length;
  const example = screen.getByRole('button', {name: /^Use this example:/});
  const request = example.getAttribute('aria-label').replace('Use this example: ', '').replace(/\.$/, '').replace(/^./, c => c.toUpperCase());
  fireEvent.click(example);
  expect(input).toHaveValue(request);
  expect(input).toHaveFocus();
  expect(axios.post.mock.calls.length).toBe(calls);
});

test("Home identifies successful identification outcomes in both activity streams", async () => {
  axios.post.mockResolvedValueOnce({ data: { ...pickPayload, intent: "MOVIE_IDENTIFICATION" } });
  render(<MemoryRouter><Home /></MemoryRouter>);
  fireEvent.change(await screen.findByRole("textbox", { name: "Describe the movie you want" }), { target: { value: "What was that movie where a man uses tattoos?" } });
  fireEvent.click(screen.getByRole("button", { name: "Find my movie" }));
  await screen.findByRole("heading", { name: "Aliens" });
  expect(trackProductEvent).toHaveBeenCalledWith("recommendation_returned", expect.objectContaining({ kind: "identification", outcome: "identification" }));
  expect(recordRequestActivity).toHaveBeenCalledWith(expect.objectContaining({ page: "home", kind: "identification", outcome: "pick" }));
});

test.each([
  ["MOVIE_IDENTIFICATION", "identification"],
  [undefined, "recommendation"],
])("Home no-match preserves known intent %s without guessing from the prompt", async (intent, kind) => {
  axios.post.mockResolvedValueOnce({ data: { primary: null, alternates: [], no_pick_reason: "no_suitable_candidate", intent, user_message: "Another clue would help." } });
  render(<MemoryRouter><Home /></MemoryRouter>);
  fireEvent.change(await screen.findByRole("textbox", { name: "Describe the movie you want" }), { target: { value: "What was that movie where a man uses tattoos?" } });
  fireEvent.click(screen.getByRole("button", { name: "Find my movie" }));
  await waitFor(() => expect(trackProductEvent).toHaveBeenCalledWith("recommendation_failed", expect.objectContaining({ kind, outcome: "no_match" })));
  expect(recordRequestActivity).toHaveBeenCalledWith(expect.objectContaining({ page: "home", kind, outcome: "no_match" }));
});


test('Edit restores its saved request and autofocus without suppressing the new headline reveal', async () => {
  render(<MemoryRouter><Home /></MemoryRouter>);
  const input = await screen.findByRole('textbox', { name: 'Describe the movie you want' });
  fireEvent.input(input, { target: { value: 'A clever mystery under 100 minutes' } });
  expect(screen.getByRole('button', { name: /^Use this example:/ })).toHaveClass('is-settled');
  fireEvent.click(screen.getByRole('button', { name: 'Find my movie' }));
  await screen.findByRole('heading', { name: 'Aliens' });
  const calls = axios.post.mock.calls.length;
  fireEvent.click(screen.getByRole('button', { name: 'Edit', exact: true }));
  await waitFor(() => expect(input).toHaveFocus());
  expect(input).toHaveValue('A clever mystery under 100 minutes');
  const example = screen.getByRole('button', { name: /^Use this example:/ });
  expect(example).not.toHaveClass('is-settled');
  fireEvent.wheel(document);
  fireEvent.pointerEnter(example);
  expect(example).not.toHaveClass('is-settled');
  const request = example.getAttribute('aria-label').replace('Use this example: ', '').replace(/\.$/, '').replace(/^./, c => c.toUpperCase());
  fireEvent.click(example);
  expect(input).toHaveValue(request);
  expect(example).toHaveClass('is-settled');
  expect(axios.post.mock.calls.length).toBe(calls);
});


test('a saved Home request starts its reveal without overwriting or submitting the draft', async () => {
  tasteProfileService.saveHomePickSession({ originalPrompt: 'My saved mystery request' });
  render(<MemoryRouter><Home /></MemoryRouter>);
  const input = await screen.findByRole('textbox', { name: 'Describe the movie you want' });
  expect(input).toHaveValue('My saved mystery request');
  const example = screen.getByRole('button', { name: /^Use this example:/ });
  expect(example).not.toHaveClass('is-settled');
  fireEvent.focus(input);
  expect(example).not.toHaveClass('is-settled');
  fireEvent.input(input, { target: { value: 'My edited mystery request' } });
  expect(example).toHaveClass('is-settled');
  expect(axios.post).not.toHaveBeenCalled();
});

test('October editorial cards preserve the broad picker and stay off feed routes', async () => {
  const now = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-10-15T12:00:00Z'));
  const { unmount } = render(<MemoryRouter><Home /></MemoryRouter>);
  expect(await screen.findByRole('heading', { name: 'Oh, the Horror!' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Find my movie' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Best Halloween Movies/ })).toHaveAttribute('href', '/collections/best-halloween-movies');
  expect(screen.getByText('From playful favourites to full-on horror.')).toBeInTheDocument();
  const shelf = document.querySelector('.home-collections-section');
  const browse = document.getElementById('movie-grid');
  expect(shelf.compareDocumentPosition(browse) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(document.querySelectorAll('.home-collections-section')).toHaveLength(1);
  expect(screen.getByRole('link', { name: /Cozy Fall Movies/ })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /Scariest Movies Ever/ })).not.toBeInTheDocument();
  const cards = shelf.querySelectorAll('.collection-preview-card');
  expect(cards).toHaveLength(3);
  expect(cards[0]).toHaveAttribute('href', '/collections/haunted-house-ghost-stories');
  expect(cards[0]).toHaveTextContent('Best Haunted House Movies');
  expect(cards[0]).toHaveTextContent('Eight haunted-house favourites');
  unmount();
  render(<MemoryRouter><Home isFeedRoute routeView="popular" /></MemoryRouter>);
  expect(screen.queryByRole('heading', { name: 'Oh, the Horror!' })).not.toBeInTheDocument();
  now.mockRestore();
});


test('outside October the evergreen shelf returns below Browse', async () => {
  const now = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-01T04:00:00Z'));
  render(<MemoryRouter><Home /></MemoryRouter>);
  expect(await screen.findByRole('heading', { name: 'Explore our collections' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Oh, the Horror!' })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Best Feel-Good Movies/ })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Great Thrillers Under 2 Hours/ })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Animated Movies for Adults/ })).toBeInTheDocument();
  const shelf = document.querySelector('.home-collections-section');
  const browse = document.getElementById('movie-grid');
  expect(browse.compareDocumentPosition(shelf) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  now.mockRestore();
});

test('clearing a restored request settles the complete headline, then repeated example clicks replace the draft', async () => {
  tasteProfileService.saveHomePickSession({ originalPrompt: 'My saved mystery request' });
  render(<MemoryRouter><Home /></MemoryRouter>);
  const input = await screen.findByRole('textbox', { name: 'Describe the movie you want' });
  const example = screen.getByRole('button', { name: /^Use this example:/ });
  const request = example.getAttribute('aria-label').replace('Use this example: ', '').replace(/\.$/, '').replace(/^./, c => c.toUpperCase());
  fireEvent.click(screen.getByRole('button', { name: 'Clear prompt' }));
  expect(input).toHaveValue('');
  expect(example).toHaveClass('is-settled');
  for (let i = 0; i < 3; i++) {
    fireEvent.change(input, { target: { value: `Different request ${i}` } });
    fireEvent.click(example);
    expect(input).toHaveValue(request);
    expect(input).toHaveFocus();
    expect(example).toHaveClass('is-settled');
  }
  expect(axios.post).not.toHaveBeenCalled();
});


test('a prompt chip then clear settles the headline without submitting or changing its phrase', async () => {
  render(<MemoryRouter><Home /></MemoryRouter>);
  const input = await screen.findByRole('textbox', { name: 'Describe the movie you want' });
  const example = screen.getByRole('button', { name: /^Use this example:/ });
  const label = example.getAttribute('aria-label');
  const chip = document.querySelector('.pick-prompt-chip');
  fireEvent.click(chip);
  expect(input.value).toBeTruthy();
  expect(example).toHaveClass('is-settled');
  fireEvent.click(screen.getByRole('button', { name: 'Clear prompt' }));
  expect(input).toHaveValue('');
  expect(example).toHaveClass('is-settled');
  expect(example).toHaveAttribute('aria-label', label);
  expect(axios.post).not.toHaveBeenCalled();
});

test('request failure then retry editing and clearing keeps the example usable', async () => {
  axios.post.mockRejectedValueOnce(new Error('Test request failure'));
  render(<MemoryRouter><Home /></MemoryRouter>);
  const input = await screen.findByRole('textbox', { name: 'Describe the movie you want' });
  fireEvent.input(input, { target: { value: 'A funny movie' } });
  fireEvent.click(screen.getByRole('button', { name: 'Find my movie' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Finding your movie…' })).not.toBeInTheDocument());
  fireEvent.click(await screen.findByRole('button', { name: 'Edit', exact: true }));
  const example = await screen.findByRole('button', { name: /^Use this example:/ });
  fireEvent.click(example);
  expect(input.value).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Clear prompt' }));
  expect(input).toHaveValue('');
  expect(example).toHaveClass('is-settled');
  expect(axios.post).toHaveBeenCalledTimes(1);
});


test('failed alternate take keeps the movie, focuses one recovery, and retries the same request', async () => {
  const prompt = 'movie about rockways funny';
  const radioDays = { ...pickPayload, primary: { id: 16620, title: 'Radio Days', runtime: 89 }, resolved_preferences: { prompt }, resolved_intent: { prompt } };
  let resolveRetry;
  axios.post.mockResolvedValueOnce({ data: radioDays })
    .mockRejectedValueOnce(new Error('Temporary network failure'))
    .mockImplementationOnce(() => new Promise(resolve => { resolveRetry = resolve; }));
  const errorLog = jest.spyOn(console, 'error').mockImplementation(() => {});
  render(<MemoryRouter><Home /></MemoryRouter>);
  fireEvent.change(await screen.findByRole('textbox', { name: 'Describe the movie you want' }), { target: { value: prompt } });
  fireEvent.click(screen.getByRole('button', { name: 'Find my movie' }));
  await screen.findByRole('heading', { name: 'Radio Days' });
  fireEvent.click(screen.getByText('Adjust this pick'));
  fireEvent.click(screen.getByRole('button', { name: 'Alternate take' }));
  const retry = await screen.findByRole('button', { name: 'Retry adjustment' });
  const alert = screen.getByRole('alert');
  await waitFor(() => expect(alert).toHaveFocus());
  expect(alert).toHaveTextContent('Your last pick is still here');
  expect(screen.getAllByText(/ReelBot hit a snag/)).toHaveLength(1);
  expect(screen.getByRole('heading', { name: 'Radio Days' })).toBeInTheDocument();
  expect(retry.closest('.picker-refinements')).toHaveAttribute('open');
  const failedPayload = axios.post.mock.calls[1][1];
  expect(failedPayload).toEqual(expect.objectContaining({ prompt, original_prompt: prompt, refinement: expect.objectContaining({ id: 'different_angle' }) }));
  fireEvent.click(retry);
  await waitFor(() => expect(axios.post).toHaveBeenCalledTimes(3));
  expect(axios.post.mock.calls[2][1]).toEqual(failedPayload);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Alternate take' })).toBeDisabled();
  resolveRetry({ data: { ...radioDays, primary: { id: 1, title: 'The Flamingo Kid' } } });
  await screen.findByRole('heading', { name: 'The Flamingo Kid' });
  expect(screen.queryByRole('button', { name: 'Retry adjustment' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Alternate take' })).not.toBeDisabled();
  errorLog.mockRestore();
});

test('renders actual alternatives and omits an empty section without inventing movies', async () => {
  axios.post.mockResolvedValueOnce({ data: { ...pickPayload, alternates: [{ id: 2, title: 'Actual alternative' }] } })
    .mockResolvedValueOnce({ data: { ...pickPayload, primary: { id: 3, title: 'Next pick' } } });
  render(<MemoryRouter><Home /></MemoryRouter>);
  fireEvent.change(await screen.findByRole('textbox', { name: 'Describe the movie you want' }), { target: { value: 'A movie tonight' } });
  fireEvent.click(screen.getByRole('button', { name: 'Find my movie' }));
  expect(await screen.findByRole('heading', { name: 'Actual alternative' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Also worth considering' })).toBeInTheDocument();
  expect(screen.queryByText(/No alternatives with this pick/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Get another pick' }));
  await screen.findByRole('heading', { name: 'Next pick' });
  expect(screen.queryByRole('heading', { name: 'Also worth considering' })).not.toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Actual alternative' })).not.toBeInTheDocument();
});

test.each(['Edit', 'Start fresh'])('failed another-pick recovery clears on %s', async action => {
  axios.post.mockResolvedValueOnce({ data: pickPayload }).mockRejectedValueOnce(new Error('Offline'));
  const errorLog = jest.spyOn(console, 'error').mockImplementation(() => {});
  render(<MemoryRouter><Home /></MemoryRouter>);
  fireEvent.change(await screen.findByRole('textbox', { name: 'Describe the movie you want' }), { target: { value: 'A funny movie' } });
  fireEvent.click(screen.getByRole('button', { name: 'Find my movie' }));
  await screen.findByRole('heading', { name: 'Aliens' });
  fireEvent.click(screen.getByRole('button', { name: 'Get another pick' }));
  expect(await screen.findByRole('button', { name: 'Retry another pick' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: action, exact: true }));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Retry another pick' })).not.toBeInTheDocument();
  expect(axios.post).toHaveBeenCalledTimes(2);
  errorLog.mockRestore();
});

test('initial failure retries the submitted prompt and clears the fallback on success', async () => {
  axios.post.mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce({ data: pickPayload });
  const errorLog = jest.spyOn(console, 'error').mockImplementation(() => {});
  render(<MemoryRouter><Home /></MemoryRouter>);
  fireEvent.change(await screen.findByRole('textbox', { name: 'Describe the movie you want' }), { target: { value: 'A funny movie' } });
  fireEvent.click(screen.getByRole('button', { name: 'Find my movie' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
  await screen.findByRole('heading', { name: 'Aliens' });
  expect(axios.post.mock.calls[1][1].prompt).toBe('A funny movie');
  expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  errorLog.mockRestore();
});

test('failed another pick retries unchanged options and a new edited request clears recovery', async () => {
  axios.post.mockResolvedValueOnce({ data: pickPayload })
    .mockRejectedValueOnce(new Error('Offline'))
    .mockRejectedValueOnce(new Error('Still offline'))
    .mockResolvedValueOnce({ data: { ...pickPayload, primary: { id: 4, title: 'Fresh request result' } } });
  const errorLog = jest.spyOn(console, 'error').mockImplementation(() => {});
  render(<MemoryRouter><Home /></MemoryRouter>);
  const input = await screen.findByRole('textbox', { name: 'Describe the movie you want' });
  fireEvent.change(input, { target: { value: 'A funny movie' } });
  fireEvent.click(screen.getByRole('button', { name: 'Find my movie' }));
  await screen.findByRole('heading', { name: 'Aliens' });
  fireEvent.click(screen.getByRole('button', { name: 'Get another pick' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Retry another pick' }));
  await screen.findByRole('button', { name: 'Retry another pick' });
  expect(axios.post.mock.calls[2][1]).toEqual(axios.post.mock.calls[1][1]);
  fireEvent.click(screen.getByRole('button', { name: 'Edit', exact: true }));
  fireEvent.change(input, { target: { value: 'A scary movie' } });
  fireEvent.click(screen.getByRole('button', { name: 'Find my movie' }));
  await screen.findByRole('heading', { name: 'Fresh request result' });
  expect(axios.post.mock.calls[3][1].prompt).toBe('A scary movie');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Retry another pick' })).not.toBeInTheDocument();
  errorLog.mockRestore();
});


test('canceling an edit discards theater scope changes and keeps the original request', async () => {
  render(<MemoryRouter><Home /></MemoryRouter>);
  const input = await screen.findByRole('textbox', { name: 'Describe the movie you want' });
  fireEvent.change(input, { target: { value: 'A funny movie' } });
  fireEvent.click(screen.getByRole('button', { name: 'Find my movie' }));
  await screen.findByRole('heading', { name: 'Aliens' });
  fireEvent.click(screen.getByRole('button', { name: 'Edit', exact: true }));
  fireEvent.click(screen.getByRole('checkbox', { name: /Include .*theater/i }));
  fireEvent.change(input, { target: { value: 'Different draft' } });
  fireEvent.click(screen.getByRole('button', { name: 'Cancel edit' }));
  fireEvent.click(screen.getByRole('button', { name: 'Edit', exact: true }));
  expect(input).toHaveValue('A funny movie');
  expect(screen.getByRole('checkbox', { name: /Include .*theater/i })).not.toBeChecked();
  expect(axios.post).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel edit' }));
  fireEvent.click(screen.getByRole('button', { name: 'Get another pick' }));
  await waitFor(() => expect(axios.post).toHaveBeenCalledTimes(2));
  expect(axios.post.mock.calls[1][1]).toEqual(expect.objectContaining({ prompt: 'A funny movie', include_theatrical: false }));
});

test('submitting an edit commits its theater scope together with its prompt', async () => {
  render(<MemoryRouter><Home /></MemoryRouter>);
  const input = await screen.findByRole('textbox', { name: 'Describe the movie you want' });
  fireEvent.change(input, { target: { value: 'A funny movie' } });
  fireEvent.click(screen.getByRole('button', { name: 'Find my movie' }));
  await screen.findByRole('heading', { name: 'Aliens' });
  fireEvent.click(screen.getByRole('button', { name: 'Edit', exact: true }));
  fireEvent.click(screen.getByRole('checkbox', { name: /Include .*theater/i }));
  fireEvent.change(input, { target: { value: 'A new comedy' } });
  fireEvent.click(screen.getByRole('button', { name: 'Find my movie' }));
  await waitFor(() => expect(axios.post).toHaveBeenCalledTimes(2));
  expect(axios.post.mock.calls[1][1]).toEqual(expect.objectContaining({ prompt: 'A new comedy', include_theatrical: true }));
  expect(await screen.findByText('Search includes theater-only movies')).toBeVisible();
  expect(trackProductEvent).toHaveBeenCalledWith('prompt_submitted', expect.objectContaining({ theaters_toggle: true }));
});

test('Surprise me from an edit commits draft theater scope without retaining the old prompt', async () => {
  render(<MemoryRouter><Home /></MemoryRouter>);
  const input = await screen.findByRole('textbox', { name: 'Describe the movie you want' });
  fireEvent.change(input, { target: { value: 'A funny movie' } });
  fireEvent.click(screen.getByRole('button', { name: 'Find my movie' }));
  await screen.findByRole('heading', { name: 'Aliens' });
  fireEvent.click(screen.getByRole('button', { name: 'Edit', exact: true }));
  fireEvent.click(screen.getByRole('checkbox', { name: /Include .*theater/i }));
  fireEvent.click(screen.getByRole('button', { name: 'Surprise me', exact: true }));
  await waitFor(() => expect(axios.post).toHaveBeenCalledTimes(2));
  expect(axios.post.mock.calls[1][1]).toEqual(expect.objectContaining({ prompt: '', include_theatrical: true }));
  expect(trackProductEvent).toHaveBeenCalledWith('surprise_me_clicked', expect.objectContaining({ theaters_toggle: true }));
});


test('Edit waits until the composer is visible before scrolling and focusing it', async () => {
  render(<MemoryRouter><Home /></MemoryRouter>);
  const input = await screen.findByRole('textbox', { name: 'Describe the movie you want' });
  fireEvent.change(input, { target: { value: 'A funny movie' } });
  fireEvent.click(screen.getByRole('button', { name: 'Find my movie' }));
  await screen.findByRole('heading', { name: 'Aliens' });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Edit', exact: true })).not.toBeDisabled());
  const frames = [];
  const frameSpy = jest.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => { frames.push(callback); return frames.length; });
  HTMLElement.prototype.scrollIntoView = jest.fn();
  fireEvent.click(screen.getByRole('button', { name: 'Edit', exact: true }));
  expect(input).toBeVisible();
  expect(HTMLElement.prototype.scrollIntoView).not.toHaveBeenCalled();
  expect(frames).toHaveLength(1);
  act(() => { frames.forEach(callback => callback()); });
  expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
  expect(input).toHaveFocus();
  frameSpy.mockRestore();
});


function AnchorNavigationControls() {
  const navigate = useNavigate();
  return <>
    <button onClick={() => navigate("/#pick-for-me")}>Navigate to picker</button>
    <button onClick={() => navigate("/#movie-grid")}>Navigate to grid</button>
    <button onClick={() => navigate(-1)}>Go back</button>
    <button onClick={() => navigate(1)}>Go forward</button>
  </>;
}

const settleAnchorScroll = () => act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 180));
});

test("homepage categories do not replay an old picker anchor, including subsequent feed updates", async () => {
  const scroll = jest.spyOn(window, "scrollTo").mockImplementation(() => {});
  try {
    render(<MemoryRouter initialEntries={["/#pick-for-me"]}><Home /></MemoryRouter>);
    await screen.findByRole("button", { name: "Now Playing", exact: true });
    await settleAnchorScroll();
    expect(scroll).toHaveBeenCalled();
    scroll.mockClear();
    for (const category of ["Now Playing", "Coming Soon", "Trending", "Trending"]) {
      fireEvent.click(screen.getByRole("button", { name: category, exact: true }));
      await settleAnchorScroll();
      expect(screen.getByRole("button", { name: category, exact: true })).toHaveAttribute("aria-pressed", "true");
      expect(scroll).not.toHaveBeenCalled();
    }
  } finally {
    scroll.mockRestore();
  }
});

test("explicit anchors and Back/Forward still scroll, including repeated navigation to the same anchor", async () => {
  const scroll = jest.spyOn(window, "scrollTo").mockImplementation(() => {});
  try {
    render(<MemoryRouter initialEntries={["/"]}><AnchorNavigationControls /><Home /></MemoryRouter>);
    await screen.findByRole("button", { name: "Now Playing", exact: true });
    await settleAnchorScroll();
    expect(scroll).not.toHaveBeenCalled();
    for (const action of ["Navigate to picker", "Navigate to picker", "Navigate to grid", "Go back", "Go forward"]) {
      scroll.mockClear();
      fireEvent.click(screen.getByRole("button", { name: action, exact: true }));
      await settleAnchorScroll();
      expect(scroll).toHaveBeenCalledTimes(1);
    }
  } finally {
    scroll.mockRestore();
  }
});

test("a delayed feed response does not replay the initial picker anchor", async () => {
  const scroll = jest.spyOn(window, "scrollTo").mockImplementation(() => {});
  const cache = jest.spyOn(homeFeedService, "getCachedFeedSnapshot").mockReturnValue(null);
  const pendingFeeds = [];
  axios.get.mockImplementation(() => new Promise((resolve) => pendingFeeds.push(resolve)));
  try {
    render(<MemoryRouter initialEntries={["/#pick-for-me"]}><Home /></MemoryRouter>);
    await settleAnchorScroll();
    expect(scroll).toHaveBeenCalled();
    scroll.mockClear();
    expect(pendingFeeds.length).toBeGreaterThan(0);
    await act(async () => {
      pendingFeeds.forEach((resolve) => resolve({ data: { results: [], total_pages: 1 } }));
    });
    await settleAnchorScroll();
    expect(scroll).not.toHaveBeenCalled();
  } finally {
    cache.mockRestore();
    scroll.mockRestore();
  }
});


test.each(['empty', 'error'])('the fifth %s swap preserves the limit explanation and an actionable start-fresh path', async outcome => {
  for (let i = 0; i < 5; i += 1) {
    axios.post.mockResolvedValueOnce({ data: { ...pickPayload, primary: { ...pickPayload.primary, id: 100 + i, title: `Pick ${i}` } } });
  }
  if (outcome === 'empty') axios.post.mockResolvedValueOnce({ data: { primary: null, alternates: [], no_pick_reason: 'no_suitable_candidate' } });
  else axios.post.mockRejectedValueOnce(new Error('Temporary network failure'));
  const errorLog = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    render(<MemoryRouter><Home /></MemoryRouter>);
    fireEvent.change(await screen.findByRole('textbox', { name: 'Describe the movie you want' }), { target: { value: 'A movie for tonight' } });
    fireEvent.click(screen.getByRole('button', { name: 'Find my movie' }));
    for (let i = 0; i < 5; i += 1) {
      await screen.findByRole('heading', { name: `Pick ${i}` });
      fireEvent.click(screen.getByRole('button', { name: 'Get another pick' }));
    }
    await waitFor(() => expect(screen.queryByText(/Finding a fresh pick/)).not.toBeInTheDocument());
    expect(screen.getByRole('heading', { name: 'Pick 4' })).toBeInTheDocument();
    expect(screen.getAllByText(/That’s five fresh tries/)).toHaveLength(1);
    expect(screen.getByText(/That’s five fresh tries/)).toHaveTextContent('Start fresh with a new request.');
    expect(screen.queryByText(/Adjust this pick below/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Get another pick' })).not.toBeInTheDocument();
    const startFresh = screen.getByRole('button', { name: 'Start fresh', exact: true });
    expect(startFresh).not.toBeDisabled();
    fireEvent.click(startFresh);
    expect(screen.getByRole('textbox', { name: 'Describe the movie you want' })).toBeVisible();
  } finally { errorLog.mockRestore(); }
});


const previousPickFixture = (id, title, overrides = {}) => ({ data: {
  ...pickPayload,
  primary: { ...pickPayload.primary, id, title, runtime: 137, reason: `${title} fits your request.`, ...overrides },
} });
const startPreviousPickJourney = async () => {
  render(<MemoryRouter><Home /></MemoryRouter>);
  fireEvent.change(await screen.findByPlaceholderText(/A mood, a movie you love/i), { target: { value: 'A science fiction movie' } });
  fireEvent.click(screen.getByRole('button', { name: 'Find my movie' }));
  await screen.findByRole('heading', { name: 'First' });
  fireEvent.click(screen.getByRole('button', { name: 'Get another pick' }));
  await screen.findByRole('heading', { name: 'Second' });
  return screen.getByRole('region', { name: 'Previous pick' });
};

test('automatically retains the previous pick, compares existing reasons, and Stay closes the comparison without side effects', async () => {
  axios.post.mockResolvedValueOnce(previousPickFixture(1, 'First', { runtime: 125, overview: 'First plot synopsis.' }))
    .mockResolvedValueOnce(previousPickFixture(2, 'Second', { runtime: 77, overview: 'Second plot synopsis.' }));
  render(<MemoryRouter><Home /></MemoryRouter>);
  fireEvent.change(await screen.findByPlaceholderText(/A mood, a movie you love/i), { target: { value: 'A science fiction movie' } });
  fireEvent.click(screen.getByRole('button', { name: 'Find my movie' }));
  await screen.findByRole('heading', { name: 'First' });
  expect(screen.queryByRole('region', { name: 'Previous pick' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Keep this option' })).not.toBeInTheDocument();
  expect(screen.queryByText('Like this one, but still looking?')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Get another pick' }));
  await screen.findByRole('heading', { name: 'Second' });
  const region = within(screen.getByRole('region', { name: 'Previous pick' }));
  expect(region.getByText('Previous pick:')).toBeVisible();
  expect(region.getByRole('button', { name: 'Return to First' })).toBeVisible();
  fireEvent.click(region.getByRole('button', { name: 'Compare picks' }));
  const comparisonCards = region.getAllByRole('article');
  expect(comparisonCards[0]).toBeVisible();
  expect(comparisonCards[0]).toHaveTextContent('First fits your request.');
  expect(comparisonCards[1]).toBeVisible();
  expect(comparisonCards[1]).toHaveTextContent('Second fits your request.');
  expect(region.queryByText('First plot synopsis.')).not.toBeInTheDocument();
  expect(region.queryByText('Second plot synopsis.')).not.toBeInTheDocument();
  expect(region.queryByText(/minutes shorter/)).not.toBeInTheDocument();
  const calls = axios.post.mock.calls.length;
  const actions = useTasteProfile().actions;
  const actionCounts = Object.fromEntries(Object.entries(actions).map(([key, mock]) => [key, mock.mock.calls.length]));
  fireEvent.click(region.getByRole('button', { name: 'Stay with Second' }));
  expect(screen.getByRole('heading', { name: 'Second' })).toBeVisible();
  expect(screen.queryByRole('region', { name: 'Previous pick' })).not.toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Which feels right tonight?' })).not.toBeInTheDocument();
  expect(axios.post.mock.calls.length).toBe(calls);
  for (const [key, count] of Object.entries(actionCounts)) expect(actions[key]).toHaveBeenCalledTimes(count);
});

const choosePreviousPickDecision = (decision) => {
  const region = within(screen.getByRole('region', { name: 'Previous pick' }));
  if (decision !== 'direct Return') fireEvent.click(region.getByRole('button', { name: 'Compare picks' }));
  fireEvent.click(region.getByRole('button', { name: decision === 'Stay' ? 'Stay with Second' : 'Return to First' }));
};

test.each(['Stay', 'expanded Return', 'direct Return'])('%s closes both surfaces, preserves side-effect counts, and the next pick remembers the chosen film', async (decision) => {
  axios.post.mockResolvedValueOnce(previousPickFixture(1, 'First')).mockResolvedValueOnce(previousPickFixture(2, 'Second'))
    .mockResolvedValueOnce(previousPickFixture(3, 'Third'));
  await startPreviousPickJourney();
  const calls = axios.post.mock.calls.length;
  const actions = useTasteProfile().actions;
  const actionCounts = Object.fromEntries(Object.entries(actions).map(([key, mock]) => [key, mock.mock.calls.length]));
  choosePreviousPickDecision(decision);
  const chosen = decision === 'Stay' ? 'Second' : 'First';
  expect(screen.getByRole('heading', { name: chosen })).toBeVisible();
  expect(screen.queryByRole('region', { name: 'Previous pick' })).not.toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Which feels right tonight?' })).not.toBeInTheDocument();
  expect(axios.post.mock.calls.length).toBe(calls);
  for (const [key, count] of Object.entries(actionCounts)) expect(actions[key]).toHaveBeenCalledTimes(count);
  await waitFor(() => expect(screen.getByRole('heading', { name: chosen }).querySelector('a')).toHaveFocus());
  fireEvent.click(screen.getByRole('button', { name: 'Get another pick' }));
  await screen.findByRole('heading', { name: 'Third' });
  const nextRegion = within(screen.getByRole('region', { name: 'Previous pick' }));
  expect(nextRegion.getByRole('button', { name: `Return to ${chosen}` })).toBeVisible();
  expect(nextRegion.getByRole('button', { name: 'Compare picks' })).toHaveAttribute('aria-expanded', 'false');
  expect(axios.post.mock.calls.filter(call => call[0].includes('/reelbot/pick'))).toHaveLength(3);
});

test.each(['Stay', 'expanded Return', 'direct Return'])('failed next pick after %s preserves the chosen film without reviving the closed comparison', async (decision) => {
  axios.post.mockResolvedValueOnce(previousPickFixture(1, 'First')).mockResolvedValueOnce(previousPickFixture(2, 'Second'))
    .mockRejectedValueOnce(new Error('Temporary outage'));
  const logged = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await startPreviousPickJourney();
    choosePreviousPickDecision(decision);
    fireEvent.click(screen.getByRole('button', { name: 'Get another pick' }));
    await screen.findByRole('button', { name: 'Retry another pick' });
    expect(screen.getByRole('heading', { name: decision === 'Stay' ? 'Second' : 'First' })).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Previous pick' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Which feels right tonight?' })).not.toBeInTheDocument();
    expect(axios.post.mock.calls.filter(call => call[0].includes('/reelbot/pick'))).toHaveLength(3);
  } finally { logged.mockRestore(); }
});

test('a third successful pick replaces the previous option instead of anchoring the first', async () => {
  axios.post.mockResolvedValueOnce(previousPickFixture(1, 'First')).mockResolvedValueOnce(previousPickFixture(2, 'Second'))
    .mockResolvedValueOnce(previousPickFixture(3, 'Third'));
  await startPreviousPickJourney();
  fireEvent.click(screen.getByRole('button', { name: 'Get another pick' }));
  await screen.findByRole('heading', { name: 'Third' });
  const region = within(screen.getByRole('region', { name: 'Previous pick' }));
  expect(region.getByRole('button', { name: 'Return to Second' })).toBeVisible();
  expect(region.queryByRole('button', { name: 'Return to First' })).not.toBeInTheDocument();
});

test.each(['generation', 'refinement'])('failed %s preserves current and previous picks', async (kind) => {
  axios.post.mockResolvedValueOnce(previousPickFixture(1, 'First')).mockResolvedValueOnce(previousPickFixture(2, 'Second'))
    .mockRejectedValueOnce(new Error('Temporary outage'));
  const logged = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await startPreviousPickJourney();
    if (kind === 'refinement') {
      fireEvent.click(screen.getByText('Adjust this pick'));
      fireEvent.click(screen.getByRole('button', { name: 'Shorter' }));
    } else fireEvent.click(screen.getByRole('button', { name: 'Get another pick' }));
    await screen.findByRole('button', { name: kind === 'refinement' ? 'Retry adjustment' : 'Retry another pick' });
    expect(screen.getByRole('heading', { name: 'Second' })).toBeVisible();
    const region = within(screen.getByRole('region', { name: 'Previous pick' }));
    expect(region.getByRole('button', { name: 'Return to First' })).toBeEnabled();
    fireEvent.click(region.getByRole('button', { name: 'Return to First' }));
    expect(screen.getByRole('heading', { name: 'First' })).toBeVisible();
    expect(axios.post.mock.calls.filter(call => call[0].includes('/reelbot/pick'))).toHaveLength(3);
  } finally { logged.mockRestore(); }
});

test('a new request clears the previous pick even when its text is unchanged', async () => {
  axios.post.mockResolvedValueOnce(previousPickFixture(1, 'First')).mockResolvedValueOnce(previousPickFixture(2, 'Second'))
    .mockResolvedValueOnce(previousPickFixture(3, 'Third'));
  await startPreviousPickJourney();
  fireEvent.click(screen.getByRole('button', { name: 'Edit', exact: true }));
  fireEvent.click(screen.getByRole('button', { name: 'Find my movie' }));
  await screen.findByRole('heading', { name: 'Third' });
  expect(screen.queryByRole('region', { name: 'Previous pick' })).not.toBeInTheDocument();
});

test('Start fresh clears the previous pick before another request', async () => {
  axios.post.mockResolvedValueOnce(previousPickFixture(1, 'First')).mockResolvedValueOnce(previousPickFixture(2, 'Second'));
  await startPreviousPickJourney();
  fireEvent.click(screen.getByRole('button', { name: 'Start fresh', exact: true }));
  expect(screen.queryByRole('region', { name: 'Previous pick' })).not.toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Describe the movie you want' })).toBeVisible();
  expect(axios.post.mock.calls.filter(call => call[0].includes('/reelbot/pick'))).toHaveLength(2);
});

test('successful adjustment clears the previous pick rather than implying it matches new criteria', async () => {
  axios.post.mockResolvedValueOnce(previousPickFixture(1, 'First')).mockResolvedValueOnce(previousPickFixture(2, 'Second'))
    .mockResolvedValueOnce(previousPickFixture(3, 'Third', { runtime: 100 }));
  await startPreviousPickJourney();
  fireEvent.click(screen.getByText('Adjust this pick'));
  fireEvent.click(screen.getByRole('button', { name: 'Shorter' }));
  await screen.findByRole('heading', { name: 'Third' });
  expect(screen.queryByRole('region', { name: 'Previous pick' })).not.toBeInTheDocument();
});

test('return then next preserves exclusions without consuming a fresh-pick attempt', async () => {
  axios.post.mockResolvedValueOnce(previousPickFixture(1, 'First')).mockResolvedValueOnce(previousPickFixture(2, 'Second'))
    .mockResolvedValueOnce(previousPickFixture(3, 'Third')).mockResolvedValueOnce(previousPickFixture(4, 'Fourth'))
    .mockResolvedValueOnce(previousPickFixture(5, 'Fifth')).mockResolvedValueOnce(previousPickFixture(6, 'Sixth'));
  await startPreviousPickJourney();
  fireEvent.click(screen.getByRole('button', { name: 'Get another pick' }));
  await screen.findByRole('heading', { name: 'Third' });
  fireEvent.click(within(screen.getByRole('region', { name: 'Previous pick' })).getByRole('button', { name: 'Return to Second' }));
  expect(screen.getByRole('heading', { name: 'Second' })).toBeVisible();
  expect(screen.queryByRole('region', { name: 'Previous pick' })).not.toBeInTheDocument();
  expect(axios.post.mock.calls.filter(call => call[0].includes('/reelbot/pick'))).toHaveLength(3);
  for (const title of ['Fourth', 'Fifth', 'Sixth']) {
    fireEvent.click(screen.getByRole('button', { name: 'Get another pick' }));
    await screen.findByRole('heading', { name: title });
  }
  const calls = axios.post.mock.calls.filter(call => call[0].includes('/reelbot/pick'));
  expect(calls).toHaveLength(6);
  expect(calls[3][1].excluded_ids).toEqual(expect.arrayContaining([1, 2, 3]));
  expect(calls[5][1].excluded_ids).toEqual(expect.arrayContaining([1, 2, 3, 4, 5]));
  expect(screen.queryByRole('button', { name: 'Get another pick' })).not.toBeInTheDocument();
});

test.each([false,true])("warm public feed renders immediately; revalidation only when stale (%s)", async (isStale) => {
  const snapshot = jest.spyOn(homeFeedService, "getCachedFeedSnapshot").mockReturnValue({isStale,payload:{
    results:[{id:55,title:"A Warm Feed Film",release_date:"2001-01-01"}],total_pages:1
  }});
  let release;
  const request = jest.spyOn(homeFeedService, "requestFeed").mockImplementation(() => new Promise(resolve=>{release=resolve;}));
  try {
    render(<MemoryRouter><Home /></MemoryRouter>);
    expect(await screen.findByRole("link",{name:"Open A Warm Feed Film",exact:true})).toBeInTheDocument();
    expect(request).toHaveBeenCalledTimes(isStale ? 1 : 0);
    if (isStale) {
      await act(async()=>release({results:[{id:56,title:"A Refreshed Feed Film",release_date:"2001-01-01"}],total_pages:1}));
      expect(await screen.findByRole("link",{name:"Open A Refreshed Feed Film",exact:true})).toBeInTheDocument();
    }
  } finally {
    snapshot.mockRestore();
    request.mockRestore();
  }
});
