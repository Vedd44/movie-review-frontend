import React, { useState } from "react";

export const getEditorialBackdrop = (path) =>
  typeof path === "string" && /^\/[A-Za-z0-9_-]+\.(?:jpe?g|png|webp)$/i.test(path) ? path : "";

export default function EditorialBackdrop({ path }) {
  const [failed, setFailed] = useState(false);
  if (!path) return null;

  return (
    <div className={`rb-editorial-backdrop${failed ? " is-unavailable" : ""}`} aria-hidden="true">
      {!failed && <img
        src={`https://image.tmdb.org/t/p/w780${path}`}
        srcSet={`https://image.tmdb.org/t/p/w780${path} 780w, https://image.tmdb.org/t/p/w1280${path} 1280w`}
        sizes="(max-width: 780px) 100vw, 1160px"
        alt=""
        width="1280"
        height="720"
        decoding="async"
        onError={() => setFailed(true)}
      />}
    </div>
  );
}
