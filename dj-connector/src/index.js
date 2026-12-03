/* Clean Spotify DJ
   Ein kleiner MCP-Server (Connector für Claude), der Julius' Spotify steuert:
   suchen, abspielen, in die Warteschlange legen, sehen was läuft.
   Läuft kostenlos auf Cloudflare Workers. Kein Client Secret: Anmeldung über PKCE
   mit der Client-ID der bestehenden Spotify-App. Zugangsdaten liegen nur im Durable Object. */

import { DurableObject } from 'cloudflare:workers';

const CLIENT_ID = '5f1f6c8ed440402ea58093731fd43ed0';
const SCOPES = [
  'user-read-playback-state', 'user-modify-playback-state', 'user-read-currently-playing',
  'user-read-recently-played', 'user-top-read', 'user-library-read', 'playlist-read-private'
].join(' ');

export default {
  async fetch(request, env) {
    const stub = env.DJ.get(env.DJ.idFromName('main'));
    return stub.fetch(request);
  }
};

/* ---------- kleine Helfer ---------- */
const json = (o, status = 200, extra = {}) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json', ...extra } });
const html = (body, status = 200) => new Response(`<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Clean Spotify DJ</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0c0b11;color:#f3f0fa;font:16px/1.55 system-ui,Segoe UI,sans-serif}
main{max-width:620px;padding:32px 24px}h1{font-size:28px;margin:0 0 12px}p{color:#c9c3d8}a.btn{display:inline-block;margin-top:10px;padding:12px 22px;border-radius:999px;background:#fff;color:#111;font-weight:700;text-decoration:none}
code{display:block;margin:10px 0;padding:12px 14px;border-radius:12px;background:#1d1a27;word-break:break-all;color:#fff;font-size:14px;user-select:all}</style></head><body><main>${body}</main></body></html>`,
  { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const rand = n => b64url(crypto.getRandomValues(new Uint8Array(n)));
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));

class SpotifyError extends Error { constructor(status, msg, reason) { super(msg); this.status = status; this.reason = reason; } }

/* =====================================================================
   Durable Object: speichert die Spotify-Anmeldung und beantwortet alle Anfragen
   ===================================================================== */
export class DjStore extends DurableObject {

  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    try {
      if (path === '/' || path === '/setup') return await this.setupPage(url);
      if (path === '/login') return await this.login(url);
      if (path === '/callback') return await this.callback(url);
      const m = path.match(/^\/mcp\/([A-Za-z0-9_-]{20,})$/);
      if (m) {
        const key = await this.ctx.storage.get('mcpKey');
        if (!key || m[1] !== key) return json({ error: 'unbekannter Zugang' }, 404);
        return await this.mcp(request);
      }
      return new Response('Nicht gefunden', { status: 404 });
    } catch (e) {
      return html(`<h1>Fehler</h1><p>${esc(e.message)}</p>`, 500);
    }
  }

  /* ---------- Einrichtung: einmal mit Spotify anmelden ---------- */
  async setupPage(url) {
    const key = await this.ctx.storage.get('mcpKey');
    const ready = !!(await this.ctx.storage.get('refresh'));
    const cb = url.origin + '/callback';
    if (ready && url.searchParams.get('key') !== key) {
      return html(`<h1>Clean Spotify DJ läuft</h1><p>Der Connector ist eingerichtet. Um ihn neu zu verbinden, öffne diese Seite mit deinem Zugangsschlüssel: <b>/setup?key=…</b></p>`);
    }
    return html(`<h1>Clean Spotify DJ einrichten</h1>
<p><b>1.</b> Trag im Spotify-Dashboard bei deiner App unter <i>Redirect URIs</i> diese Adresse zusätzlich ein und speichere:</p><code>${esc(cb)}</code>
<p><b>2.</b> Dann hier mit Spotify anmelden:</p><a class="btn" href="/login${ready ? '?key=' + encodeURIComponent(key) : ''}">Mit Spotify anmelden</a>`);
  }

  async login(url) {
    const key = await this.ctx.storage.get('mcpKey');
    if (await this.ctx.storage.get('refresh') && url.searchParams.get('key') !== key) return new Response('Nicht erlaubt', { status: 403 });
    const verifier = rand(48), state = rand(16);
    const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    await this.ctx.storage.put('pkce', { verifier, state, at: Date.now() });
    const q = new URLSearchParams({ response_type: 'code', client_id: CLIENT_ID, scope: SCOPES, redirect_uri: url.origin + '/callback',
      code_challenge_method: 'S256', code_challenge: challenge, state });
    return Response.redirect('https://accounts.spotify.com/authorize?' + q, 302);
  }

  async callback(url) {
    const saved = await this.ctx.storage.get('pkce');
    await this.ctx.storage.delete('pkce');
    if (url.searchParams.get('error')) return html(`<h1>Anmeldung abgebrochen</h1><p>${esc(url.searchParams.get('error'))}</p><p><a href="/setup">Nochmal versuchen</a></p>`, 400);
    if (!saved || saved.state !== url.searchParams.get('state') || Date.now() - saved.at > 600000)
      return html('<h1>Anmeldung abgelaufen</h1><p><a href="/setup">Nochmal versuchen</a></p>', 400);
    const r = await fetch('https://accounts.spotify.com/api/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code: url.searchParams.get('code'), redirect_uri: url.origin + '/callback', client_id: CLIENT_ID, code_verifier: saved.verifier }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const hint = /redirect/i.test(j.error_description || '') ? ' Ist die Adresse im Spotify-Dashboard eingetragen?' : '';
      return html(`<h1>Spotify hat abgelehnt</h1><p>${esc(j.error_description || j.error || r.status)}.${hint}</p><p><a href="/setup">Nochmal versuchen</a></p>`, 400);
    }
    await this.saveTokens(j);
    let key = await this.ctx.storage.get('mcpKey');
    if (!key) { key = rand(24); await this.ctx.storage.put('mcpKey', key); }
    let me = {};
    try { me = await this.sp('/me'); } catch (e) {}
    return html(`<h1>Verbunden${me.display_name ? ' als ' + esc(me.display_name) : ''}</h1>
<p>Füg diese Adresse in Claude unter <i>Einstellungen → Connectors → Eigenen Connector hinzufügen</i> ein. Sie ist dein Zugang, gib sie niemandem weiter:</p>
<code>${esc(url.origin + '/mcp/' + key)}</code>
<p>Name zum Beispiel: <b>Clean Spotify DJ</b>. Eine Anmeldung braucht der Connector nicht, die hast du gerade erledigt.</p>`);
  }

  async saveTokens(j) {
    const t = { access: j.access_token, exp: Date.now() + (j.expires_in - 60) * 1000 };
    await this.ctx.storage.put('access', t);
    if (j.refresh_token) await this.ctx.storage.put('refresh', j.refresh_token);
  }

  async token() {
    const t = await this.ctx.storage.get('access');
    if (t && Date.now() < t.exp) return t.access;
    const refresh = await this.ctx.storage.get('refresh');
    if (!refresh) throw new SpotifyError(401, 'Noch nicht mit Spotify verbunden. Öffne die Einrichtungsseite des Connectors.');
    const r = await fetch('https://accounts.spotify.com/api/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh, client_id: CLIENT_ID }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new SpotifyError(401, 'Spotify-Anmeldung abgelaufen (' + (j.error_description || j.error || r.status) + '). Bitte über die Einrichtungsseite neu anmelden.');
    await this.saveTokens(j);
    return j.access_token;
  }

  /* Spotify Web API */
  async sp(path, { method = 'GET', query, body } = {}, retry = 0) {
    const u = new URL('https://api.spotify.com/v1' + path);
    if (query) for (const [k, v] of Object.entries(query)) if (v != null && v !== '') u.searchParams.set(k, v);
    const headers = { Authorization: 'Bearer ' + await this.token() };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const r = await fetch(u, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    if (r.status === 401 && retry < 1) { await this.ctx.storage.delete('access'); return this.sp(path, { method, query, body }, retry + 1); }
    if (r.status === 429 && retry < 2) { await sleep(Math.min(5, +r.headers.get('Retry-After') || 1) * 1000); return this.sp(path, { method, query, body }, retry + 1); }
    if (r.status === 204 || r.status === 202) return null;
    const txt = await r.text(); let j = null; try { j = txt ? JSON.parse(txt) : null; } catch (e) {}
    if (!r.ok) { const er = j && j.error; throw new SpotifyError(r.status, (er && er.message) || ('Spotify-Fehler ' + r.status), er && er.reason); }
    return j;
  }

  /* ---------- MCP (Streamable HTTP, zustandslos, JSON-Antworten) ---------- */
  async mcp(request) {
    if (request.method === 'GET') return new Response('Nur POST', { status: 405, headers: { Allow: 'POST' } });
    if (request.method === 'DELETE') return new Response(null, { status: 204 });
    if (request.method !== 'POST') return new Response('Nur POST', { status: 405 });
    let msg;
    try { msg = await request.json(); } catch (e) { return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400); }
    const batch = Array.isArray(msg), list = batch ? msg : [msg];
    const out = [];
    for (const m of list) { const res = await this.handle(m); if (res) out.push(res); }
    if (!out.length) return new Response(null, { status: 202 });
    return json(batch ? out : out[0]);
  }

  async handle(m) {
    if (!m || m.id === undefined || m.id === null) return null; /* Benachrichtigung */
    const ok = result => ({ jsonrpc: '2.0', id: m.id, result });
    switch (m.method) {
      case 'initialize':
        return ok({
          protocolVersion: (m.params && m.params.protocolVersion) || '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name: 'clean-spotify-dj', title: 'Clean Spotify DJ', version: '1.0.0' },
          instructions: INSTRUCTIONS
        });
      case 'ping': return ok({});
      case 'tools/list': return ok({ tools: TOOLS.map(({ run, ...t }) => t) });
      case 'tools/call': {
        const name = m.params && m.params.name, args = (m.params && m.params.arguments) || {};
        const tool = TOOLS.find(t => t.name === name);
        if (!tool) return { jsonrpc: '2.0', id: m.id, error: { code: -32602, message: 'Unbekanntes Werkzeug: ' + name } };
        try {
          const data = await tool.run.call(this, args);
          return ok({ content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data, null, 1) }] });
        } catch (e) {
          return ok({ isError: true, content: [{ type: 'text', text: friendly(e) }] });
        }
      }
      case 'resources/list': return ok({ resources: [] });
      case 'prompts/list': return ok({ prompts: [] });
      default: return { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Methode nicht unterstützt: ' + m.method } };
    }
  }

  /* Gerät zum Abspielen: aktives Gerät, sonst die Spotify-App am PC, sonst Clean Spotify im Browser */
  async device(prefer) {
    const d = await this.sp('/me/player/devices');
    const devs = (d && d.devices) || [];
    if (prefer) { const p = devs.find(x => x.id === prefer || x.name.toLowerCase().includes(String(prefer).toLowerCase())); if (p) return p; }
    return devs.find(x => x.is_active) || devs.find(x => x.type === 'Computer' && !/clean spotify|web player/i.test(x.name)) || devs.find(x => /clean spotify/i.test(x.name)) || devs[0] || null;
  }
}

function friendly(e) {
  if (e.reason === 'PREMIUM_REQUIRED') return 'Dafür braucht es Spotify Premium.';
  if (e.reason === 'NO_ACTIVE_DEVICE' || (e.status === 404 && /device/i.test(e.message))) return 'Kein Spotify-Gerät erreichbar. Spotify-App oder Clean Spotify öffnen und kurz etwas abspielen, dann nochmal.';
  return e.message || String(e);
}

/* kompakte Songdaten für Claude */
const trk = t => t && ({
  uri: t.uri, name: t.name,
  artists: (t.artists || []).map(a => a.name).join(', '),
  album: t.album && t.album.name, year: t.album && (t.album.release_date || '').slice(0, 4),
  duration_s: Math.round((t.duration_ms || 0) / 1000), explicit: !!t.explicit
});
const asUris = v => (Array.isArray(v) ? v : String(v || '').split(/[\s,]+/)).map(String).map(s => s.trim()).filter(Boolean)
  .map(s => s.startsWith('spotify:') ? s : (s.match(/track\/([A-Za-z0-9]{22})/) ? 'spotify:track:' + s.match(/track\/([A-Za-z0-9]{22})/)[1] : (/^[A-Za-z0-9]{22}$/.test(s) ? 'spotify:track:' + s : s)));

const INSTRUCTIONS = `Clean Spotify DJ steuert Julius' Spotify. Du bist sein persönlicher DJ, besser als der Spotify-DJ:
- Spiel Blöcke von zufällig 3 bis 7 Songs, die wirklich zusammenpassen, nicht immer gleich viele. Dann Genre oder Stimmung wechseln und den Wechsel in einem Satz ansagen.
- Keine algorithmische Gleichförmigkeit: mische Bekanntes mit Entdeckungen, achte auf Übergänge (Tempo, Stimmung).
- Nutze taste für seinen Geschmack, search zum Finden (pro Suche höchstens 10 Treffer, also gezielt suchen, z. B. "artist:Name" oder "genre:..." oder Titel + Künstler).
- play startet eine neue Songfolge (ersetzt das Laufende), queue hängt hinten an. now_playing zeigt, wie lange der Song noch läuft.
- Wenn du dich zum Songende melden willst, nutze remaining_s aus now_playing.`;

/* ---------- Werkzeuge ---------- */
const TOOLS = [
  {
    name: 'now_playing',
    title: 'Was läuft gerade',
    description: 'Zeigt den laufenden Song, ob gerade gespielt wird, wie viele Sekunden noch übrig sind, das Gerät und die nächsten Songs in der Warteschlange.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
    async run() {
      const s = await this.sp('/me/player', { query: { additional_types: 'episode' } });
      if (!s || !s.item) return { playing: false, info: 'Gerade läuft nichts.' };
      let next = [];
      try { const q = await this.sp('/me/player/queue'); next = ((q && q.queue) || []).slice(0, 8).map(trk); } catch (e) {}
      return {
        playing: !!s.is_playing, track: trk(s.item),
        progress_s: Math.round((s.progress_ms || 0) / 1000),
        remaining_s: Math.max(0, Math.round(((s.item.duration_ms || 0) - (s.progress_ms || 0)) / 1000)),
        device: s.device && s.device.name, shuffle: s.shuffle_state, repeat: s.repeat_state,
        context: s.context && s.context.uri, next_in_queue: next
      };
    }
  },
  {
    name: 'search',
    title: 'Songs suchen',
    description: 'Sucht Songs auf Spotify (höchstens 10 Treffer pro Suche). Spotify-Suchfilter gehen: artist:, album:, track:, year:1990-1999, genre:. Gibt URIs zurück, die play und queue verwenden.',
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'Suchtext, z. B. "artist:Kendrick Lamar" oder "miami bass year:1988-1995"' }, offset: { type: 'integer', description: 'Für weitere Treffer: 10, 20, …' } }, required: ['query'] },
    annotations: { readOnlyHint: true },
    async run({ query, offset }) {
      const r = await this.sp('/search', { query: { q: query, type: 'track', limit: 10, offset: offset || 0 } });
      return ((r && r.tracks && r.tracks.items) || []).filter(Boolean).map(trk);
    }
  },
  {
    name: 'taste',
    title: 'Musikgeschmack',
    description: 'Julius\' Geschmack: Top-Künstler und Top-Songs (letzte Wochen und letzte Monate) und die zuletzt gehörten Songs. Gut als Startpunkt für eine Auswahl.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
    async run() {
      const get = (p, q) => this.sp(p, { query: q }).catch(() => null);
      const [as, am, ts, tm, rp] = await Promise.all([
        get('/me/top/artists', { limit: 15, time_range: 'short_term' }), get('/me/top/artists', { limit: 15, time_range: 'medium_term' }),
        get('/me/top/tracks', { limit: 20, time_range: 'short_term' }), get('/me/top/tracks', { limit: 20, time_range: 'medium_term' }),
        get('/me/player/recently-played', { limit: 30 })]);
      const art = x => ((x && x.items) || []).filter(Boolean).map(a => a.name + ((a.genres && a.genres.length) ? ' (' + a.genres.slice(0, 2).join(', ') + ')' : ''));
      const tr = x => ((x && x.items) || []).filter(Boolean).map(t => t.name + ' – ' + (t.artists || []).map(a => a.name).join(', '));
      return {
        top_artists_recent: art(as), top_artists_months: art(am),
        top_tracks_recent: tr(ts), top_tracks_months: tr(tm),
        recently_played: ((rp && rp.items) || []).map(x => x.track && (x.track.name + ' – ' + (x.track.artists || []).map(a => a.name).join(', '))).filter(Boolean)
      };
    }
  },
  {
    name: 'play',
    title: 'Songs abspielen',
    description: 'Spielt sofort eine Folge von Songs ab (ersetzt, was gerade läuft). uris: Spotify-Track-URIs aus search, in der gewünschten Reihenfolge. Optional device: Gerätename, z. B. "Clean Spotify".',
    inputSchema: { type: 'object', properties: { uris: { type: 'array', items: { type: 'string' }, description: 'spotify:track:… in Reihenfolge' }, device: { type: 'string' } }, required: ['uris'] },
    async run({ uris, device }) {
      const list = asUris(uris).slice(0, 100);
      if (!list.length) throw new Error('Keine Songs angegeben.');
      const dev = await this.device(device);
      if (!dev) throw new SpotifyError(404, 'no device', 'NO_ACTIVE_DEVICE');
      await this.sp('/me/player/shuffle', { method: 'PUT', query: { state: false, device_id: dev.id } }).catch(() => {});
      await this.sp('/me/player/play', { method: 'PUT', query: { device_id: dev.id }, body: { uris: list } });
      return { ok: true, started: list.length + ' Songs', device: dev.name };
    }
  },
  {
    name: 'queue',
    title: 'In die Warteschlange',
    description: 'Hängt Songs hinten an die Warteschlange an, ohne das Laufende zu unterbrechen.',
    inputSchema: { type: 'object', properties: { uris: { type: 'array', items: { type: 'string' } } }, required: ['uris'] },
    async run({ uris }) {
      const list = asUris(uris).slice(0, 20), done = [];
      for (const u of list) { await this.sp('/me/player/queue', { method: 'POST', query: { uri: u } }); done.push(u); }
      return { ok: true, added: done.length };
    }
  },
  {
    name: 'control',
    title: 'Steuern',
    description: 'pause, resume, next, previous, oder volume mit value 0–100.',
    inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['pause', 'resume', 'next', 'previous', 'volume'] }, value: { type: 'integer', minimum: 0, maximum: 100 } }, required: ['action'] },
    async run({ action, value }) {
      if (action === 'pause') await this.sp('/me/player/pause', { method: 'PUT' });
      else if (action === 'resume') await this.sp('/me/player/play', { method: 'PUT' });
      else if (action === 'next') await this.sp('/me/player/next', { method: 'POST' });
      else if (action === 'previous') await this.sp('/me/player/previous', { method: 'POST' });
      else if (action === 'volume') await this.sp('/me/player/volume', { method: 'PUT', query: { volume_percent: Math.max(0, Math.min(100, value ?? 50)) } });
      else throw new Error('Unbekannte Aktion');
      return { ok: true, action };
    }
  },
  {
    name: 'devices',
    title: 'Geräte',
    description: 'Listet die Spotify-Geräte, auf denen abgespielt werden kann.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
    async run() {
      const d = await this.sp('/me/player/devices');
      return ((d && d.devices) || []).map(x => ({ name: x.name, type: x.type, active: x.is_active, volume: x.volume_percent }));
    }
  }
];
