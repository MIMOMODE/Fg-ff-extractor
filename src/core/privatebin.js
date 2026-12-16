import {problem} from "./i18n.js";
// PrivateBin v2. La clé contenue dans le fragment ne quitte pas le navigateur.
const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const from64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));

function decodeKey(value) {
  const key = new Uint8Array(32);
  if (!value || value.length > 44) throw new Error("Clé invalide");
  for (const c of value) {
    let carry = alphabet.indexOf(c);
    if (carry < 0) throw new Error("Base58 invalide");
    for (let i = key.length - 1; i >= 0; i--) {
      carry += key[i] * 58;
      key[i] = carry & 255;
      carry >>= 8;
    }
    if (carry) throw new Error("Clé trop longue");
  }
  return key;
}

export async function readLimited(stream, max = 5 * 1024 * 1024, encoding = "utf-8") {
  if (!stream) throw problem("emptyReply");
  const reader = stream.getReader();
  let length = 0, text = "";
  const decoder = new TextDecoder(encoding);
  try {
    for (;;) {
      const {value, done} = await reader.read();
      if (done) break;
      length += value.length;
      if (length > max) {
        await reader.cancel();
        throw problem("largeReply");
      }
      text += decoder.decode(value, {stream:true});
    }
    return text + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

export async function decryptPaste(data, key) {
  if (data.status !== 0 || !data.ct) throw problem("expired");
  if (data.v !== 2 || !Array.isArray(data.adata?.[0])) throw problem("pasteFormat");
  const [iv, salt, iterations, length, tagLength, cipher, mode, compression] = data.adata[0];
  if (cipher !== "aes" || mode !== "gcm" || length !== 256 || tagLength !== 128 ||
      !Number.isInteger(iterations) || iterations < 1 || iterations > 1000000 ||
      !["zlib","none"].includes(compression)) {
    throw problem("unsupported");
  }
  try {
    const material = await crypto.subtle.importKey("raw", decodeKey(key), "PBKDF2", false, ["deriveKey"]);
    const secret = await crypto.subtle.deriveKey(
      {name:"PBKDF2", salt:from64(salt), iterations, hash:"SHA-256"},
      material, {name:"AES-GCM", length}, false, ["decrypt"]
    );
    const plain = await crypto.subtle.decrypt({
      name:"AES-GCM", iv:from64(iv), tagLength,
      additionalData:new TextEncoder().encode(JSON.stringify(data.adata))
    }, secret, from64(data.ct));
    let text;
    if (compression === "zlib") {
      const raw = new Blob([plain]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      text = await readLimited(raw);
    } else {
      text = new TextDecoder().decode(plain);
    }
    const result = JSON.parse(text);
    if (typeof result.paste !== "string") throw new Error();
    return result.paste;
  } catch {
    throw problem("decrypt");
  }
}
