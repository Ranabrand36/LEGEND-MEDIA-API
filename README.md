# LEGEND MEDIA API

Vercel-ready REST API for audio/video search. Search results are prioritized in this order:

1. **YouTube** — primary search provider (requires a YouTube Data API v3 key).
2. **SoundCloud** — audio search fallback (optional; requires a valid SoundCloud OAuth access token).
3. **Internet Archive** — fallback for audio and video, with a separate endpoint that lists matching media files.

Results from an earlier provider are kept first. The API only queries later providers when the earlier provider returns fewer results than requested.

## Important playback and rights notes

- YouTube results include metadata and the canonical watch URL. This project does **not** extract protected YouTube audio/video streams or manufacture direct download links.
- SoundCloud results include a track permalink and playback availability metadata. The search endpoint does not bypass SoundCloud restrictions or expose arbitrary downloads.
- Internet Archive can list direct media file URLs. Review the item's rights/license information before downloading, sharing, or re-uploading any file. A file being present on Archive.org does not automatically mean it is public domain or freely reusable.
- The project does not proxy, store, or re-host media bytes.

## Deploy to Vercel

1. Import this GitHub repository into Vercel.
2. Select **Other** as the framework preset (or let Vercel detect the API functions).
3. Configure environment variables as needed:

| Variable | Required | Purpose |
|---|---|---|
| \`YOUTUBE_API_KEY\` | Recommended | Enables YouTube-first search through YouTube Data API v3 |
| \`SOUNDCLOUD_ACCESS_TOKEN\` | Optional | Enables SoundCloud audio fallback |
| \`API_KEY\` | Recommended for public deployment | Protects endpoints using the \`x-api-key\` request header |
| \`CORS_ORIGIN\` | Optional | Allowed browser origin; defaults to \`*\` |

Do not commit real API keys or OAuth tokens to GitHub. Add them only in Vercel Project Settings → Environment Variables.

SoundCloud OAuth access tokens expire (approximately one hour according to SoundCloud's current API guide), so the configured token must be refreshed when it expires. For a production deployment with automatic token renewal across serverless instances, add a persistent token store; this starter deliberately does not pretend an in-memory token cache is reliable across Vercel cold starts.

## Endpoints

All endpoints use \`GET\`. When \`API_KEY\` is configured, pass it as \`x-api-key: YOUR_KEY\`.

| Endpoint | Description |
|---|---|
| \`/api/health\` | Health and provider configuration status |
| \`/api/search?q=Faded&type=song\` | General search; \`type\` can be \`song\` or \`video\` |
| \`/api/song?q=Faded&limit=5\` | Audio search |
| \`/api/video?q=Big%20Buck%20Bunny&limit=5\` | Video search |
| \`/api/download?provider=archive.org&id=ITEM_ID&type=song\` | Lists matching Archive.org audio files |
| \`/api/download?provider=archive.org&id=ITEM_ID&type=video\` | Lists matching Archive.org video files |

\`limit\` can be from 1 to 10 (default 5). The API returns at most that many results after provider fallback.

For Archive.org downloads, the response includes `downloadUrl` for the first matching file. To select a particular returned file, pass its exact filename as `file`. Add `redirect=1` to make the API respond with an HTTP 302 redirect to that direct file URL:

```text
/api/download?provider=archive.org&id=ITEM_ID&type=song
/api/download?provider=archive.org&id=ITEM_ID&type=song&file=TRACK.mp3
/api/download?provider=archive.org&id=ITEM_ID&type=song&file=TRACK.mp3&redirect=1
```

The redirect sends the user to the provider-hosted file. Vercel does not proxy or store the media bytes.

## Example requests

\`\`\`bash
curl "https://YOUR-PROJECT.vercel.app/api/health"
curl "https://YOUR-PROJECT.vercel.app/api/song?q=Faded&limit=5"
curl "https://YOUR-PROJECT.vercel.app/api/video?q=Big%20Buck%20Bunny"
curl "https://YOUR-PROJECT.vercel.app/api/download?provider=archive.org&id=ITEM_ID&type=song"
\`\`\`

With API protection enabled:

\`\`\`bash
curl -H "x-api-key: YOUR_KEY" \
  "https://YOUR-PROJECT.vercel.app/api/song?q=Faded"
\`\`\`

## Example response

\`\`\`json
{
  "success": true,
  "query": "Faded",
  "type": "song",
  "count": 5,
  "providers": [
    { "provider": "youtube", "status": "ok", "count": 5 }
  ],
  "results": []
}
\`\`\`

## Local development

Node.js 20 or newer is recommended.

\`\`\`bash
npm install
npx vercel dev
\`\`\`

Copy \`.env.example\` to \`.env.local\`, add your own credentials, and run the local server.

Run syntax checks:

\`\`\`bash
npm run check
\`\`\`

## LEGEND-MD integration

Use \`results\` to show selectable search entries. Keep the \`provider\` and \`id\` fields for the chosen result. Only Archive.org items are currently supported by the \`/api/download\` file-list endpoint. YouTube and SoundCloud entries provide provider playback/permalink URLs instead of direct file downloads.

## License

MIT. Provider APIs, content, and media remain subject to their own terms and licenses.
