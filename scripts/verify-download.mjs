import {readFile} from "node:fs/promises";
import {basename} from "node:path";
import {sha256} from "../src/update/archive.js";
import {verifySignature} from "../src/update/signature.js";

// Run from a trusted checkout. Read the file as data and never execute it.
const [path, ...extra] = process.argv.slice(2);
if (!path || extra.length) {
  console.error("Usage: npm run verify:download -- <path-to-zip-or-exe>");
  process.exitCode = 2;
} else {
  try {
    const [bytes, signature, checksum] = await Promise.all([
      readFile(path),
      readFile(path + ".sig"),
      readFile(path + ".sha256", "utf8"),
    ]);
    await verifySignature(bytes, signature);
    const digest = await sha256(bytes);
    if (checksum.trimEnd() !== digest + "  " + basename(path)) {
      throw new Error("Checksum or filename mismatch");
    }
    console.log("Verified project signature and SHA-256 for", basename(path));
  } catch (error) {
    console.error("Verification failed.", error.code || error.message);
    process.exitCode = 1;
  }
}
