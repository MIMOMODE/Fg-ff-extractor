import {DOMParser} from "../vendor/dom.js";

// Parse foreign HTML in an inert, in-memory tree, even in an MV3 worker.
// No external resources are fetched and no document is added to the UI.
export function parseMarkup(html) {
  return new DOMParser().parseFromString("<div>"+html.replace(/<!doctype[^>]*>/gi,"")+"</div>","text/html").documentElement;
}
