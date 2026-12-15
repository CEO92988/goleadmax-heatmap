"use client";
import { useState } from "react";
const fields = [
  ["name", "Your name", "name", "text"],
  ["business", "Business name on Google", "organization", "text"],
  ["email", "Email", "email", "email"],
  ["phone", "Phone", "tel", "tel"],
  ["city", "City", "address-level2", "text"],
  ["state", "State", "address-level1", "text"],
  ["keyword", "What would a customer search for?", "off", "text"],
];
export function ReportForm() {
  const [keyword, choose] = useState(""),
    [busy, wait] = useState(false),
    [error, say] = useState(""),
    [errors, mark] = useState<Record<string, string[]>>({});
  return (
    <form
      id="request"
      method="post" action="/api/public/leads"
      className="gl-form"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        const form = e.currentTarget,
          data = new FormData(form);
        const query = new URLSearchParams(location.search);
        for (const key of ["utm_campaign", "utm_medium", "utm_source", "utm_term", "utm_content"])
          if (query.has(key)) data.set(key, query.get(key)!.slice(0, 120));
        wait(true);
        say("");
        mark({});
        try {
          const response = await fetch("/api/public/leads", {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({ ...Object.fromEntries(data), consent: data.has("consent") }),
          });
          const result = await response.json();
          if (response.ok) {
            location.assign(result.location);
            return;
          }
          mark(result.fields || {});
          say(result.error);
          const invalid = form.elements.namedItem(Object.keys(result.fields || {})[0]);
          if (invalid instanceof HTMLInputElement) invalid.focus();
        } catch {
          say("Connection interrupted. Please try again.");
        }
        wait(false);
      }}
    >
      {fields.map(([name, label, autoComplete, type]) => (
        <label key={name}>
          {label}
          <input
            name={name}
            autoComplete={autoComplete}
            type={type}
            required
            maxLength={type === "email" ? 254 : 120}
            aria-invalid={!!errors[name]}
            aria-describedby={errors[name] ? name + "-error" : undefined}
            {...(name === "keyword" ? { value: keyword, onChange: (e) => choose(e.target.value) } : {})}
          />
          {errors[name] && <small id={name + "-error"}>{errors[name][0]}</small>}
        </label>
      ))}
      <div className="gl-chips">
        {["Plumber", "Emergency plumber", "Drain cleaning", "AC repair", "HVAC installation", "Water heater repair"].map((q) => (
          <button key={q} type="button" aria-pressed={q === keyword} onClick={() => choose(q)}>
            {q}
          </button>
        ))}
      </div>
      <label hidden>
        Website
        <input name="website" tabIndex={-1} autoComplete="off" />
      </label>
      <label className="gl-consent">
        <input type="checkbox" required name="consent" value="yes" /> I agree that CEO929 Business Solutions can store my details to prepare this
        report. No email or SMS will be sent.{errors.consent && <small>{errors.consent[0]}</small>}
      </label>
      {error && <small role="alert">{error}</small>}
      <button className="gl-cta" disabled={busy}>
        {busy ? "Finding your business…" : "Get my free report"}
      </button>
    </form>
  );
}
