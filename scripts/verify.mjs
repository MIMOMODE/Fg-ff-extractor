import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
import {bundle} from "./build.mjs";
import {verifySignature} from "../src/update/signature.js";
import {sha256} from "../src/update/archive.js";

const {file,data}=await bundle();
const asset=suffix=>readFile(new URL("../dist/"+file+suffix,import.meta.url));
const zip=await asset("");
assert.ok(zip.equals(data),"Build and local sources differ");
assert.equal((await asset(".sha256")).toString().trim(),await sha256(zip)+"  "+file);
const signature=await asset(".sig");
await verifySignature(zip,signature);
const changed=Buffer.from(zip);
changed[changed.length-1]^=1;
await assert.rejects(verifySignature(changed,signature),{code:"invalidSignature"});
console.log(file,"verified. Modified archive rejected.");
