import { OpenAPIHono } from "@hono/zod-openapi";
import { HTTPException } from "hono/http-exception";
import type { ApiEnvironment } from "../api-environment";
import { uploadContentMediaObject } from "../storage/s3";

const MAX_CONTENT_MEDIA_BYTES = 250 * 1024 * 1024;

const ALLOWED_MIME_TYPES = new Set([
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "video/x-matroska",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

const EXTENSION_MIME_MAP: Record<string, string> = {
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
  ".mkv": "video/x-matroska",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

function resolveMediaContentType(filename: string, rawType: string): string {
  const lowerType = rawType.toLowerCase().split(";")[0]?.trim() || "";
  if (ALLOWED_MIME_TYPES.has(lowerType)) {
    return lowerType;
  }
  const dotIdx = filename.lastIndexOf(".");
  if (dotIdx >= 0) {
    const ext = filename.slice(dotIdx).toLowerCase();
    if (ext in EXTENSION_MIME_MAP) {
      return EXTENSION_MIME_MAP[ext];
    }
  }
  throw new HTTPException(400, {
    message:
      "Unsupported file type. Allowed: mp4, mov, webm, mkv, jpg, png, webp, gif.",
  });
}

const contentMedia = new OpenAPIHono<ApiEnvironment>();

contentMedia.post("/upload", async (c) => {
  const parsed = await c.req.parseBody();
  const file = parsed.file;

  if (!(file instanceof File)) {
    throw new HTTPException(400, {
      message: "Missing multipart form field 'file'.",
    });
  }

  if (file.size <= 0) {
    throw new HTTPException(400, { message: "Uploaded file is empty." });
  }

  if (file.size > MAX_CONTENT_MEDIA_BYTES) {
    throw new HTTPException(413, {
      message: `File exceeds maximum size of ${MAX_CONTENT_MEDIA_BYTES / (1024 * 1024)} MB.`,
    });
  }

  const contentType = resolveMediaContentType(file.name, file.type);
  const buffer = Buffer.from(await file.arrayBuffer());
  const { id, key } = await uploadContentMediaObject({
    filename: file.name || "video.mp4",
    contentType,
    body: buffer,
  });

  const baseUrl =
    process.env.KANEO_API_URL?.replace(/\/+$/, "") ||
    new URL(c.req.url).origin;

  return c.json({
    id,
    key,
    filename: file.name || "video.mp4",
    contentType,
    size: file.size,
    url: `${baseUrl}/api/content-media/${encodeURIComponent(id)}`,
  });
});

export default contentMedia;
