import React from "react";
import { buildAvailabilityLink } from "../streamingLinks";

const GROUPS = [
  ["subscription", "Stream"],
  ["rent", "Rent"],
  ["buy", "Buy"],
  ["free", "Free or with ads"],
];

export default function PickViewingOptions({ movie, availability }) {
  const region = /^[A-Z]{2}$/.test(availability?.region || "") ? availability.region : "";
  const groups = region ? GROUPS.map(([key, label]) => ({
    key, label,
    names: [...new Set((Array.isArray(availability[key]) ? availability[key] : [])
      .map((item) => typeof item?.name === "string" ? item.name.trim() : "").filter(Boolean))],
  })).filter((group) => group.names.length) : [];
  const id = Number(movie?.id);
  const link = Number.isSafeInteger(id) && id > 0
    ? buildAvailabilityLink(`https://www.themoviedb.org/movie/${id}/watch${region ? `?locale=${region}` : ""}`)
    : null;

  return (
    <details className="pick-viewing-options">
      <summary>Where to Watch <span aria-hidden="true">⌄</span></summary>
      <div className="pick-viewing-options-content">
        {groups.length > 0 ? (
          <>
            <p>Reported for {region === "US" ? "the United States" : region}. Availability may change.</p>
            <dl>
              {groups.map(({ key, label, names }) =>
                <div key={key}><dt>{label}</dt><dd>{names.join(", ")}</dd></div>)}
            </dl>
          </>
        ) : <p>Viewing options couldn’t be confirmed here.</p>}
        {link ? (
          <a href={link.href} target="_blank" rel="noopener noreferrer">Check current options on TMDB <span aria-hidden="true">↗</span><span className="rb-editorial-visually-hidden"> (opens in a new tab)</span></a>
        ) : null}
        {groups.length > 0 ? <p className="pick-viewing-attribution">Provider data from JustWatch via TMDB.</p> : null}
      </div>
    </details>
  );
}
