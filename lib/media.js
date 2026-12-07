const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 10;
const PROVIDER_TIMEOUT_MS = 6500;

function readQueryValue(value) {
  return Array.isArray(value) ? value[0] : value;
}

function clean(value, maxLength = 180) {
  return String(readQueryValue(value) ?? "").trim().slice(0, maxLength);
}

function parseLimit(value) {
  const parsed = Number.parseInt(clean(value, 3), 10);
  if (!Number.isFinite(parsed)) return DEFAULT_LIMIT;
  return Math.min(MAX_LIMIT, Math.max(1, parsed));
}

function json(res, statusCode, body) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  return res.end(JSON.stringify(body));
}

function formatDuration(totalSeconds) {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return null;
  const seconds = Math.floor(totalSeconds);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = seconds % 60;
  return hours
    ? hours + ":" + String(minutes).padStart(2, "0") + ":" + String(remainder).padStart(2, "0")
    : minutes + ":" + String(remainder).padStart(2, "0");
}

function parseIsoDuration(value = "") {
  const match = String(value).match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!match) return null;
  return Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0);
}

async function fetchJson(url, options = {}, timeoutMs = PROVIDER_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "User-Agent": "LEGEND-MEDIA-API/1.1",
        ...(options.headers || {})
      }
    });
    if (!response.ok) {
      const error = new Error("Provider returned HTTP " + response.status);
      error.status = response.status;
      throw error;
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function searchYouTube(query, type, limit) {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) return { status: "not_configured", results: [] };

  const searchUrl = new URL("https://www.googleapis.com/youtube/v3/search");
  searchUrl.search = new URLSearchParams({
    part: "snippet",
    q: query,
    type: "video",
    maxResults: String(limit),
    safeSearch: "strict",
    key: apiKey
  });

  const searchData = await fetchJson(searchUrl.toString());
  const ids = (searchData.items || [])
    .map((item) => item.id?.videoId)
    .filter(Boolean);

  if (!ids.length) return { status: "ok", results: [] };

  const detailsUrl = new URL("https://www.googleapis.com/youtube/v3/videos");
  detailsUrl.search = new URLSearchParams({
    part: "contentDetails,statistics",
    id: ids.join(","),
    key: apiKey
  });
  const detailsData = await fetchJson(detailsUrl.toString());
  const detailsById = new Map((detailsData.items || []).map((item) => [item.id, item]));

  const results = (searchData.items || []).map((item) => {
    const id = item.id?.videoId;
    const detail = detailsById.get(id);
    const durationSeconds = parseIsoDuration(detail?.contentDetails?.duration || "");
    return {
      id,
      provider: "youtube",
      type,
      title: item.snippet?.title || "Untitled",
      creator: item.snippet?.channelTitle || null,
      thumbnail: item.snippet?.thumbnails?.high?.url || item.snippet?.thumbnails?.medium?.url || null,
      durationSeconds,
      duration: formatDuration(durationSeconds),
      url: "https://www.youtube.com/watch?v=" + encodeURIComponent(id),
      views: detail?.statistics?.viewCount || null,
      downloadable: false,
      availability: "YouTube playback link only; this API does not extract protected streams."
    };
  });

  return { status: "ok", results };
}

async function searchSoundCloud(query, limit) {
  const accessToken = process.env.SOUNDCLOUD_ACCESS_TOKEN;
  if (!accessToken) return { status: "not_configured", results: [] };

  const url = new URL("https://api.soundcloud.com/tracks");
  url.search = new URLSearchParams({
    q: query,
    access: "playable",
    limit: String(limit),
    linked_partitioning: "true"
  });
  const data = await fetchJson(url.toString(), {
    headers: { Authorization: "OAuth " + accessToken }
  });

  const tracks = Array.isArray(data) ? data : (data.collection || []);
  return {
    status: "ok",
    results: tracks.slice(0, limit).map((track) => {
      const durationSeconds = Number.isFinite(track.duration) ? Math.floor(track.duration / 1000) : null;
      return {
        id: track.urn || String(track.id),
        provider: "soundcloud",
        type: "song",
        title: track.title || "Untitled",
        creator: track.user?.username || track.publisher_metadata?.artist || null,
        thumbnail: track.artwork_url || track.user?.avatar_url || null,
        durationSeconds,
        duration: formatDuration(durationSeconds),
        url: track.permalink_url || null,
        playable: track.access === "playable" || Boolean(track.streamable),
        downloadable: false,
        availability: "SoundCloud playback/permalink only; direct file downloads are not exposed by this endpoint."
      };
    })
  };
}

async function searchInternetArchive(query, type, limit) {
  const mediaType = type === "video" ? "movies" : "audio";
  const url = new URL("https://archive.org/advancedsearch.php");
  const safeQuery = query.replace(/[{}\[\]"\\]/g, " ");
  url.search = new URLSearchParams({
    q: "(" + safeQuery + ") AND mediatype:" + mediaType,
    fl: "identifier,title,creator,year,licenseurl,rights",
    rows: String(limit),
    page: "1",
    output: "json"
  });
  const data = await fetchJson(url.toString());
  const docs = data.response?.docs || [];

  return {
    status: "ok",
    results: docs.map((item) => ({
      id: item.identifier,
      provider: "archive.org",
      type,
      title: item.title || item.identifier,
      creator: Array.isArray(item.creator) ? item.creator.join(", ") : (item.creator || null),
      year: item.year || null,
      thumbnail: "https://archive.org/services/img/" + encodeURIComponent(item.identifier),
      url: "https://archive.org/details/" + encodeURIComponent(item.identifier),
      licenseUrl: item.licenseurl || null,
      rights: item.rights || null,
      downloadable: true,
      availability: "File listing is available; check the item's rights and license before use."
    }))
  };
}

async function searchMedia(query, type, limit) {
  const providerStatus = [];
  const results = [];

  // Result order is YouTube first, then SoundCloud for audio, then Internet Archive.
  const providers = type === "song"
    ? [
        ["youtube", () => searchYouTube(query, type, limit)],
        ["soundcloud", () => searchSoundCloud(query, limit)],
        ["archive.org", () => searchInternetArchive(query, type, limit)]
      ]
    : [
        ["youtube", () => searchYouTube(query, type, limit)],
        ["archive.org", () => searchInternetArchive(query, type, limit)]
      ];

  for (const [name, search] of providers) {
    if (results.length >= limit) break;
    try {
      const response = await search();
      if (response.status === "not_configured") {
        providerStatus.push({ provider: name, status: "not_configured", count: 0 });
        continue;
      }
      const remaining = Math.max(0, limit - results.length);
      const nextResults = response.results.slice(0, remaining);
      results.push(...nextResults);
      providerStatus.push({ provider: name, status: "ok", count: nextResults.length });
    } catch (error) {
      providerStatus.push({
        provider: name,
        status: "error",
        message: error.name === "AbortError" ? "Provider timed out." : "Provider request failed."
      });
    }
  }

  return {
    success: true,
    query,
    type,
    count: results.length,
    providers: providerStatus,
    results
  };
}

async function getArchiveFiles(identifier, type) {
  if (!/^[a-zA-Z0-9._-]{1,120}$/.test(identifier)) {
    const error = new Error("Invalid Internet Archive identifier.");
    error.status = 400;
    throw error;
  }

  const metadata = await fetchJson("https://archive.org/metadata/" + encodeURIComponent(identifier));
  const meta = metadata.metadata || {};
  const files = (metadata.files || []).filter((file) => {
    const name = String(file.name || "").toLowerCase();
    const format = String(file.format || "").toLowerCase();
    if (name.includes("__ia_thumb")) return false;
    if (type === "song") {
      return /\.(mp3|ogg|flac|m4a|wav|aac)$/i.test(name) || /mp3|ogg|flac|mpeg-4 audio|wave|aac/i.test(format);
    }
    return /\.(mp4|ogv|webm|mkv|mov)$/i.test(name) || /mpeg4|ogv|webm|matroska|quicktime/i.test(format);
  });

  const outputFiles = files.slice(0, 30).map((file) => {
    const encodedName = String(file.name).split("/").map(encodeURIComponent).join("/");
    return {
      name: file.name,
      format: file.format || null,
      size: file.size ? Number(file.size) : null,
      url: "https://archive.org/download/" + encodeURIComponent(identifier) + "/" + encodedName
    };
  });

  return {
    provider: "archive.org",
    id: identifier,
    type,
    title: meta.title || identifier,
    creator: meta.creator || null,
    licenseUrl: meta.licenseurl || null,
    rights: meta.rights || null,
    notice: "Review the item's rights and license before downloading, sharing, or re-uploading.",
    downloadUrl: outputFiles[0]?.url || null,
    files: outputFiles
  };
}

function applyHeaders(res) {
  const origin = process.env.CORS_ORIGIN || "*";
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, x-api-key");
  res.setHeader("Vary", "Origin");
}

export async function handleApi(req, res, mode) {
  applyHeaders(res);

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    return res.end();
  }
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET, OPTIONS");
    return json(res, 405, { success: false, error: "Method not allowed. Use GET." });
  }

  const expectedKey = process.env.API_KEY;
  if (expectedKey && req.headers["x-api-key"] !== expectedKey) {
    return json(res, 401, { success: false, error: "Unauthorized. Provide a valid x-api-key header." });
  }

  if (mode === "health") {
    return json(res, 200, {
      success: true,
      name: "LEGEND MEDIA API",
      version: "1.1.0",
      status: "online",
      configuredProviders: {
        youtube: Boolean(process.env.YOUTUBE_API_KEY),
        soundcloud: Boolean(process.env.SOUNDCLOUD_ACCESS_TOKEN),
        internetArchive: true
      }
    });
  }

  if (mode === "download") {
    const provider = clean(req.query.provider, 30).toLowerCase();
    const identifier = clean(req.query.id, 120);
    const type = clean(req.query.type, 10).toLowerCase() === "video" ? "video" : "song";
    if (provider !== "archive.org" || !identifier) {
      return json(res, 400, {
        success: false,
        error: "Use provider=archive.org and an item id returned by search."
      });
    }
    try {
      const data = await getArchiveFiles(identifier, type);
      if (!data.files.length) return json(res, 404, { success: false, error: "No matching media files found." });

      const requestedFile = clean(req.query.file, 240);
      const selectedFile = requestedFile
        ? data.files.find((file) => file.name === requestedFile)
        : data.files[0];

      if (!selectedFile) {
        return json(res, 404, {
          success: false,
          error: "Requested file was not found for this item.",
          availableFiles: data.files.map((file) => file.name)
        });
      }

      const downloadUrl = selectedFile.url;
      if (clean(req.query.redirect, 5) === "1") {
        res.statusCode = 302;
        res.setHeader("Location", downloadUrl);
        res.setHeader("Cache-Control", "no-store");
        return res.end();
      }

      return json(res, 200, {
        success: true,
        ...data,
        selectedFile: selectedFile.name,
        downloadUrl
      });
    } catch (error) {
      return json(res, error.status || 502, {
        success: false,
        error: error.status ? error.message : "Internet Archive request failed."
      });
    }
  }

  const query = clean(req.query.q, 180);
  if (!query) return json(res, 400, { success: false, error: "Missing required query parameter: q" });

  const type = mode === "video" ? "video" : "song";
  const limit = parseLimit(req.query.limit);
  try {
    const result = await searchMedia(query, type, limit);
    return json(res, 200, result);
  } catch {
    return json(res, 502, { success: false, error: "Search request failed." });
  }
}
