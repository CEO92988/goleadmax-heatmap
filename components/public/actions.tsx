"use client";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { startReceiptChecks } from "./receipt-poll";
export function Poll({ bookingHref }: { bookingHref: string }) {
  const router = useRouter();
  const [paused, setPaused] = useState(false);
  useEffect(() => startReceiptChecks(() => router.refresh(), () => setPaused(true)), [router]);
  return (
    <>
      <p role="status">
        {paused
          ? "Automatic checks paused. You can check this page again or book a review for help."
          : "This page checks for a report available to this browser for up to five minutes."}
      </p>
      <p>For a request made earlier, reopen its original tab in the same browser within 24 hours. Keep cookies enabled.</p>
      <div className="gl-actions">
        <button type="button" onClick={() => router.refresh()}>Check again</button>
        <a className="gl-cta" href={bookingHref}>Book a review</a>
      </div>
    </>
  );
}
export function Copy({ value, label }: { value: string; label: string }) {
  const [message, say] = useState("");
  return (
    <>
      <button
        type="button"
        className="cursor-pointer underline"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            say("Copied");
          } catch {
            say("Select the text to copy it manually.");
          }
        }}
      >
        {label}
      </button>
      {message && (
        <span role="status">
          {message}
          {message !== "Copied" && <textarea readOnly value={value} onFocus={(e) => e.currentTarget.select()} aria-label={label} />}
        </span>
      )}
    </>
  );
}
