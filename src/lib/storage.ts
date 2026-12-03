import { promises as fs } from "node:fs";
import path from "node:path";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

/** Files go to S3 when S3_BUCKET is set, otherwise to ./storage on local disk. */
const bucket = () => process.env.S3_BUCKET || "";
const localRoot = path.join(process.cwd(), "storage");

let client: S3Client | undefined;
function s3(): S3Client {
  client ??= new S3Client({ region: process.env.S3_REGION || "ap-south-1" });
  return client;
}

function localPath(key: string): string {
  const full = path.resolve(localRoot, key);
  if (!full.startsWith(localRoot + path.sep)) throw new Error("Invalid storage key");
  return full;
}

export async function putFile(key: string, body: Buffer, mime: string): Promise<void> {
  if (bucket()) {
    await s3().send(new PutObjectCommand({ Bucket: bucket(), Key: key, Body: body, ContentType: mime }));
    return;
  }
  const full = localPath(key);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, body);
}

export async function getFile(key: string): Promise<Uint8Array> {
  if (bucket()) {
    const res = await s3().send(new GetObjectCommand({ Bucket: bucket(), Key: key }));
    if (!res.Body) throw new Error("Empty object");
    return res.Body.transformToByteArray();
  }
  return fs.readFile(localPath(key));
}

export async function deleteFile(key: string): Promise<void> {
  if (bucket()) {
    await s3().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
    return;
  }
  await fs.rm(localPath(key), { force: true });
}
