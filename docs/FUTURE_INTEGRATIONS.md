# Flowra Future Implementation Notes

This document is a product and engineering backlog for future public launch
work. It is not a statement that these integrations are currently enabled.

## Terms And Conditions

### Goal

Publish public legal pages before enabling broader user registration, paid
subscriptions, TikTok production integration, or Instagram publishing.

### Pages

- `https://app.example.com/terms`
- `https://app.example.com/privacy`
- `https://app.example.com/refund`
- `https://app.example.com/contact` or a support email page

### Terms content checklist

- Flowra service description and acceptable use.
- Account, password, session, and API key responsibilities.
- YouTube, TikTok, Instagram, and third-party platform dependency disclaimer.
- User ownership and license to uploaded media.
- Prohibited content, copyright, impersonation, spam, and abuse.
- Subscription plans, usage limits, expiry, manual payment verification, and
  future payment gateway terms.
- Cancellation, refund, failed payment, chargeback, and service suspension.
- Availability, maintenance, queue delays, provider outages, and limitations.
- Account termination and data deletion request process.
- Governing law and contact information.

### Privacy content checklist

- Account fields collected: username, email, password hash, and role.
- Uploaded media, metadata, task history, activity log, and usage counters.
- OAuth tokens and provider account identifiers, encrypted at rest where used.
- TikTok/Instagram data requested only after explicit user authorization.
- Purpose, retention, deletion, subprocessors, and international transfers.
- Cookies/local storage, session behavior, signed media URLs, and analytics.
- User rights and a contact channel for privacy requests.

### Acceptance criteria

- Legal pages are reachable publicly and linked from login, landing, and billing.
- TikTok/Instagram developer portals use the exact published URLs.
- Legal revision date and version are visible.
- Privacy and deletion requests have an owner and response process.

## TikTok API Production

### Current state

- Isolated Login Kit sandbox test exists at `/tiktok-sandbox.html`.
- Sandbox callback uses `user.info.basic` and does not persist the access token.
- Existing `/api/shorts` URL downloader is separate and is not an official TikTok
  OAuth publishing integration.

### Planned production architecture

1. Create a separate TikTok Production app configuration.
2. Use Login Kit Web with a production callback, for example:
   `https://app.example.com/api/auth/tiktok/callback`.
3. Request only approved scopes required by the active product.
4. Store TikTok access and refresh tokens encrypted at rest, scoped to the
   Flowra user and TikTok open ID.
5. Add connect, status, disconnect, revoke, and token-refresh services.
6. Add Content Posting API only after the app is approved for `video.publish` or
   the appropriate upload scope.
7. Query creator info before direct post and honor the creator's available
   privacy/duration options.
8. Use verified Flowra media URLs or approved upload transfer flow.
9. Persist publish ID/status separately from the existing YouTube task state.
10. Add webhook/polling reconciliation, retry limits, idempotency, and audit log.

### Do not do

- Do not automate TikTok website login.
- Do not store TikTok password, OTP, browser cookie, or session cookie.
- Do not treat a browser redirect alone as proof of successful publishing.
- Do not request scopes that are not demonstrated in the review video.
- Do not mix sandbox tokens with production tokens.

### TikTok review checklist

- App icon, description, Terms URL, Privacy URL, and platform are complete.
- Demo video shows the exact `app.example.com` interface and full flow.
- Every selected product and scope is visible in the demo.
- Sandbox target users are configured for pre-review testing.
- Production draft is submitted only after the integration is actually live.

## Instagram API

### Recommended product path

Use Meta's official Instagram Graph API for professional Instagram accounts,
connected through a Facebook Page and Meta App. Do not automate the Instagram
website or use private mobile endpoints.

### Planned architecture

1. Create a Meta developer app and configure production/privacy settings.
2. Add the Instagram Graph API product and required permissions.
3. Implement Meta OAuth with a state-bound callback.
4. Verify that the user owns or administers the connected Facebook Page and
   Instagram Professional account.
5. Store long-lived/page access tokens encrypted at rest.
6. Add account connect, status, disconnect, revoke, and token refresh flows.
7. Implement media container creation, status polling, and publish finalization.
8. Support only documented media types, aspect ratios, duration, caption, and
   hashtag limits.
9. Add idempotency keys and a provider publish record separate from YouTube.
10. Add webhook or polling reconciliation, failure states, and retry policy.

### Permission and review checklist

- Request only permissions required by the selected Instagram features.
- Confirm whether Instagram publishing review is required for the account type.
- Provide Terms, Privacy, deletion callback, and data deletion instructions.
- Record Meta App ID/configuration without committing secrets.
- Test with a dedicated developer/test account before production approval.

### Instagram safety rules

- Never collect Instagram passwords or 2FA codes.
- Never store raw access tokens in SQLite settings, logs, browser storage, or URLs.
- Do not publish without explicit user action and a visible confirmation state.
- Respect provider rate limits and content policy.
- Preserve a provider-side post ID and allow reconciliation when a request times out.

## Shared Integration Work

- Add provider-neutral `connected_accounts` and `provider_posts` tables only when
  the first production provider is approved.
- Add encrypted token envelope versioning and planned key rotation.
- Add provider-scoped API keys and least-privilege integration permissions.
- Add external webhook signature verification and replay protection.
- Add product-specific audit events without storing provider secrets.
- Add end-to-end tests with sandbox accounts and no real customer content.
