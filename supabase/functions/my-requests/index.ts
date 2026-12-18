// Tells a customer's browser where its own requests stand, and hands back any room Kiramika
// curated for them. The browser only knows the ids of requests it sent itself (random UUIDs), so
// the id is the key: no names, emails or phone numbers are returned.
// Deployed with verify_jwt = false (public; the unguessable ids are the protection).
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  let ids: string[] = [];
  try {
    const body = await req.json();
    ids = (Array.isArray(body.ids) ? body.ids : []).map(String).filter((s: string) => UUID.test(s)).slice(0, 30);
  } catch { /* bad body */ }
  if (!ids.length) return json({ requests: [] });

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: rows } = await db.from("consult_requests")
    .select("id, kind, created_at, status, pieces, frames, delivery, room_name, room_path")
    .in("id", ids).neq("status", "spam");
  const { data: cur } = await db.from("curated_rooms")
    .select("id, consult_id, name, scene, image_path, sent_at").in("consult_id", ids).eq("status", "sent");
  const sign = async (p: string | null) =>
    p ? (await db.storage.from("consult-images").createSignedUrl(p, 60 * 60 * 6)).data?.signedUrl ?? null : null;

  const requests = await Promise.all((rows ?? []).map(async (r) => {
    const c = (cur ?? []).find((x) => x.consult_id === r.id);
    return {
      id: r.id,
      kind: r.kind,
      createdAt: r.created_at,
      status: r.status,
      pieces: (r.pieces as { name?: string }[]).map((p) => p.name ?? "").filter(Boolean),
      frames: (r.frames as { label?: string }[]).map((f) => f.label ?? "").filter(Boolean),
      delivery: r.delivery,
      roomName: r.room_name,
      curated: c
        ? { id: c.id, name: c.name, sentAt: c.sent_at, scene: c.scene, roomUrl: await sign(r.room_path), pictureUrl: await sign(c.image_path) }
        : null,
    };
  }));
  return json({ requests });
});
