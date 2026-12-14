/** Public origin used for metadata, canonical URLs and sitemaps. Safe default: the judged deployment. */
export function publicAppUrl(): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL;
  if (configured) {
    try {
      const url = new URL(configured);
      if (url.protocol === "https:" || url.protocol === "http:") return url.origin;
    } catch {
      // Fall through to the safe deployment default.
    }
  }
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "https://santa-protocol-app.vercel.app";
}
