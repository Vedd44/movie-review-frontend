import React from "react";

export default function PickRequestContext({
  prompt, onEdit, onReset, filters = [], includeTheatrical = false, disabled = false,
}) {
  const request = typeof prompt === "string" ? prompt.trim() : "";
  return <div className="pick-request-context picker-request" role="group" aria-label="Your request">
    <div className="picker-request-copy">
      <span className="picker-request-label" aria-hidden="true">Your request</span>
      {request ? <p>{request}</p> : null}
      {filters.length ? <p className={request ? "picker-request-scope" : undefined}>{filters.join(" · ")}</p> : null}
      {!request && !filters.length ? <p>No specific request</p> : null}
      {includeTheatrical ? <span className="picker-request-scope">Search includes theater-only movies</span> : null}
    </div>
    <div className="picker-request-actions">
      <button type="button" disabled={disabled} onClick={onEdit}>Edit</button>
      {onReset ? <button type="button" disabled={disabled} onClick={onReset}>Start fresh</button> : null}
    </div>
  </div>;
}
