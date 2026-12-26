import React, { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import "./App.css";
import "./collectionsSeasonalShortcut.css";
import CollectionPreviewCard from "./components/CollectionPreviewCard";
import { COLLECTIONS, COLLECTION_CATEGORIES, getCollection } from "./collections";
import { buildBreadcrumbJsonLd, buildItemListJsonLd, usePageMetadata } from "./seo";
import { collectionCalendarDay, getNextCollectionBoundary, sortCollections } from "./collectionOrder";

const christmasShortcuts = ["family-christmas-movies", "christmas-movies-for-adults"].map(getCollection);

export default function CollectionsIndex() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [calendarDay, setCalendarDay] = useState(() => collectionCalendarDay());
  useEffect(() => {
    let timer;
    const refresh = () => {
      clearTimeout(timer);
      const now = Date.now();
      setCalendarDay(collectionCalendarDay(now));
      timer = setTimeout(refresh, getNextCollectionBoundary(now) - now + 20);
    };
    refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  // Late morning New York is always inside this calendar day, including DST changes.
  const orderedCollections = useMemo(() => sortCollections(COLLECTIONS, `${calendarDay}T16:00:00Z`), [calendarDay]);
  const activeCategory = COLLECTION_CATEGORIES.find(
    (category) => category.toLowerCase() === searchParams.get("category")
  ) || "All";

  // Use the existing New York seasonal calendar; leave filtered results focused.
  const showChristmasShortcuts = activeCategory === "All" &&
    calendarDay?.slice(5, 7) === "12" && christmasShortcuts.every(Boolean);

  const setActiveCategory = (category) => {
    const nextParams = new URLSearchParams(searchParams);
    if (category === "All") nextParams.delete("category");
    else nextParams.set("category", category.toLowerCase());
    // Keep category choices in history so Back restores the collection list.
    // Re-selecting the active chip must not add an identical history entry.
    if (nextParams.toString() !== searchParams.toString()) setSearchParams(nextParams);
  };

  const filteredCollections = useMemo(() => orderedCollections.filter((collection) =>
    activeCategory === "All" || collection.categories?.includes(activeCategory)
  ), [activeCategory, orderedCollections]);


  const structuredData = useMemo(() => [
    buildBreadcrumbJsonLd([{ name: "Home", path: "/" }, { name: "Collections", path: "/collections" }]),
    buildItemListJsonLd(orderedCollections.map((item) => ({ name: item.title, path: `/collections/${item.slug}` }))),
  ], [orderedCollections]);

  usePageMetadata({
    title: "Movie Collections by Mood, Genre & More | ReelBot",
    description: "Browse movie collections for every kind of night, from ’90s action and sci-fi to thrillers, comfort movies and more. Find something worth watching with ReelBot.",
    path: "/collections",
    structuredData,
  });

  return (
    <div className="browse-page collections-page">
      <div className="container browse-shell">
        <section className="collection-hero">
          <h1 className="browse-title">Movie collections</h1>
          <p className="collection-dek">Handpicked collections for every mood, genre, era, and kind of movie night.</p>
        </section>
        {showChristmasShortcuts ? (
          <nav className="collections-seasonal-shortcut" aria-labelledby="collections-christmas-heading">
            <h2 id="collections-christmas-heading">Christmas movie night</h2>
            <ul>
              {christmasShortcuts.map(({ slug, title }) => (
                <li key={slug}>
                  <Link to={`/collections/${slug}`} className="collections-filter-chip">
                    {title} <span aria-hidden="true">→</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
        <section className="collections-discovery" aria-label="Filter collections">
          <div className="collections-filter-row">
            <div className="collections-filter-chips" role="group" aria-label="Filter collections">
              {COLLECTION_CATEGORIES.map((category) => (
                <button key={category} type="button" aria-pressed={activeCategory === category} className={`collections-filter-chip${activeCategory === category ? " is-active" : ""}`} onClick={() => setActiveCategory(category)}>
                  {category}
                </button>
              ))}
            </div>
          </div>
          <p className="collections-result-count">{filteredCollections.length} {filteredCollections.length === 1 ? "collection" : "collections"}</p>
          <p className="collections-result-count">Seasonal picks first, then recent additions and A–Z.</p>
        </section>
        <div className="collections-index-grid">
          {filteredCollections.map((collection) => <CollectionPreviewCard key={collection.slug} collection={collection} />)}
        </div>

      </div>
    </div>
  );
}
