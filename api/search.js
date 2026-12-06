import { handleApi } from "../lib/media.js";

export default function handler(req, res) {
  const requestedType = Array.isArray(req.query?.type) ? req.query.type[0] : req.query?.type;
  const mode = String(requestedType || "").toLowerCase() === "video" ? "video" : "song";
  return handleApi(req, res, mode);
}
