import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

export const INSPECTION_PHOTO_TYPES = [
  "front",
  "left",
  "right",
  "rear",
  "interior",
  "engine",
] as const;

export type InspectionPhotoType = (typeof INSPECTION_PHOTO_TYPES)[number];

const region = process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || "eu-west-1";
const bucket = process.env.ASCARI_INSPECTION_IMAGES_BUCKET || process.env.ASCARI_CAR_IMAGES_BUCKET || "";
const publicBase = (
  process.env.ASCARI_INSPECTION_IMAGES_PUBLIC_BASE_URL ||
  process.env.ASCARI_CAR_IMAGES_PUBLIC_BASE_URL ||
  ""
).replace(/\/$/, "");

const s3 = new S3Client({ region });

export function inspectionPhotosConfigured() {
  return Boolean(bucket);
}

export function isInspectionPhotoType(value: string): value is InspectionPhotoType {
  return (INSPECTION_PHOTO_TYPES as readonly string[]).includes(value);
}

export function inspectionPhotoKey(inspectionRequestId: number, type: InspectionPhotoType) {
  return `inspections/${inspectionRequestId}/${type}`;
}

export function inspectionPhotoPublicUrl(inspectionRequestId: number, type: InspectionPhotoType) {
  const key = inspectionPhotoKey(inspectionRequestId, type);
  if (publicBase) return `${publicBase}/${key}`;
  return `https://${bucket}.s3.${region}.amazonaws.com/${key}`;
}

function requireBucket() {
  if (!bucket) throw new Error("ASCARI_INSPECTION_IMAGES_BUCKET o ASCARI_CAR_IMAGES_BUCKET non configurato");
  return bucket;
}

export async function putInspectionPhoto(
  inspectionRequestId: number,
  type: InspectionPhotoType,
  body: Buffer,
  contentType: string
) {
  const Bucket = requireBucket();
  const Key = inspectionPhotoKey(inspectionRequestId, type);
  await s3.send(
    new PutObjectCommand({
      Bucket,
      Key,
      Body: body,
      ContentType: contentType,
      CacheControl: "no-cache, no-store, must-revalidate",
    })
  );
  return inspectionPhotoPublicUrl(inspectionRequestId, type);
}

export async function deleteInspectionPhoto(inspectionRequestId: number, type: InspectionPhotoType) {
  const Bucket = requireBucket();
  await s3.send(new DeleteObjectCommand({ Bucket, Key: inspectionPhotoKey(inspectionRequestId, type) }));
}

export async function inspectionPhotoExists(inspectionRequestId: number, type: InspectionPhotoType) {
  if (!bucket) return false;
  try {
    await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: inspectionPhotoKey(inspectionRequestId, type) }));
    return true;
  } catch (error: any) {
    if (error?.$metadata?.httpStatusCode === 404 || error?.name === "NotFound" || error?.name === "NoSuchKey") return false;
    throw error;
  }
}

async function streamToBuffer(body: any): Promise<Buffer> {
  if (!body) return Buffer.alloc(0);
  if (typeof body.transformToByteArray === "function") {
    return Buffer.from(await body.transformToByteArray());
  }
  const chunks: Buffer[] = [];
  for await (const chunk of body) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks);
}

export async function getInspectionPhotoBuffer(inspectionRequestId: number, type: InspectionPhotoType) {
  if (!bucket) return null;
  try {
    const result = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: inspectionPhotoKey(inspectionRequestId, type) }));
    const buffer = await streamToBuffer(result.Body);
    return buffer.length ? buffer : null;
  } catch (error: any) {
    if (error?.$metadata?.httpStatusCode === 404 || error?.name === "NoSuchKey" || error?.name === "NotFound") return null;
    throw error;
  }
}

function extractManagedKey(url: string) {
  if (!url || !bucket) return null;
  if (publicBase && url.startsWith(`${publicBase}/`)) return decodeURIComponent(url.slice(publicBase.length + 1));
  try {
    const parsed = new URL(url);
    if (parsed.hostname === `${bucket}.s3.${region}.amazonaws.com`) {
      return decodeURIComponent(parsed.pathname.replace(/^\//, ""));
    }
    if (parsed.hostname.endsWith(".amazonaws.com") && parsed.pathname.includes(`/${bucket}/`)) {
      return decodeURIComponent(parsed.pathname.split(`/${bucket}/`)[1]);
    }
  } catch {
    return null;
  }
  return null;
}

export async function getImageBufferFromUrl(url?: string | null) {
  if (!url) return null;
  const key = extractManagedKey(url);
  if (key && bucket) {
    try {
      const result = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      const buffer = await streamToBuffer(result.Body);
      return buffer.length ? buffer : null;
    } catch (error) {
      console.warn("Impossibile leggere immagine S3 per PDF:", error);
      return null;
    }
  }

  if (/^https?:\/\//i.test(url) && typeof fetch === "function") {
    try {
      const response = await fetch(url);
      if (!response.ok) return null;
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      console.warn("Impossibile scaricare immagine per PDF:", error);
    }
  }
  return null;
}
