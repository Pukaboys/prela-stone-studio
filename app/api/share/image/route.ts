/** Slab photos of a shared project, for its public approval link. */
import { clientIp, fail, limited } from "@/lib/accounts";
import { getShare, TOKEN } from "@/lib/shares";
import { getStore } from "@/lib/storage";

const ID = /^[a-zA-Z0-9-]+$/;

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const t = q.get("t") ?? "", id = q.get("id") ?? "";
  const ip = "share-image:" + clientIp(req);
  if (limited(ip, 60)) return new Response("Too many tries", { status: 429 });
  try {
    const s = TOKEN.test(t) && ID.test(id) ? await getShare(t) : null;
    if (!s || !s.images.includes(id)) {
      fail(ip);
      return new Response("Image not found", { status: 404 });
    }
    const obj = await (await getStore()).get(s.prefix + "images/" + id);
    if (!obj) return new Response("Image not found", { status: 404 });
    return new Response(obj.body as BodyInit, {
      headers: {
        "Content-Type": obj.contentType || "image/jpeg",
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
        "X-Robots-Tag": "noindex",
      },
    });
  } catch (e) {
    console.error(e);
    return new Response("Image unavailable", { status: 503 });
  }
}
