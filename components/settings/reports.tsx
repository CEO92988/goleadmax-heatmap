"use client";
import { useEffect, useState } from "react";
import { card } from "./parts";
export function ReportSettings() {
  const [settings, set] = useState<{ indexShares: boolean; dailyCap: number; ipCap: number; gridSize: number }>();
  const [message, say] = useState("");
  const url = "/api/settings/reports";
  useEffect(() => {
    fetch(url)
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then(set)
      .catch(() => say("Couldn’t load report settings. Refresh to retry."));
  }, []);
  return (
    <form
      className={card + " p-5 space-y-4"}
      onSubmit={async (e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        say("Saving…");
        const res = await fetch(url, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            indexShares: data.has("indexShares"),
            dailyCap: Number(data.get("dailyCap")),
            ipCap: Number(data.get("ipCap")),
            gridSize: Number(data.get("gridSize")),
          }),
        }).catch(() => null);
        say(res?.ok ? "Saved" : "Couldn’t save. Check your limits and try again.");
      }}
    >
      <h2 className="text-h2">Public reports</h2>
      {settings && (
        <>
          <label className="block">
            <input name="indexShares" type="checkbox" defaultChecked={settings.indexShares} /> Publish all active workspace share links in
            the sitemap and allow search indexing, including future reports.
          </label>
          <div className="flex flex-wrap gap-4">
            {(
              [
                ["dailyCap", "Reports per day"],
                ["ipCap", "Per IP per day"],
                ["gridSize", "Grid width"],
              ] as const
            ).map(([key, label]) => (
              <label key={key}>
                {label}
                <input
                  className="block rounded-lg border p-2"
                  required
                  name={key}
                  type="number"
                  min={key === "gridSize" ? 3 : 0}
                  step={key === "gridSize" ? 2 : 1}
                  max={key === "gridSize" ? 21 : 10000}
                  defaultValue={settings[key]}
                />
              </label>
            ))}
          </div>
          <button className="cursor-pointer underline" disabled={message === "Saving…"}>
            Save report settings
          </button>
        </>
      )}
      <span role="status"> {message}</span>
    </form>
  );
}
