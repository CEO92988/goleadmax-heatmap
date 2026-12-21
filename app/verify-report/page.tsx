import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Verify your report request",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export const dynamic = "force-dynamic";

export default async function VerifyReport({ searchParams }: {
  searchParams: Promise<{ token?: string; sent?: string; error?: string }>;
}) {
  const { token, sent, error } = await searchParams;
  const valid = !!token && /^[A-Za-z0-9_-]{32}$/.test(token);
  const message = error === "limit" ? "The report limit has been reached. Please try again later."
    : error === "unavailable" ? "Reports are temporarily unavailable. Please request a new link later."
    : "This link is invalid, expired, or already used. Please request a new link.";
  return (
    <main style={{ maxWidth: 560, margin: "12vh auto", padding: 24 }}>
      {valid ? <>
        <h1>Confirm your email</h1>
        <p>Continue to create the local rank report you requested.</p>
        <form method="post" action="/api/public/verify-report">
          <input type="hidden" name="token" value={token} />
          <button className="gl-cta" type="submit">Confirm and open my report</button>
        </form>
      </> : sent === "1" ? <>
        <h1>Check your email</h1>
        <p>If your request is eligible, you’ll receive a verification link shortly. The link expires in 20 minutes.</p>
        <a href="/free-report">Return to the report form</a>
      </> : <>
        <h1>Report verification</h1>
        <p role="alert">{message}</p>
        <a href="/free-report">Request a new report</a>
      </>}
    </main>
  );
}
