import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime.js";
import { Frame } from "../components/public/frame";
import ShareLayout from "../app/share/layout";
import Result from "../app/free-report/r/[leadToken]/page";
import { ReportForm } from "../components/public/form";

test("public and share footers expose the deployed source link", () => {
  const previous = process.env.SOURCE_URL;
  try {
    for (const override of ["", "https://example.test/source"]) {
      process.env.SOURCE_URL = override;
      const url = override || "https://github.com/CEO92988/goleadmax-heatmap";
      for (const layout of [Frame, ShareLayout]) {
        const markup = renderToStaticMarkup(createElement(layout, null, "Report"));
        const footer = markup.match(/<footer[^>]*>(.*?)<\/footer>/)?.[1];
        assert.ok(footer);
        assert.ok(footer.includes(`href="${url}"`));
        assert.ok(footer.includes(">Source code (AGPL-3.0)</a>"));
      }
    }
  } finally {
    if (previous === undefined) delete process.env.SOURCE_URL;
    else process.env.SOURCE_URL = previous;
  }
});

test("an unbound receipt renders a generic confirmation without a report", async () => {
  const result = await Result({
    params: Promise.resolve({ leadToken: "a".repeat(32) }),
    searchParams: Promise.resolve({}),
  });
  const markup = renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: {} as React.ContextType<typeof AppRouterContext> }, result));
  assert.match(markup, /Request received/);
  assert.doesNotMatch(markup, /already|duplicate|scan is in progress/i);
  assert.doesNotMatch(markup, /\/share\//);
  assert.match(markup, /up to five minutes/);
  assert.match(markup, /original tab/);
  assert.match(markup, /Check again/);
  assert.doesNotMatch(markup, /While we prepare your report/);
});

test("public header and receipt recovery use the configured booking destination", async () => {
  const previous = process.env.BOOKING_URL;
  const destination = "https://calendar.example.test/review";
  process.env.BOOKING_URL = destination;
  try {
    const result = await Result({
      params: Promise.resolve({ leadToken: "b".repeat(32) }),
      searchParams: Promise.resolve({}),
    });
    const markup = renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: {} as React.ContextType<typeof AppRouterContext> }, result));
    assert.equal(markup.split(`href="${destination}"`).length - 1, 2);
    assert.doesNotMatch(markup, /href="https:\/\/ceo929\.com\/booking"/);
  } finally {
    if (previous === undefined) delete process.env.BOOKING_URL;
    else process.env.BOOKING_URL = previous;
  }
});

test("a known offline form offers a review without collecting details it cannot save", () => {
  const markup = renderToStaticMarkup(createElement(ReportForm, {
    available: false,
    bookingHref: "https://calendar.example.test/review",
  }));
  assert.match(markup, /Reports are temporarily unavailable/);
  assert.match(markup, /href="https:\/\/calendar\.example\.test\/review"/);
  assert.doesNotMatch(markup, /<(?:form|input)\b/);
});

test("the available report form explains contact use and link access without promising messages", () => {
  const markup = renderToStaticMarkup(createElement(ReportForm));
  assert.match(markup, /action="\/api\/public\/leads"/);
  assert.match(markup, /name="consent"/);
  assert.match(markup, /No email or SMS will be sent/);
  assert.match(markup, /Anyone with its share link can view the business rankings/);
});
