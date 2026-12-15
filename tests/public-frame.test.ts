import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime.js";
import { Frame } from "../components/public/frame";
import ShareLayout from "../app/share/layout";
import Result from "../app/free-report/r/[leadToken]/page";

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
});
