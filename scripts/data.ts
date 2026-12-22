import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { unzipSync, strFromU8 } from "fflate";
export const sha =
  "c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f";
const filename = "1797832421911-twiggy_genie_v1.zip";
export async function dataset(names: string[], download = false) {
  await mkdir("data", { recursive: true });
  const path = "data/" + filename;
  let bytes: Uint8Array;
  if (download) {
    const response = await fetch(
      "https://d2ufls9ug2ki79.cloudfront.net/uploaded/" + filename,
      { signal: AbortSignal.timeout(30000) },
    );
    if (!response.ok)
      throw Error("Dataset download returned HTTP " + response.status);
    bytes = new Uint8Array(await response.arrayBuffer());
  } else bytes = await readFile(path);
  if (createHash("sha256").update(bytes).digest("hex") !== sha)
    throw Error("Wrong v1 archive checksum. Verify your copy.");
  if (download) await writeFile(path, bytes);
  const keys = names.map((name) => "twiggy_genie_v1/" + name + ".json");
  const files = unzipSync(bytes, { filter: (e) => keys.includes(e.name) });
  return keys.map((key) => JSON.parse(strFromU8(files[key])));
}
