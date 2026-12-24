import { diskFiles, inbox, objectKey, r2, uploads } from "@/lib/storage";
import { sep } from "node:path";

async function checksum(file: Blob) {
  const hash = new Bun.CryptoHasher("sha256");
  for await (const chunk of file.stream()) hash.update(chunk);
  return hash.digest("hex");
}

if (!r2 || process.argv[2] !== process.env.R2_BUCKET)
  throw Error("Enable STORAGE_BACKEND=r2 and pass the destination bucket name");
const roots = inbox.startsWith(uploads + sep) ? [uploads] : [uploads, inbox];
let uploaded = 0,
  verified = 0,
  bytes = 0;
const bucket = r2;
async function copy(path: string) {
  const key = objectKey(path);
  const local = Bun.file(path);
  const remote = bucket.file(key);
  const digest = await checksum(local);
  if (!(await remote.exists())) {
    await bucket.write(key, local);
    uploaded++;
  }
  if ((await checksum(remote)) !== digest)
    throw Error("Checksum mismatch, refusing to overwrite " + key);
  verified++;
  bytes += local.size;
  console.log(JSON.stringify({ path, key, sha256: digest, size: local.size }));
}
for (const root of roots) {
  const batch: string[] = [];
  for await (const path of diskFiles(root)) {
    batch.push(path);
    if (batch.length === 4) await Promise.all(batch.splice(0).map(copy));
  }
  await Promise.all(batch.map(copy));
}
console.error({ uploaded, verified, bytes });
