import { activePoints } from "@/tools/geogrid/grid";
import { newScan, mergeResults, finishScan } from "@/tools/geogrid/scan";
import { mockRank, SAMPLE_BUSINESSES } from "@/tools/geogrid/providers/mock";
import { DEFAULT_ZOOM } from "@/tools/geogrid/providers/provider";

export function exampleScan() {
  const business = SAMPLE_BUSINESSES[0],
    keyword = "emergency plumber",
    createdAt = "2026-02-01T00:00:00.000Z";
  const grid = {
    size: 7,
    shape: "square" as const,
    center: { lat: business.lat, lng: business.lng },
    spacing: 1.4,
    disabled: [],
    unit: "mi" as const,
  };
  const scan = newScan({
    id: "example",
    runId: "example",
    business,
    keyword,
    createdAt,
    grid,
    zoom: DEFAULT_ZOOM,
    depth: 20,
    provider: "mock",
    device: "mobile",
  });
  return finishScan(
    mergeResults(scan, mockRank({ business, keyword, points: activePoints(grid), depth: 20, device: "mobile", at: createdAt })),
  );
}
export const copy = {
  "/local-rank-heatmap": {
    title: "Local Rank Heatmap for Google Maps | GoLeadMax",
    description:
      "See how your Google Maps rank changes across town. Explore a sample heatmap for a home service business and request your free local report.",
  },
  "/free-report": {
    title: "Free Local Rank Report for Google Maps | GoLeadMax",
    description:
      "Choose a service and enter your business details to see a Google Maps heatmap, compare nearby listings and download your local rank report.",
  },
};
export const answers = [
  [
    "How does a local rank heatmap work?",
    "A local rank heatmap shows how your listing moves up or down as the person searching changes location. We check the same search phrase from points around your business. Each dot shows where you appeared in the Google Maps results at that spot.",
  ],
  [
    "What’s in the report?",
    "You get a map of your rankings, a summary of where customers could find you and a comparison with nearby listings when available. Open the full report to explore individual locations, or download a PDF to review with the people who handle your marketing.",
  ],
  [
    "Who can use it?",
    "This report is for home service owners who travel to customers. If you run a plumbing company, repair water heaters or manage an HVAC team, use the map to see how your listing appears in the neighborhoods you want to serve.",
  ],
];
export const faq = [
  [
    "Which search phrase should I choose?",
    "Start with the service you most want to book. Try “drain cleaning” for a blocked sink or “AC repair” for a cooling problem. Use words a homeowner would type when they need help. The grid already accounts for the searcher’s location.",
  ],
  [
    "Why do rankings change across town?",
    "Google Maps can show different businesses depending on how close the searcher is to each listing and how well the listing matches the search. A result you see from your office can look quite different from the one a homeowner sees across town.",
  ],
  [
    "What does an empty ring mean?",
    "An empty ring means your listing didn’t appear within the results checked at that location. It can still appear farther down the list. Look for clusters of empty rings near the streets you serve, then open the full report to see which businesses appeared there.",
  ],
  [
    "Will I get an email?",
    "Your report opens in this browser after you submit the form. Save the page if you need to come back while the scan runs. You can copy a link or download the finished PDF yourself. This form sends no email or text messages.",
  ],
];
export function schema(origin: string, path: keyof typeof copy) {
  const org = { "@type": "Organization", name: "CEO929 Business Solutions", url: "https://ceo929.com" };
  return {
    "@context": "https://schema.org",
    "@graph": [
      org,
      { "@type": "WebSite", name: "GoLeadMax", url: origin + "/local-rank-heatmap", publisher: org },
      {
        "@type": "Service",
        name: "Google Maps local rank report",
        provider: org,
        url: origin + path,
        description: copy[path].description,
      },
      {
        "@type": "FAQPage",
        mainEntity: faq.map(([name, text]) => ({ "@type": "Question", name, acceptedAnswer: { "@type": "Answer", text } })),
      },
    ],
  };
}

export function requestPath(params: Record<string, string | string[] | undefined>) {
  const utm = new URLSearchParams();
  for (const name of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"]) {
    const value = params[name];
    if (typeof value === "string" && value) utm.set(name, value.slice(0, 120));
  }
  return "/free-report" + (utm.size ? "?" + utm : "");
}
