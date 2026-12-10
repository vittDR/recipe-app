// The link in something copied (a share's "Copy link", a message with a link
// in it), for the new-recipe sheet's "Link copied" card. Platform-free: the
// web and native apps read the clipboard their own way and pass the text here.

/** The first web link in the text, without the punctuation that ends a sentence. */
export function linkIn(text: string | null | undefined): string | null {
  const m = text?.match(/https?:\/\/[^\s<>"'“”]+/);
  return m ? m[0].replace(/[).,;:!?»]+$/, '') : null;
}

/** The link as people read it: "instagram.com/reel/C9x…", no scheme, www or query. */
export function shortLink(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/$/, '')}`;
  } catch {
    return url.replace(/^https?:\/\/(www\.)?/, '');
  }
}
