import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import axios from "axios";
import PersonDetails, { readDocumentPerson } from "./PersonDetails";

jest.mock("axios");

const person = {
  id: 2710,
  name: "James Cameron",
  canonical_slug: "james-cameron",
  known_for_department: "Directing",
  profile_path: "/james.jpg",
  movie_credits: [{ id: 679, title: "Aliens", release_date: "1986-07-18", poster_path: "/aliens.jpg", roles: ["Director"] }],
};

const LocationProbe = () => <div data-testid="location">{useLocation().pathname}</div>;

test("legacy person URLs canonicalize without breaking the filmography", async () => {
  axios.get.mockClear();
  axios.get.mockResolvedValue({ data: person });
  render(
    <MemoryRouter initialEntries={["/person/2710"]}>
      <Routes>
        <Route path="/person/:personId" element={<><PersonDetails /><LocationProbe /></>} />
        <Route path="/people/:personSlug" element={<><PersonDetails /><LocationProbe /></>} />
      </Routes>
    </MemoryRouter>
  );

  expect(await screen.findByRole("heading", { name: "James Cameron" })).toBeInTheDocument();
  await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("/people/james-cameron"));
  expect(axios.get).toHaveBeenCalledTimes(1);
  expect(axios.get.mock.calls[0][0]).toMatch(/\/person\/2710\?view=metadata$/);
  expect(screen.getByRole("link", { name: "Open Aliens" })).toHaveAttribute("href", "/movies/aliens-1986");
});

test('writer filter includes screenplay credits and exposes its selected state', async () => {
  axios.get.mockResolvedValue({data:{...person,movie_credits:[...person.movie_credits,{id:680,title:'A Screenplay',release_date:'1990-01-01',roles:['Screenplay']}]}});
  render(<MemoryRouter initialEntries={['/people/james-cameron']}><Routes><Route path="/people/:personSlug" element={<PersonDetails/>}/></Routes></MemoryRouter>);
  const writer=await screen.findByRole('combobox',{name:'Filter by role'});
  fireEvent.change(writer, {target:{value:'Writer'}});
  expect(writer).toHaveValue('Writer');
  expect(screen.getByRole('link',{name:'Open A Screenplay'})).toBeInTheDocument();
  expect(screen.queryByRole('link',{name:'Open Aliens'})).not.toBeInTheDocument();
});

test('most rated puts established films ahead of recent low-vote credits', async () => {
  axios.get.mockResolvedValue({data:{...person,movie_credits:[
    {...person.movie_credits[0],vote_count:9000},
    {id:680,title:'Recent Movie',release_date:'2026-01-01',vote_count:10,roles:['Director']},
  ]}});
  render(<MemoryRouter initialEntries={['/people/james-cameron']}><Routes><Route path="/people/:personSlug" element={<PersonDetails/>}/></Routes></MemoryRouter>);
  expect(await screen.findByRole('combobox',{name:'Sort filmography'})).toHaveValue('popular');
  expect(screen.getAllByRole('heading',{level:3}).map(e=>e.textContent)).toEqual(['Aliens','Recent Movie']);
});

test('a missing portrait and biography do not block a one-film filmography', async () => {
  axios.get.mockResolvedValue({data:{...person,profile_path:null,biography:''}});
  render(<MemoryRouter initialEntries={['/people/james-cameron']}><Routes><Route path="/people/:personSlug" element={<PersonDetails/>}/></Routes></MemoryRouter>);
  expect(await screen.findByRole('heading',{name:'James Cameron'})).toBeInTheDocument();
  expect(screen.getByRole('img',{name:'Artwork unavailable'})).toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Read biography'})).not.toBeInTheDocument();
  expect(screen.getByRole('link',{name:'Open Aliens'})).toBeInTheDocument();
});

test('character job titles do not count as crew roles, while genuine mixed credits remain', async () => {
  axios.get.mockResolvedValue({data:{...person,name:'Steven Spielberg',canonical_slug:'steven-spielberg',movie_credits:[
    {id:817,title:'Austin Powers in Goldmember',release_date:'2002-07-26',roles:["Actor: Steven Spielberg / Famous Director ('Austinpussy')"]},
    {id:100,title:'Acting Cameo',release_date:'2000-01-01',roles:['Actor: Producer and Screenwriter']},
    {id:101,title:'War Horse',release_date:'2011-12-25',roles:['Director','Producer']},
    {id:102,title:'Acts and Directs',release_date:'2001-01-01',roles:['Actor: Director','Director']},
    {id:103,title:'Written Film',release_date:'2001-01-01',roles:['Screenplay']},
    {id:104,title:'Assistant Credit',release_date:'2001-01-01',roles:['First Assistant Director']},
  ]}});
  render(<MemoryRouter initialEntries={['/people/steven-spielberg']}><Routes><Route path="/people/:personSlug" element={<PersonDetails/>}/></Routes></MemoryRouter>);
  const role=await screen.findByRole('combobox',{name:'Filter by role'});
  fireEvent.change(role,{target:{value:'Director'}});
  expect(screen.queryByRole('link',{name:'Open Austin Powers in Goldmember'})).not.toBeInTheDocument();
  expect(screen.queryByRole('link',{name:'Open Assistant Credit'})).not.toBeInTheDocument();
  expect(screen.getByRole('link',{name:'Open War Horse'})).toBeInTheDocument();
  expect(screen.getByRole('link',{name:'Open Acts and Directs'})).toBeInTheDocument();
  fireEvent.change(role,{target:{value:'Actor'}});
  expect(screen.getByRole('link',{name:'Open Austin Powers in Goldmember'})).toBeInTheDocument();
  expect(screen.getByRole('link',{name:'Open Acts and Directs'})).toBeInTheDocument();
  fireEvent.change(role,{target:{value:'Producer'}});
  expect(screen.getByRole('link',{name:'Open War Horse'})).toBeInTheDocument();
  expect(screen.queryByRole('link',{name:'Open Acting Cameo'})).not.toBeInTheDocument();
  fireEvent.change(role,{target:{value:'Writer'}});
  expect(screen.getByRole('link',{name:'Open Written Film'})).toBeInTheDocument();
  expect(screen.queryByRole('link',{name:'Open Acting Cameo'})).not.toBeInTheDocument();
});


test('public person Share uses canonical production link and actor name', async () => {
  axios.get.mockResolvedValue({ data: { ...person, name: 'Sigourney Weaver', canonical_slug: 'sigourney-weaver', known_for_department: 'Acting' } });
  Object.defineProperty(navigator, 'share', { configurable: true, value: jest.fn().mockResolvedValue() });
  render(<MemoryRouter initialEntries={['/people/sigourney-weaver?source=private']}><Routes><Route path="/people/:personSlug" element={<PersonDetails />} /></Routes></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: 'Share Sigourney Weaver' }));
  expect(navigator.share).toHaveBeenCalledWith({ title: 'Sigourney Weaver | ReelBot', url: 'https://reelbot.movie/people/sigourney-weaver' });
  expect(screen.queryByRole('link', { name: /Radarr/ })).not.toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Share Sigourney Weaver' })).toBeEnabled());
  delete navigator.share;
});

test("only accepts a valid public snapshot on its exact person route", () => {
  const makeDoc = (path, payload) => ({getElementById: () => ({textContent: JSON.stringify({path, person:payload})})});
  const doc = makeDoc("/people/james-cameron", person);
  expect(readDocumentPerson("/people/james-cameron", doc)).toEqual(person);
  expect(readDocumentPerson("/people/thomas-kail", doc)).toBeNull();
  expect(readDocumentPerson("/person/2710", doc)).toBeNull();
  const numeric = {...person, canonical_path:"/person/2710"};
  expect(readDocumentPerson("/person/2710", makeDoc("/person/2710", numeric))).toEqual(numeric);
  expect(readDocumentPerson("/person/2710", makeDoc("/person/2710", {...numeric,id:2711}))).toBeNull();
  expect(readDocumentPerson("/person/2710", makeDoc("/person/2710", {...numeric,movie_credits:null}))).toBeNull();
  expect(readDocumentPerson("/people/james-cameron", makeDoc("/people/james-cameron", {...person, canonical_slug:"thomas-kail"}))).toBeNull();
});

test("retry on a throttled person page requests just the filmography", async () => {
  axios.get.mockReset().mockRejectedValueOnce({response:{status:429}}).mockResolvedValueOnce({data:person});
  const log = jest.spyOn(console, "error").mockImplementation(() => {});
  try {
    render(<MemoryRouter initialEntries={["/people/james-cameron"]}><Routes><Route path="/people/:personSlug" element={<PersonDetails/>}/></Routes></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: person.name })).toBeInTheDocument();
    expect(axios.get).toHaveBeenCalledTimes(2);
  } finally { log.mockRestore(); }
});

test("a different profile does not inherit a hidden role filter", async () => {
  const first={...person,movie_credits:[...person.movie_credits,{id:680,title:"Screenplay",roles:["Writer"]}]};
  const second={id:10205,name:"Sigourney Weaver",canonical_slug:"sigourney-weaver",movie_credits:[{id:348,title:"Alien",release_date:"1979-05-25",roles:["Actor: Ripley"]}]};
  axios.get.mockReset().mockResolvedValueOnce({data:first}).mockResolvedValueOnce({data:second});
  render(<MemoryRouter initialEntries={["/people/james-cameron"]}>
    <Link to="/people/sigourney-weaver">Next profile</Link>
    <Routes><Route path="/people/:personSlug" element={<PersonDetails/>}/></Routes>
  </MemoryRouter>);
  fireEvent.change(await screen.findByRole("combobox",{name:"Filter by role"}),{target:{value:"Director"}});
  fireEvent.click(screen.getByRole("link",{name:"Next profile"}));
  expect(await screen.findByRole("heading",{name:"Sigourney Weaver"})).toBeInTheDocument();
  expect(screen.queryByRole("combobox",{name:"Filter by role"})).not.toBeInTheDocument();
  expect(screen.getByRole("link",{name:"Open Alien"})).toBeInTheDocument();
  expect(axios.get).toHaveBeenCalledTimes(2);
});

test("numeric filmography rejects the wrong person and retries the same ID", async () => {
  axios.get.mockReset().mockResolvedValueOnce({data:{...person,id:999,name:"Wrong Person"}}).mockResolvedValueOnce({data:person});
  const log=jest.spyOn(console,"error").mockImplementation(()=>{});
  const page=<><PersonDetails/><LocationProbe/></>;
  try {
    render(<MemoryRouter initialEntries={["/person/2710"]}>
      <Routes><Route path="/person/:personId" element={page}/><Route path="/people/:personSlug" element={page}/></Routes>
    </MemoryRouter>);
    const button=await screen.findByRole("button",{name:"Try again"});
    expect(screen.getByTestId("location")).toHaveTextContent("/person/2710");
    expect(screen.queryByRole("heading",{name:"Wrong Person"})).not.toBeInTheDocument();
    fireEvent.click(button);
    expect(await screen.findByRole("heading",{name:person.name})).toBeInTheDocument();
    await waitFor(()=>expect(screen.getByTestId("location")).toHaveTextContent("/people/james-cameron"));
    expect(axios.get.mock.calls.map(([url])=>url)).toEqual([expect.stringMatching(/\/person\/2710\?view=metadata$/),expect.stringMatching(/\/person\/2710\?view=metadata$/)]);
  } finally { log.mockRestore(); }
});


test.each([1,60])("final SSR 429 waits %s seconds without remount retrying, then allows the exact route", async seconds => {
  const marker = document.createElement("script");
  marker.id = "reelbot-person-backoff";
  marker.type = "application/json";
  marker.textContent = JSON.stringify({path:"/people/james-cameron",retrySeconds:seconds});
  document.head.append(marker);
  jest.useFakeTimers();
  axios.get.mockReset().mockResolvedValue({data:person});
  try {
    render(<MemoryRouter initialEntries={["/people/james-cameron"]}><Routes><Route path="/people/:personSlug" element={<PersonDetails/>}/></Routes></MemoryRouter>);
    expect(axios.get).not.toHaveBeenCalled();
    const retry = screen.getByRole("button", {name:"Try again"});
    expect(retry).toBeDisabled();
    act(() => jest.advanceTimersByTime(seconds * 1000 - 1));
    expect(retry).toBeDisabled();
    act(() => jest.advanceTimersByTime(1));
    expect(retry).toBeEnabled();
    expect(axios.get).not.toHaveBeenCalled();
    fireEvent.click(retry);
    expect(await screen.findByRole("heading",{name:person.name})).toBeInTheDocument();
    expect(axios.get).toHaveBeenCalledTimes(1);
    expect(axios.get.mock.calls[0][0]).toMatch(/\/people\/resolve\/james-cameron\?view=metadata$/);
  } finally {
    marker.remove();
    jest.useRealTimers();
  }
});

test("in-site navigation to a different profile is not blocked by the document backoff", async () => {
  const marker = document.createElement("script");
  marker.id = "reelbot-person-backoff";
  marker.type = "application/json";
  marker.textContent = JSON.stringify({path:"/people/james-cameron",retrySeconds:60});
  document.head.append(marker);
  axios.get.mockReset().mockResolvedValue({data:{...person,id:10205,name:"Sigourney Weaver",canonical_slug:"sigourney-weaver"}});
  try {
    render(<MemoryRouter initialEntries={["/people/james-cameron"]}>
      <Link to="/people/sigourney-weaver">Next profile</Link>
      <Routes><Route path="/people/:personSlug" element={<PersonDetails/>}/></Routes>
    </MemoryRouter>);
    expect(axios.get).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("link",{name:"Next profile"}));
    expect(await screen.findByRole("heading",{name:"Sigourney Weaver"})).toBeInTheDocument();
    expect(axios.get).toHaveBeenCalledTimes(1);
  } finally { marker.remove(); }
});
