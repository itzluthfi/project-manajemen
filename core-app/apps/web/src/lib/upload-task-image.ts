import createImageUpload, {
  finalizeImageUpload,
} from "@/fetchers/task/create-image-upload";

const allowedImageMimeTypes = new Set([
  "image/apng",
  "image/avif",
  "image/gif",
  "image/heic",
  "image/heif",
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

type UploadSurface = "description" | "comment";

export function isSupportedImageFile(file: File) {
  return allowedImageMimeTypes.has(file.type.toLowerCase());
}

export function isSupportedTaskAsset(file: File) {
  return file.size > 0;
}

export function getImageAltText(filename: string) {
  return filename
    .replace(/\.[^/.]+$/, "")
    .replace(/[-_]+/g, " ")
    .trim();
}

const MAX_COMPRESS_DIMENSION = 1920;
const COMPRESS_THRESHOLD_BYTES = 250 * 1024;
const COMPRESS_QUALITY = 0.82;
const compressibleMimeTypes = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

async function compressImageIfNeeded(file: File): Promise<File> {
  const mime = file.type.toLowerCase();
  if (
    !compressibleMimeTypes.has(mime) ||
    file.size <= COMPRESS_THRESHOLD_BYTES ||
    typeof document === "undefined" ||
    typeof createImageBitmap !== "function"
  ) {
    return file;
  }

  try {
    const bitmap = await createImageBitmap(file);
    try {
      const scale = Math.min(
        1,
        MAX_COMPRESS_DIMENSION / Math.max(bitmap.width, bitmap.height),
      );
      const targetW = Math.max(1, Math.round(bitmap.width * scale));
      const targetH = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext("2d");
      if (!ctx) return file;
      ctx.drawImage(bitmap, 0, 0, targetW, targetH);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/webp", COMPRESS_QUALITY),
      );
      if (!blob || blob.size >= file.size) return file;

      const baseName = (file.name || "image").replace(/\.[^/.]+$/, "");
      return new File([blob], `${baseName}.webp`, {
        type: "image/webp",
        lastModified: Date.now(),
      });
    } finally {
      bitmap.close();
    }
  } catch {
    return file;
  }
}

export async function uploadTaskImage({
  taskId,
  surface,
  file,
}: {
  taskId: string;
  surface: UploadSurface;
  file: File;
}) {
  if (!isSupportedImageFile(file)) {
    if (!isSupportedTaskAsset(file)) {
      throw new Error("Only non-empty file uploads are supported.");
    }
  }

  const processedFile = await compressImageIfNeeded(file);
  const contentType = processedFile.type || "application/octet-stream";

  const upload = await createImageUpload({
    taskId,
    filename: processedFile.name || "image",
    contentType,
    size: processedFile.size,
    surface,
  });

  const response = await fetch(upload.uploadUrl, {
    method: "PUT",
    headers: upload.headers,
    body: processedFile,
  });

  if (!response.ok) {
    throw new Error("Failed to upload file to storage.");
  }

  const asset = await finalizeImageUpload({
    taskId,
    key: upload.key,
    filename: processedFile.name || "image",
    contentType,
    size: processedFile.size,
    surface,
  });

  return {
    url: asset.url,
    alt: getImageAltText(processedFile.name || "image"),
    filename: processedFile.name || "file",
    kind: isSupportedImageFile(processedFile) ? "image" : "attachment",
    mimeType: contentType,
    size: processedFile.size,
  };
}
