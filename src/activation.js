// Lisans aktivasyonu ve cihaz eşleştirme.
//
// Modlar (config.json -> activation.mode):
//   "supabase" : Supabase `licenses` tablosu (varsayılan).
//                Önce güvenli RPC fonksiyonu `activate_license` denenir (supabase/secure-setup.sql);
//                fonksiyon yoksa doğrudan tablo sorgusu + koşullu güncelleme yapılır.
//   "mock"     : Geliştirme modu; "sunucu" kullanıcı klasöründeki bir dosyayla taklit edilir.
//   "remote"   : activation-server/server.js (eski yerel test sunucusu).
//
// Durumlar:
//   A  anahtar yok                              -> "Geçersiz lisans anahtarı."
//   B  kullanılmış, başka cihaz                 -> "Bu lisans anahtarı başka bir cihazda kullanılmış."
//   C  kullanılmış, aynı cihaz                  -> geçerli, yerel kayıt güncellenir
//   D  kullanılmamış veya device_id boş         -> satır bu cihaza bağlanır, yerel kayıt oluşturulur
const MESSAGES = {
  EMPTY: 'Lütfen lisans anahtarını girin.',
  INVALID: 'Geçersiz lisans anahtarı.',
  USED_OTHER: 'Bu lisans anahtarı başka bir cihazda kullanılmış.',
  OFFLINE: 'Aktivasyon için internet bağlantısı gerekli.',
  SERVER: 'Lisans sunucusuna ulaşılamadı. Lütfen daha sonra tekrar deneyin.',
  DENIED: 'Lisans kaydı sunucuda güncellenemedi. Lütfen destek ile iletişime geçin.'
};

class NetworkError extends Error {}

function normalizeKey(input) {
  return String(input == null ? '' : input).trim();
}

function maskKey(key) {
  if (key.length <= 8) return key.slice(0, 2) + '****';
  return key.slice(0, 4) + '****' + key.slice(-4);
}

async function fetchWithTimeout(fetchFn, url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, { ...options, signal: controller.signal });
  } catch (err) {
    throw new NetworkError(err && err.message);
  } finally {
    clearTimeout(timer);
  }
}

async function hasInternet(fetchFn, config) {
  for (const url of config.connectivityUrls || []) {
    try {
      const res = await fetchWithTimeout(fetchFn, url, { method: 'GET', cache: 'no-store' }, config.timeoutMs);
      if (res.status >= 200 && res.status < 400) return true;
    } catch (err) {
      // sıradaki adresi dene
    }
  }
  return false;
}

// ---------- Supabase ----------
function restBase(url) {
  const clean = String(url || '').replace(/\/+$/, '');
  return clean.endsWith('/rest/v1') ? clean : clean + '/rest/v1';
}

function supabaseHeaders(sb, extra) {
  return { apikey: sb.anonKey, Authorization: 'Bearer ' + sb.anonKey, 'Content-Type': 'application/json', ...extra };
}

async function readJson(res) {
  const text = await res.text();
  try { return text ? JSON.parse(text) : null; } catch (e) { return null; }
}

async function supabaseRpc(fetchFn, config, key, deviceId) {
  const sb = config.supabase;
  const res = await fetchWithTimeout(fetchFn, `${restBase(sb.url)}/rpc/${sb.rpcFunction}`, {
    method: 'POST',
    headers: supabaseHeaders(sb),
    body: JSON.stringify({ p_key: key, p_device: deviceId })
  }, config.timeoutMs);
  const body = await readJson(res);
  if (res.status === 404 || (body && body.code === 'PGRST202')) return { unavailable: true };
  if (!res.ok || !body) return { ok: false, code: 'SERVER', detail: `rpc ${res.status}` };
  if (body.status === 'invalid') return { ok: false, code: 'INVALID' };
  if (body.status === 'used_other') return { ok: false, code: 'USED_OTHER' };
  if (body.status === 'ok') {
    return { ok: true, info: { licenseId: body.license_id, examScope: body.exam_scope || null, activatedAt: body.activated_at, reused: !!body.already } };
  }
  return { ok: false, code: 'SERVER', detail: 'rpc bilinmeyen yanıt' };
}

async function supabaseDirect(fetchFn, config, key, deviceId) {
  const sb = config.supabase;
  const table = `${restBase(sb.url)}/${sb.table}`;
  const cols = 'id,key_code,is_used,device_id,exam_scope,activated_at';

  const lookup = async () => {
    const res = await fetchWithTimeout(fetchFn, `${table}?select=${cols}&key_code=eq.${encodeURIComponent(key)}&limit=1`, {
      method: 'GET',
      headers: supabaseHeaders(sb)
    }, config.timeoutMs);
    if (!res.ok) return { error: `select ${res.status}` };
    const rows = await readJson(res);
    return { row: Array.isArray(rows) && rows.length ? rows[0] : null };
  };

  const found = await lookup();
  if (found.error) return { ok: false, code: 'SERVER', detail: found.error };
  const row = found.row;
  const info = (r, reused) => ({ licenseId: r.id, examScope: r.exam_scope || null, activatedAt: r.activated_at, reused });

  // A
  if (!row) return { ok: false, code: 'INVALID' };
  // B
  if (row.is_used && row.device_id && row.device_id !== deviceId) return { ok: false, code: 'USED_OTHER' };
  // C
  if (row.is_used && row.device_id === deviceId) return { ok: true, info: info(row, true) };

  // D: yalnızca hâlâ boştaysa güncelle (aynı anda iki cihazın kapmasını önler).
  const filter = `id=eq.${encodeURIComponent(row.id)}&or=(is_used.eq.false,device_id.is.null)`;
  const res = await fetchWithTimeout(fetchFn, `${table}?${filter}`, {
    method: 'PATCH',
    headers: supabaseHeaders(sb, { Prefer: 'return=representation' }),
    body: JSON.stringify({ is_used: true, device_id: deviceId, activated_at: new Date().toISOString() })
  }, config.timeoutMs);
  if (!res.ok) return { ok: false, code: 'DENIED', detail: `update ${res.status}` };
  const updated = await readJson(res);
  if (Array.isArray(updated) && updated.length && updated[0].device_id === deviceId) return { ok: true, info: info(updated[0], false) };

  // Hiç satır güncellenmedi: ya başka bir cihaz az önce aldı ya da RLS güncellemeye izin vermiyor.
  const again = await lookup();
  if (again.error) return { ok: false, code: 'SERVER', detail: again.error };
  if (again.row && again.row.is_used && again.row.device_id === deviceId) return { ok: true, info: info(again.row, false) };
  if (again.row && again.row.is_used && again.row.device_id) return { ok: false, code: 'USED_OTHER' };
  return { ok: false, code: 'DENIED', detail: 'update 0 satır (RLS izin vermiyor olabilir)' };
}

async function supabaseActivate(fetchFn, config, key, deviceId) {
  const mode = config.supabase.rpc || 'auto'; // auto | only | off
  if (mode !== 'off') {
    const r = await supabaseRpc(fetchFn, config, key, deviceId);
    if (!r.unavailable) return { ...r, via: 'rpc' };
    if (mode === 'only') return { ok: false, code: 'SERVER', detail: 'rpc bulunamadı' };
  }
  return { ...(await supabaseDirect(fetchFn, config, key, deviceId)), via: 'table' };
}

// ---------- Mock / eski yerel sunucu ----------
const MOCK_VALID_KEYS = ['LEXIS-DEMO-2026-0001', 'LEXIS-DEMO-2026-0002', 'LEXIS-DEMO-2026-0003'];
const MOCK_PRE_USED_KEYS = ['LEXIS-USED-2026-0000'];

function mockActivate(store, key, deviceId) {
  const registry = store.read('mock-activation-registry.json', { used: {} });
  if (MOCK_PRE_USED_KEYS.includes(key)) return { ok: false, code: 'USED_OTHER' };
  if (!MOCK_VALID_KEYS.includes(key)) return { ok: false, code: 'INVALID' };
  const used = registry.used[key];
  if (used && used.deviceId && used.deviceId !== deviceId) return { ok: false, code: 'USED_OTHER' };
  if (!used) {
    registry.used[key] = { deviceId, activatedAt: new Date().toISOString() };
    store.write('mock-activation-registry.json', registry);
  }
  return { ok: true, info: { licenseId: key, examScope: 'ALL', activatedAt: registry.used[key].activatedAt, reused: !!used } };
}

async function remoteActivate(fetchFn, config, key, deviceId) {
  const res = await fetchWithTimeout(fetchFn, config.serverUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key, machineId: deviceId })
  }, config.timeoutMs);
  if (res.status === 200) return { ok: true, info: { licenseId: key, examScope: 'ALL', activatedAt: new Date().toISOString() } };
  if (res.status === 409) return { ok: false, code: 'USED_OTHER' };
  if (res.status === 404 || res.status === 400) return { ok: false, code: 'INVALID' };
  return { ok: false, code: 'SERVER' };
}

// ---------- Yerel lisans kaydı ----------
// Yerel kayıt yalnızca bu cihazın kimliği ve geçerli lisans moduyla eşleşiyorsa geçerlidir.
// Böylece başka bilgisayardan kopyalanan license.json veya eski (mock) kayıtlar kabul edilmez.
function getLicense(store, { deviceId, mode }) {
  const lic = store.read('license.json', null);
  if (!lic || !lic.activated) return null;
  if (lic.deviceId !== deviceId || lic.mode !== mode) return null;
  return lic;
}

async function activate({ store, config, fetchFn, rawKey, deviceId, log = console }) {
  const key = normalizeKey(rawKey);
  if (!key) return { ok: false, code: 'EMPTY', message: MESSAGES.EMPTY };

  let result;
  try {
    if (config.mode === 'supabase') {
      result = await supabaseActivate(fetchFn, config, key, deviceId);
    } else {
      if (!(await hasInternet(fetchFn, config))) return { ok: false, code: 'OFFLINE', message: MESSAGES.OFFLINE };
      result = config.mode === 'remote'
        ? await remoteActivate(fetchFn, config, key, deviceId)
        : mockActivate(store, key, deviceId);
    }
  } catch (err) {
    if (!(err instanceof NetworkError)) throw err;
    const online = await hasInternet(fetchFn, config);
    const code = online ? 'SERVER' : 'OFFLINE';
    return { ok: false, code, message: MESSAGES[code] };
  }

  if (!result.ok) {
    if (result.detail) log.error(`[lisans] ${result.code}: ${result.detail}`);
    return { ok: false, code: result.code, message: MESSAGES[result.code] || MESSAGES.SERVER };
  }

  const now = new Date().toISOString();
  const previous = store.read('license.json', null);
  const license = {
    activated: true,
    mode: config.mode,
    keyHint: maskKey(key),
    licenseId: result.info.licenseId,
    examScope: result.info.examScope,
    deviceId,
    activatedAt: result.info.activatedAt || now,
    firstActivatedOnThisDeviceAt: previous && previous.deviceId === deviceId && previous.firstActivatedOnThisDeviceAt ? previous.firstActivatedOnThisDeviceAt : now,
    lastVerifiedAt: now,
    via: result.via || config.mode
  };
  store.write('license.json', license);
  return { ok: true, license };
}

module.exports = { activate, getLicense, normalizeKey, MESSAGES };
