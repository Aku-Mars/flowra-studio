# Google OAuth Verification & Security Review Dossier: Flowra Studio

## 1. Application Overview

| Field | Value |
| :--- | :--- |
| **Application Name** | **Flowra Studio** |
| **Project Type** | Single-tenant Creator Automation & Content Publishing Suite |
| **Official Homepage** | `https://app.example.com/` |
| **Public Privacy Policy** | `https://app.example.com/privacy` |
| **Public Terms of Service** | `https://app.example.com/terms` |
| **Developer Contact** | `admin@example.com` / Lead Developer: Mars |
| **Hosting Environment** | Debian Dedicated Cloud Instance (Port 3100 via reverse proxy Nginx/Apache SSL) |

---

## 2. Authorized OAuth 2.0 Credentials & Endpoints

### Authorized JavaScript Origins
- `https://app.example.com`

### Authorized Redirect URIs
- `https://app.example.com/api/channels/youtube/callback` (Primary production callback)
- `https://app.example.com/api/auth/youtube/callback` (Legacy fallback route)

---

## 3. Justification for Requested Scopes

Flowra Studio requests the following Google OAuth 2.0 scopes strictly to deliver core creator productivity features:

### Scope 1: `https://www.googleapis.com/auth/youtube.upload`
- **User-Facing Purpose**: Allows video creators to upload and schedule videos and YouTube Shorts directly from the Flowra Studio dashboard.
- **Why this scope is essential**: Flowra is a video rendering and publishing pipeline that creates music lyric videos and optimized vertical shorts. Once rendered, the user requests Flowra to publish or schedule the video directly to their authenticated YouTube channel without needing to manually download large video files to their local disk and re-upload via YouTube Studio.
- **Data Accessed**: None prior to upload. Creates new video resources owned by the user.

### Scope 2: `https://www.googleapis.com/auth/youtube.readonly`
- **User-Facing Purpose**: Displays authenticated channel identity (channel name, thumbnail avatar, subscriber counts) and fetches the list of recent videos and user comments for creator monitoring.
- **Why this scope is essential**: Needed for channel switching inside Flowra and to confirm that the connected channel belongs to the authenticated user.
- **Data Accessed**: Read-only public channel information and public comments on the user's uploaded videos.

### Scope 3: `https://www.googleapis.com/auth/youtube.force-ssl`
- **User-Facing Purpose**: Allows creators to view, moderate, and post replies to comments on their YouTube videos directly from Flowra Studio's unified Comments section (`/comments`).
- **Why this scope is essential**: YouTube Data API v3 requires `youtube.force-ssl` to insert comment replies via `youtube.comments.insert` and `youtube.commentThreads.insert`.
- **Data Accessed**: Reads comment threads and inserts creator replies authorized explicitly by the user.

---

## 4. Google API Services User Data Policy Compliance

Flowra Studio strictly adheres to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the **Limited Use** requirements:

1. **No Data Transfer to Third Parties**: User data obtained through Google APIs is never shared, transferred, sold, or made accessible to third parties, advertising networks, or data brokers.
2. **No Human Access to Private Data**: Human employees or administrators do not read user YouTube data. Automated processing only executes upon explicit user actions (e.g., clicking "Balas Komentar" or "Upload Video").
3. **Local Encrypted Storage**: OAuth refresh tokens and access tokens are stored in a dedicated, isolated SQLite database (`flowra.db`) with file permissions restricted to the application service user.
4. **Data Deletion & Revocation**: Users can disconnect their channel at any time through the **Settings > Channels** tab. Disconnecting immediately revokes the token via Google's token revocation endpoint and purges all credentials from the local database.

---

## 5. Demonstration Video Walkthrough Script (for Google Reviewer)

When preparing the video demo requested by the Google Trust & Safety team:
1. **Show OAuth Consent Screen**:
   - Navigate to `https://app.example.com/settings`.
   - Click **Hubungkan Channel YouTube** (+ Connect YouTube Channel).
   - In the Google OAuth popup, clearly highlight the browser URL bar displaying the client ID and redirect URI (`https://app.example.com/api/channels/youtube/callback`).
2. **Show Channel Verification**:
   - Complete Google login and grant the requested permissions.
   - Show redirection back to Flowra Studio showing the connected channel avatar and name.
3. **Show Core Scopes in Action**:
   - **Upload Scope (`youtube.upload`)**: Navigate to **Upload Video**, select a draft video, click **Upload ke YouTube**, and show the uploaded video appearing in YouTube Studio.
   - **Comments Scope (`youtube.force-ssl` & `youtube.readonly`)**: Navigate to **Komentar** (`/comments`), select the connected channel, show public comment threads loading, and submit an inline reply showing instant synchronization to YouTube.
4. **Show Token Revocation / Disconnect**:
   - Return to **Settings**, click **Hapus Channel** (Disconnect), and confirm the account is unlinked.

---

## 6. Official Appeal Submission Template

*Copy-paste the response below into Google Cloud Console / Trust & Safety Form:*

```text
Dear Google Trust & Safety / OAuth Verification Team,

We are submitting Flowra Studio (https://app.example.com/) for OAuth verification review.

Application Name: Flowra Studio
Homepage: https://app.example.com/
Privacy Policy: https://app.example.com/privacy
Terms of Service: https://app.example.com/terms
Authorized Redirect URI: https://app.example.com/api/channels/youtube/callback

1. Scope Usage:
- youtube.upload: Allows creators using Flowra Studio to schedule and publish rendered videos directly to their own YouTube channel.
- youtube.readonly: Displays creator channel profile info and loads recent video metadata for channel management.
- youtube.force-ssl: Required by YouTube Data API v3 to read and post creator replies to comments on their videos directly from the Flowra Studio Comments dashboard.

2. User Data Protection:
We comply fully with the Google API Services User Data Policy, including Limited Use requirements. We do not sell, share, or monetize user data. Tokens are stored encrypted in a localized database and deleted immediately upon channel disconnection.

3. Demo Video:
A complete screencast demonstrating the OAuth flow (with visible URL bar and Client ID), video upload, and comment management features can be viewed at: [INSERT_YOUTUBE_UNLISTED_LINK]

Thank you for your review. Please let us know if additional documentation or technical demonstrations are required.

Sincerely,
Flowra Studio Engineering Team
admin@example.com
```
