"use client";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
export function Poll() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 10000);
    return () => clearInterval(timer);
  }, [router]);
  return (
    <p role="status">While we prepare your report, this page updates automatically. Use this browser to check back within 24 hours.</p>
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
