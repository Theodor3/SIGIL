import { archive } from "private:archive";

// Used only by components that read checked-in research publications.
// The offline build has no backend, login gate, socket, or API polyfill.
export async function readArchive(path: string, options: RequestInit = {}) {
  if (options.signal?.aborted) throw new DOMException('Archive read cancelled', 'AbortError');
  if (!Object.hasOwn(archive, path)) throw new Error('Archive item unavailable');
  return Response.json(archive[path]);
}

export const localNotes = new Map<string,string>();
export const sessionNotebook = {
  getItem(key: string) {return localNotes.get(key) ?? null;},
  setItem(key: string, value: string) {localNotes.set(key, value);}
};

document.addEventListener("click", event => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const anchor = target.closest("a");
  const href = anchor?.getAttribute("href");
  if (!anchor || !href) return;
  if (/^https?:/.test(href)) {
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
  } else if (/^#[\w-]+$/.test(href)) {
    const node = document.getElementById(href.slice(1));
    if(node) {
      event.preventDefault();
      node.scrollIntoView();
    }
  }
}, true);
