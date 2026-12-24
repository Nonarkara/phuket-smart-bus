/** What the two rider pages share about the window and the document. */
import { useEffect, useState } from "react";

export function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.(query).matches);
  useEffect(() => {
    const media = window.matchMedia?.(query);
    if (!media) return;
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);
  return matches;
}

/** The page's own title, description and scroll mode; index.html is written for the research site. */
export function usePageChrome(title: string, html: string) {
  useEffect(() => {
    const root = document.documentElement;
    const description = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    const before = { title: document.title, description: description?.content, lang: root.lang };
    root.classList.add("passenger-site-mode");
    document.body.classList.add("passenger-site-mode");
    if (description) description.content = "Where every Phuket Smart Bus is right now, and how many minutes until the next one reaches your stop, from the buses' own GPS.";
    return () => {
      root.classList.remove("passenger-site-mode");
      document.body.classList.remove("passenger-site-mode");
      document.title = before.title;
      root.lang = before.lang;
      if (description && before.description !== undefined) description.content = before.description;
    };
  }, []);
  useEffect(() => { document.title = title; document.documentElement.lang = html; }, [title, html]);
}
