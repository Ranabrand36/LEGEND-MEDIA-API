import { handleApi } from "../lib/media.js";

export default function handler(req, res) {
  return handleApi(req, res, "download");
}
