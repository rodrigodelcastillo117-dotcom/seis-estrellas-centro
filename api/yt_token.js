// Seis Estrellas · permiso temporal de YouTube para la fábrica (16-dic-2026)
// Por qué existe: el 16-dic se perdió el contenedor de la fábrica y con él las únicas copias locales de las llaves de
// YouTube. Las llaves viven aquí, en Vercel (YT_CLIENT_ID, YT_CLIENT_SECRET, YT_REFRESH_TOKEN, marcadas sensibles) y
// NUNCA salen. La fábrica solo recibe un access_token que caduca en ~1 h.
// Seguridad:
//  - Solo POST con el encabezado x-fabrica-key igual a FABRICA_YT_KEY (comparación en tiempo constante).
//  - Antes de entregar el permiso confirma con YouTube que es del canal Seis Estrellas (nunca Victoria); si no, 409.
//  - No registra (console) ni devuelve las llaves; solo el access_token temporal.
const crypto = require("crypto");

const CANAL_SEIS = "UCoj0-9kNTw_ueI3TUP2vr4w";
let CACHE = { token: null, vence: 0 };

function igual(a, b) {
  const x = Buffer.from(String(a || ""));
  const y = Buffer.from(String(b || ""));
  if (!x.length || !y.length || x.length !== y.length) return false;
  return crypto.timingSafeEqual(x, y);
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "solo POST" });
  const clave = process.env.FABRICA_YT_KEY;
  if (!clave || !igual(req.headers["x-fabrica-key"], clave)) {
    await new Promise((r) => setTimeout(r, 1500));
    return res.status(401).json({ error: "no autorizado" });
  }
  try {
    const ahora = Date.now();
    if (CACHE.token && CACHE.vence - ahora > 5 * 60 * 1000) {
      return res.status(200).json({ access_token: CACHE.token, expires_in: Math.floor((CACHE.vence - ahora) / 1000), canal: CANAL_SEIS });
    }
    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: process.env.YT_CLIENT_ID,
        client_secret: process.env.YT_CLIENT_SECRET,
        refresh_token: process.env.YT_REFRESH_TOKEN,
        grant_type: "refresh_token",
      }),
    });
    const j = await r.json();
    if (!j.access_token) return res.status(502).json({ error: "Google no renovó el permiso: " + (j.error || r.status) });
    // Comprobación del canal con YouTube Analytics (cuota propia, no gasta la de subidas): solo el dueño del canal
    // Seis Estrellas puede leer sus reportes; cualquier otro permiso (p. ej. Victoria) recibe 403.
    const hoy = new Date().toISOString().slice(0, 10);
    const a = await fetch("https://youtubeanalytics.googleapis.com/v2/reports?ids=channel==" + CANAL_SEIS +
      "&startDate=" + hoy + "&endDate=" + hoy + "&metrics=views", { headers: { Authorization: "Bearer " + j.access_token } });
    if (!a.ok) {
      const aj = await a.json().catch(() => ({}));
      return res.status(409).json({ error: "el permiso no es del canal Seis Estrellas", yt: (aj.error && aj.error.message) || a.status });
    }
    CACHE = { token: j.access_token, vence: ahora + (Number(j.expires_in) || 3600) * 1000 };
    return res.status(200).json({ access_token: j.access_token, expires_in: Number(j.expires_in) || 3600, canal: CANAL_SEIS });
  } catch (e) {
    return res.status(500).json({ error: "fallo interno" });
  }
};
