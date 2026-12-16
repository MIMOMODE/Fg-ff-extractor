import {publicKey} from "./publickey.js";
import {failure} from "./archive.js";

// The trust anchor comes from the installed extension, never from GitHub.
export async function verifySignature(bytes,signature) {
  try {
    if(signature.byteLength!==64) throw failure("invalidSignature");
    const key=await crypto.subtle.importKey("spki",Uint8Array.from(atob(publicKey),c=>c.charCodeAt(0)),
      {name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
    if(await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},key,signature,bytes)) return;
  } catch { /* Fail closed, including when verification is unavailable. */ }
  throw failure("invalidSignature");
}
