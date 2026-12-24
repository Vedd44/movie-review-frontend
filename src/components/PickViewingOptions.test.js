import { fireEvent, render, screen, within } from "@testing-library/react";
import PickViewingOptions from "./PickViewingOptions";
import EditorialBackdrop, { getEditorialBackdrop } from "./EditorialBackdrop";

test("uses grouped offers and the verified movie ID without leaving the recommendation", () => {
  const { container } = render(<PickViewingOptions movie={{ id: 55 }} availability={{
    region: "CA",
    link: "https://unverified.invalid/",
    subscription: [{ name: "A platform" }, { name: "A platform" }],
    rent: [{ name: "A rental store" }],
    free: [{ name: "An ad-supported platform" }],
  }} />);
  const panel = container.querySelector("details");
  expect(panel).not.toHaveAttribute("open");
  fireEvent.click(screen.getByText("Where to Watch"));
  expect(panel).toHaveAttribute("open");
  expect(within(panel).getByText(/Reported for CA/)).toBeVisible();
  expect(within(panel).getAllByText("A platform")).toHaveLength(1);
  expect(within(panel).getByText("Free or with ads")).toBeVisible();
  expect(within(panel).getByRole("link")).toHaveAttribute("href", "https://www.themoviedb.org/movie/55/watch?locale=CA");
});

test("does not imply no availability or guess a region when data cannot be confirmed", () => {
  render(<PickViewingOptions movie={{ id: 23 }} availability={{ subscription: [{ name: "Not verified" }] }} />);
  fireEvent.click(screen.getByText("Where to Watch"));
  expect(screen.getByText("Viewing options couldn’t be confirmed here.")).toBeVisible();
  expect(screen.queryByText("Not verified")).not.toBeInTheDocument();
  expect(screen.getByRole("link")).toHaveAttribute("href", "https://www.themoviedb.org/movie/23/watch");
});

test("the decorative still cannot load an arbitrary source and collapses if the image breaks", () => {
  expect(getEditorialBackdrop("https://unverified.invalid/test.jpg")).toBe("");
  expect(getEditorialBackdrop("/good.webp")).toBe("/good.webp");
  const { container } = render(<EditorialBackdrop path="/good.webp" />);
  const art = container.querySelector("img");
  expect(art).toHaveAttribute("alt", "");
  fireEvent.error(art);
  expect(container.querySelector(".rb-editorial-backdrop")).toHaveClass("is-unavailable");
  expect(container.querySelector("img")).toBeNull();
});
