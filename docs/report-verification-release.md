# Public report verification release

The public report form sends a single-use, 20-minute email link. An explicit confirmation opens the report and only then permits a scan. The dashboard separately records a human review of the business match. Email verification proves mailbox control, not business ownership.

## Before release

1. Configure the trusted HTTPS `PUBLIC_SITE_URL`, an onboarded `EMAIL_FROM`, the Cloudflare `EMAIL` binding, a strong `HEATMAPSEO_SECRET`, and the existing `LEAD_WORKSPACE_ID`. Do not put secrets in source control.
2. Apply the additive D1 migration `0022_report_verification.sql` after reviewing the target database and backup. Existing leads remain unreviewed.
3. Verify the email domain and send a test to an authorized mailbox. Confirm the link opens the intended public host, expires, cannot be reused, and never starts a scan before confirmation.
4. In Leads, review the business listing and contact match against a public source. Record the source before marking a match. Keep unreviewed records out of outreach.
5. Test the existing spend caps, public form, private receipt, and report sharing on staging. Obtain release approval before deploying.

The public response intentionally does not reveal whether an address was recently requested or throttled. A missing or failing mail binding prevents report creation. Verification emails contain no marketing enrollment.
