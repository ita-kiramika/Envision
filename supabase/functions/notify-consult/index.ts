// Emails Kiramika when a customer submits a live consult request or a frame purchase request.
// Called by the web app right after it inserts the request.
// Safe to call publicly: it only acts on a request created in the last 15 minutes
// that hasn't been notified yet, so it can't be used to send arbitrary email.
// Sends nothing until RESEND_API_KEY is set. Never emails the customer.
// Deployed with verify_jwt = false (the checks above are its protection).
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  let id = "";
  try {
    id = String((await req.json()).id ?? "");
  } catch { /* bad body */ }
  if (!/^[0-9a-f-]{36}$/.test(id)) return json({ error: "bad id" }, 400);

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const { data: r } = await db.from("consult_requests").select("*")
    .eq("id", id).is("notified_at", null).gte("created_at", since).maybeSingle();
  if (!r) return json({ ok: true, sent: false });

  const key = Deno.env.get("RESEND_API_KEY");
  if (!key) return json({ ok: true, sent: false, reason: "email not configured" });

  const sign = async (p: string | null) =>
    p ? (await db.storage.from("consult-images").createSignedUrl(p.replace(/^consult-images\//, ""), 60 * 60 * 24 * 14)).data?.signedUrl ?? "" : "";
  const photo = await sign(r.image_path);
  const isFrame = r.kind === "frame";
  const pieces = (r.pieces as { name?: string; artist?: string; url?: string }[])
    .map((p) => `<li><a href="${esc(p.url)}">${esc(p.name)}</a> by ${esc(p.artist)}</li>`).join("") || "<li>None placed</li>";
  const frames = (r.frames as { label?: string; price?: number }[])
    .map((f) => `<li>${esc(f.label)}${f.price != null ? ` &middot; $${esc(f.price)}` : ""}</li>`).join("");
  const admin = "https://envision.kiramika.com/admin/";
  const html = isFrame
    ? `
    <h2>New frame purchase request</h2>
    <p><b>${esc(r.name)}</b> &lt;${esc(r.email)}&gt;${r.phone ? ` &middot; ${esc(r.phone)}` : ""}</p>
    <p><b>Frames:</b></p><ul>${frames || "<li>-</li>"}</ul>
    <p><b>Pieces:</b></p><ul>${pieces}</ul>
    <p><b>Delivery:</b> ${r.delivery === "delivery" ? `$75 delivery in NYC: ${esc(r.address) || "-"}` : "Free pickup in Brooklyn"}<br>
    <b>Estimated total:</b> ${r.estimated_total != null ? `$${esc(r.estimated_total)}` : "-"}</p>
    <p><b>Message:</b> ${esc(r.message) || "-"}</p>
    <p>They were told nothing is charged yet and a separate payment form will follow from Kiramika.</p>
    ${photo ? `<p><a href="${photo}">Open their arranged photo</a> (link works for 14 days)</p><img src="${photo}" style="max-width:560px;border-radius:8px">` : ""}
    <p><a href="${admin}">Open Envision admin</a></p>
    <p style="color:#777">Reply to this email to reach them. Request ${esc(r.id)}</p>`
    : `
    <h2>New live consult request</h2>
    <p><b>${esc(r.name)}</b> &lt;${esc(r.email)}&gt;${r.phone ? ` &middot; ${esc(r.phone)}` : ""}</p>
    <p><b>Prefers:</b> ${esc(r.contact_method)}<br><b>Good times:</b> ${esc(r.preferred_times) || "-"}</p>
    <p><b>Pieces in their photo:</b></p><ul>${pieces}</ul>
    ${frames ? `<p><b>Frames they picked:</b></p><ul>${frames}</ul>` : ""}
    <p><b>Photo edits they asked for:</b> ${esc(r.edit_requests) || "-"}</p>
    <p><b>Message:</b> ${esc(r.message) || "-"}</p>
    ${photo ? `<p><a href="${photo}">Open their arranged photo</a> (link works for 14 days)</p><img src="${photo}" style="max-width:560px;border-radius:8px">` : ""}
    ${r.room_path ? `<p><a href="${admin}">Arrange pieces on their photo in Envision admin</a></p>` : ""}
    <p style="color:#777">Reply to this email to reach them. Request ${esc(r.id)}</p>`;

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: Deno.env.get("CONSULT_FROM") ?? "Kiramika Envision <envision@kiramika.com>",
      to: (Deno.env.get("CONSULT_TO") ?? "ita@kiramika.com").split(","),
      reply_to: r.email,
      subject: `${isFrame ? "Frame purchase request" : "Consult request"}: ${r.name}`,
      html,
    }),
  });
  if (!res.ok) return json({ ok: false, sent: false, error: await res.text() }, 502);
  await db.from("consult_requests").update({ notified_at: new Date().toISOString() }).eq("id", id);
  return json({ ok: true, sent: true });
});
