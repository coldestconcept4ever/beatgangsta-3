import crypto from "crypto";
import type { Express, Request, Response } from "express";
import { UAD_DATABASE } from "../data/uadDatabase.js";
import {
  generateStudioDspResearch,
  inferVaultCategory,
} from "../services/sampleVaultService.js";
import type { DrumOneShotCategory } from "../types.js";

export interface VstBridgeDeps {
  getDb: () => any;
  initDb: () => Promise<void>;
  getGoogleCredentials: () => { clientId?: string; clientSecret?: string };
  isAdminEmailAddress: (email?: unknown) => boolean;
  isAdminRequest: (req: any) => boolean;
  userVaultMemoryStore: Record<string, any>;
  saveVaultToDb: (emailKey: string, entry: any) => Promise<boolean>;
  loadVaultFromDb: (emailKey: string) => Promise<any>;
  saveVaultCacheToDisk: () => void;
  sanitizeVaultSample: (s: any) => any;
}

export interface VstSessionRecord {
  token: string;
  uid: string;
  email: string;
  name: string;
  photo: string;
  role: string;
  isAdmin: boolean;
  googleAccessToken: string | null;
  googleRefreshToken: string | null;
  googleExpiry: number;
}

const DRIVE_VAULT_ROOT_NAME = "Beatgangsta Sample Vault";
const DRIVE_CATEGORY_FOLDERS: Record<DrumOneShotCategory, string> = {
  kicks: "01_Kicks",
  "808s": "02_808s",
  claps: "03_Claps",
  snares: "04_Snares",
  closed_hats: "05_ClosedHats",
  open_hats: "06_OpenHats",
  cymbals: "07_Cymbals",
  percs: "08_Percs",
  toms: "09_Toms",
  vox: "10_Vox",
  fx: "11_FX",
  hihats: "05_ClosedHats",
};

const FOLDER_NAME_TO_CATEGORY: Record<string, DrumOneShotCategory> = {
  "01_kicks": "kicks",
  "02_808s": "808s",
  "03_claps": "claps",
  "03_snares": "snares",
  "04_claps": "claps",
  "04_snares": "snares",
  "05_closedhats": "closed_hats",
  "06_openhats": "open_hats",
  "07_cymbals": "cymbals",
  "08_percs": "percs",
  "09_toms": "toms",
  "10_vox": "vox",
  "11_fx": "fx",
};

export function extractBearerVstToken(req: Request): string {
  const auth = String(req.headers.authorization || "");
  if (auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  const hdr = req.headers["x-vst-token"];
  if (typeof hdr === "string" && hdr.trim()) return hdr.trim();
  if (typeof req.query?.vstToken === "string" && req.query.vstToken.trim()) {
    return req.query.vstToken.trim();
  }
  return "";
}

export function isValidLoopbackCallbackUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:") return false;
    return parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
  } catch {
    return false;
  }
}

export function canonicalPluginKey(vendor: string, name: string): string {
  const cleanName = String(name || "")
    .toLowerCase()
    .replace(/\((vst3|vst2|vst|au|aax|x64|x86|64-bit|64bit|mono|stereo)\)/gi, "")
    .replace(/\[(vst3|au|64)\]/gi, "")
    .replace(/[^a-z0-9]+/g, "");
  const cleanVendor = String(vendor || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
  return `${cleanVendor}::${cleanName}`;
}

export function canonicalPluginNameOnly(name: string): string {
  return String(name || "")
    .toLowerCase()
    .replace(/\((vst3|vst2|vst|au|aax|x64|x86|64-bit|64bit|mono|stereo)\)/gi, "")
    .replace(/\[(vst3|au|64)\]/gi, "")
    .replace(/[^a-z0-9]+/g, "");
}

async function driveJsonFetch(url: string, accessToken: string, init?: RequestInit) {
  return fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers || {}),
    },
  });
}

async function getOrCreateDriveFolderServer(
  folderName: string,
  parentId: string | undefined,
  accessToken: string
): Promise<string> {
  const safeName = folderName.replace(/'/g, "\\'");
  let q = `name = '${safeName}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  if (parentId) q += ` and '${parentId}' in parents`;

  const listRes = await driveJsonFetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&spaces=drive`,
    accessToken
  );
  if (!listRes.ok) {
    throw new Error(`Google Drive query failed (${listRes.status})`);
  }
  const listJson: any = await listRes.json();
  if (Array.isArray(listJson.files) && listJson.files.length > 0) {
    return String(listJson.files[0].id);
  }

  const createRes = await driveJsonFetch("https://www.googleapis.com/drive/v3/files", accessToken, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: folderName,
      mimeType: "application/vnd.google-apps.folder",
      ...(parentId ? { parents: [parentId] } : {}),
    }),
  });
  if (!createRes.ok) {
    throw new Error(`Failed creating Drive folder "${folderName}" (${createRes.status})`);
  }
  const created: any = await createRes.json();
  return String(created.id);
}

async function upsertDriveFileInFolderServer(
  folderId: string,
  fileName: string,
  mimeType: string,
  bytesBuffer: Buffer,
  description: string,
  accessToken: string
): Promise<string | null> {
  const safeName = fileName.replace(/'/g, "\\'");
  const q = `name = '${safeName}' and '${folderId}' in parents and trashed = false`;
  const listRes = await driveJsonFetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id)&spaces=drive`,
    accessToken
  );
  let existingId: string | null = null;
  if (listRes.ok) {
    const lj: any = await listRes.json().catch(() => ({}));
    if (Array.isArray(lj.files) && lj.files.length > 0 && lj.files[0]?.id) {
      existingId = String(lj.files[0].id);
    }
  }

  const boundary = "-------bgpresetup314159265";
  const metadata: any = existingId
    ? { name: fileName, mimeType, description }
    : { name: fileName, parents: [folderId], mimeType, description };
  const head =
    `\r\n--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
    `\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`;
  const tail = `\r\n--${boundary}--`;
  const body = Buffer.concat([Buffer.from(head, "utf8"), bytesBuffer, Buffer.from(tail, "utf8")]);

  const url = existingId
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingId)}?uploadType=multipart`
    : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart`;
  const upRes = await driveJsonFetch(url, accessToken, {
    method: existingId ? "PATCH" : "POST",
    headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
    body,
  });
  if (!upRes.ok) return existingId;
  const upJson: any = await upRes.json().catch(() => ({}));
  return upJson?.id ? String(upJson.id) : existingId;
}

async function findDriveVaultRoot(accessToken: string): Promise<string | null> {
  const q = `name = '${DRIVE_VAULT_ROOT_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const res = await driveJsonFetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&spaces=drive`,
    accessToken
  );
  if (!res.ok) return null;
  const data: any = await res.json();
  return data.files?.[0]?.id ? String(data.files[0].id) : null;
}

async function fetchDriveVaultItems(
  accessToken: string
): Promise<{ folderId: string | null; items: any[] }> {
  const rootId = await findDriveVaultRoot(accessToken);
  if (!rootId) return { folderId: null, items: [] };

  let indexItems: any[] = [];
  const idxRes = await driveJsonFetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
      `name = 'vault_index.json' and '${rootId}' in parents and trashed = false`
    )}&fields=files(id)`,
    accessToken
  );
  if (idxRes.ok) {
    const idxData: any = await idxRes.json();
    const idxId = idxData.files?.[0]?.id;
    if (idxId) {
      const contentRes = await driveJsonFetch(
        `https://www.googleapis.com/drive/v3/files/${idxId}?alt=media`,
        accessToken
      );
      if (contentRes.ok) {
        const parsed = await contentRes.json().catch(() => null);
        if (Array.isArray(parsed)) indexItems = parsed;
      }
    }
  }

  // Also scan category subfolders directly (paginated) so all files (>500 per folder) appear and reconcile
  const byDriveId = new Map<string, any>();
  for (const it of indexItems) {
    if (it?.driveFileId) byDriveId.set(String(it.driveFileId), it);
  }

  const audioExtRe = /\.(wav|mp3|aif|aiff|flac|m4a|ogg|aac|opus)$/i;
  const folders: any[] = [];
  let folderPageToken = "";
  do {
    const subUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
      `'${rootId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
    )}&fields=nextPageToken,files(id,name)&pageSize=200${folderPageToken ? `&pageToken=${encodeURIComponent(folderPageToken)}` : ""}`;
    const subRes = await driveJsonFetch(subUrl, accessToken);
    if (!subRes.ok) break;
    const subData: any = await subRes.json();
    if (Array.isArray(subData.files)) folders.push(...subData.files);
    folderPageToken = subData.nextPageToken ? String(subData.nextPageToken) : "";
  } while (folderPageToken);

  for (const folder of folders) {
    const folderCat =
      FOLDER_NAME_TO_CATEGORY[String(folder.name || "").toLowerCase()] || undefined;
    let filePageToken = "";
    do {
      const filesUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
        `'${folder.id}' in parents and trashed = false`
      )}&fields=nextPageToken,files(id,name,mimeType,size,description,createdTime)&pageSize=1000${filePageToken ? `&pageToken=${encodeURIComponent(filePageToken)}` : ""}`;
      const filesRes = await driveJsonFetch(filesUrl, accessToken);
      if (!filesRes.ok) break;
      const filesData: any = await filesRes.json();
      for (const f of filesData.files || []) {
        const fname = String(f.name || "");
        const fmime = String(f.mimeType || "");
        if (!fmime.startsWith("audio/") && !audioExtRe.test(fname)) continue;
        const fid = String(f.id);
        if (byDriveId.has(fid)) {
          const existing = byDriveId.get(fid);
          if (!existing.driveFolderId) existing.driveFolderId = folder.id;
          continue;
        }
        let metaDesc: any = {};
        if (f.description) {
          try {
            metaDesc = JSON.parse(String(f.description));
          } catch {}
        }
        const cat = folderCat || inferVaultCategory(fname, 2000, 100, 100, 5, 150, 0.5);
        const item = {
          id: `sample_drive_${fid}`,
          name: fname.replace(/\.[^/.]+$/, ""),
          category: cat,
          exactType: metaDesc.exactType || `${cat.toUpperCase()} One-Shot`,
          detectedKey: metaDesc.detectedKey || "Atonal",
          fundamentalHz: Number(metaDesc.fundamentalHz || 0),
          punchFrequencyHz: Number(metaDesc.fundamentalHz || 100),
          attackMs: 5,
          decayMs: 220,
          peakDb: -1.0,
          durationSeconds: 0.6,
          tags: Array.isArray(metaDesc.tags) ? metaDesc.tags : [cat, "Drive Vault"],
          driveFileId: fid,
          driveFolderId: folder.id,
          source: "google_drive",
          uploadedAt: f.createdTime || new Date().toISOString(),
        };
        indexItems.push(item);
        byDriveId.set(fid, item);
      }
      filePageToken = filesData.nextPageToken ? String(filesData.nextPageToken) : "";
    } while (filePageToken);
  }

  return { folderId: rootId, items: indexItems };
}

async function upsertDriveVaultIndexServer(items: any[], rootId: string, accessToken: string) {
  const listRes = await driveJsonFetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
      `name = 'vault_index.json' and '${rootId}' in parents and trashed = false`
    )}&fields=files(id)`,
    accessToken
  );
  const jsonContent = JSON.stringify(items, null, 2);
  const listData: any = listRes.ok ? await listRes.json() : { files: [] };

  if (listData.files && listData.files.length > 0) {
    const idxId = listData.files[0].id;
    await driveJsonFetch(
      `https://www.googleapis.com/upload/drive/v3/files/${idxId}?uploadType=media`,
      accessToken,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: jsonContent,
      }
    );
  } else {
    const boundary = "-------bgvstvault314159265";
    const metadata = { name: "vault_index.json", parents: [rootId], mimeType: "application/json" };
    const body =
      `\r\n--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(
        metadata
      )}\r\n` +
      `\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${jsonContent}\r\n` +
      `\r\n--${boundary}--`;
    await driveJsonFetch(
      "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart",
      accessToken,
      {
        method: "POST",
        headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
        body,
      }
    );
  }
}

export async function resolveVstSession(
  req: any,
  deps: VstBridgeDeps
): Promise<VstSessionRecord | null> {
  const token = extractBearerVstToken(req);
  if (!token) return null;

  await deps.initDb();
  const db = deps.getDb();
  const res = await db.execute({
    sql: `SELECT token, uid, email, name, photo, role, google_access_token, google_refresh_token, google_expiry FROM vst_sessions WHERE token = ? LIMIT 1`,
    args: [token],
  });
  if (!res.rows || res.rows.length === 0) return null;
  const row = res.rows[0];
  const email = String(row.email || "");
  return {
    token: String(row.token),
    uid: String(row.uid),
    email,
    name: String(row.name || email),
    photo: String(row.photo || ""),
    role: String(row.role || "user"),
    isAdmin: deps.isAdminEmailAddress(email),
    googleAccessToken: row.google_access_token ? String(row.google_access_token) : null,
    googleRefreshToken: row.google_refresh_token ? String(row.google_refresh_token) : null,
    googleExpiry: Number(row.google_expiry || 0),
  };
}

export async function getFreshGoogleTokenForAccount(
  uid: string | undefined,
  email: string | undefined,
  vstSession: VstSessionRecord | null,
  deps: VstBridgeDeps
): Promise<string | null> {
  const now = Date.now();
  if (
    vstSession?.googleAccessToken &&
    vstSession.googleExpiry > now + 60_000
  ) {
    return vstSession.googleAccessToken;
  }

  let accessToken = vstSession?.googleAccessToken || null;
  let refreshToken = vstSession?.googleRefreshToken || null;
  let expiry = vstSession?.googleExpiry || 0;

  if ((!accessToken || !refreshToken || expiry <= now + 60_000) && (uid || email)) {
    try {
      const db = deps.getDb();
      const q = uid
        ? await db.execute({
            sql: `SELECT access_token, refresh_token, expiry_date FROM user_drive_tokens WHERE uid = ? OR LOWER(email) = LOWER(?) ORDER BY updated_at DESC LIMIT 1`,
            args: [uid, email || ""],
          })
        : await db.execute({
            sql: `SELECT access_token, refresh_token, expiry_date FROM user_drive_tokens WHERE LOWER(email) = LOWER(?) ORDER BY updated_at DESC LIMIT 1`,
            args: [email || ""],
          });
      if (q.rows && q.rows.length > 0) {
        const r = q.rows[0];
        if (!accessToken || Number(r.expiry_date || 0) > expiry) {
          accessToken = r.access_token ? String(r.access_token) : accessToken;
          expiry = Number(r.expiry_date || expiry);
        }
        if (!refreshToken && r.refresh_token) {
          refreshToken = String(r.refresh_token);
        }
      }
    } catch {}
  }

  if (accessToken && expiry > now + 60_000) {
    return accessToken;
  }

  if (refreshToken) {
    const { clientId, clientSecret } = deps.getGoogleCredentials();
    if (clientId && clientSecret) {
      try {
        const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            client_id: clientId,
            client_secret: clientSecret,
            refresh_token: refreshToken,
            grant_type: "refresh_token",
          }),
        });
        if (tokenRes.ok) {
          const data: any = await tokenRes.json();
          if (data?.access_token) {
            const newExpiry = Date.now() + Number(data.expires_in || 3500) * 1000;
            const db = deps.getDb();
            if (vstSession) {
              await db.execute({
                sql: `UPDATE vst_sessions SET google_access_token = ?, google_expiry = ?, updated_at = ? WHERE token = ?`,
                args: [data.access_token, newExpiry, Date.now(), vstSession.token],
              });
            }
            if (uid && email) {
              await db.execute({
                sql: `UPDATE user_drive_tokens SET access_token = ?, expiry_date = ?, updated_at = ? WHERE uid = ?`,
                args: [data.access_token, newExpiry, Date.now(), uid],
              }).catch(() => {});
            }
            return String(data.access_token);
          }
        }
      } catch (err) {
        console.warn("[VST DRIVE] Refresh token call failed:", err);
      }
    }
  }

  return accessToken;
}

export function registerVstBridgeRoutes(app: Express, deps: VstBridgeDeps) {
  // 1. Issue VST token for an already logged-in web session (paste-code fallback)
  app.post("/api/auth/vst/issue-web-token", async (req: any, res: Response) => {
    try {
      if (!req.session?.user?.uid || !req.session?.user?.email) {
        return res.status(401).json({ error: "Sign in with Google on BeatGangsta first." });
      }
      await deps.initDb();
      const db = deps.getDb();
      const token = crypto.randomBytes(32).toString("hex");
      const now = Date.now();
      const u = req.session.user;
      const toks = req.session.tokens || {};

      await db.execute({
        sql: `
          INSERT INTO vst_sessions (token, uid, email, name, photo, role, google_access_token, google_refresh_token, google_expiry, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
        args: [
          token,
          String(u.uid),
          String(u.email),
          String(u.name || u.email),
          String(u.photo || ""),
          String(u.role || "user"),
          toks.access_token || null,
          toks.refresh_token || null,
          Number(toks.expiry_date || now + 3500_000),
          now,
          now,
        ],
      });

      return res.json({
        success: true,
        vstToken: token,
        email: u.email,
        isAdmin: deps.isAdminEmailAddress(u.email),
      });
    } catch (err: any) {
      return res.status(500).json({ error: err.message });
    }
  });

  // 2. WhoAmI for BeatGangsta Rack VST3/AU
  app.get("/api/vst/me", async (req: any, res: Response) => {
    try {
      const vst = await resolveVstSession(req, deps);
      if (!vst) {
        return res.status(401).json({ authenticated: false, error: "Sign in required." });
      }
      const db = deps.getDb();
      const userRowRes = await db.execute({
        sql: `SELECT credits, role FROM users WHERE uid = ? LIMIT 1`,
        args: [vst.uid],
      });
      const credits = Number(userRowRes.rows?.[0]?.credits ?? 0);
      const role = String(userRowRes.rows?.[0]?.role ?? vst.role ?? "user");
      const driveToken = await getFreshGoogleTokenForAccount(vst.uid, vst.email, vst, deps);

      return res.json({
        authenticated: true,
        user: {
          uid: vst.uid,
          email: vst.email,
          name: vst.name,
          photo: vst.photo,
          credits,
          role,
          isAdmin: vst.isAdmin,
        },
        driveConnected: Boolean(driveToken),
      });
    } catch (err: any) {
      return res.status(500).json({ error: err.message });
    }
  });

  // 3. User Gear Rack list + learned preset schemas
  app.get("/api/vst/gear-rack", async (req: any, res: Response) => {
    try {
      const vst = await resolveVstSession(req, deps);
      if (!vst) return res.status(401).json({ error: "VST authentication required." });

      const db = deps.getDb();
      const result = await db.execute({
        sql: `SELECT vendor, name, type, version, tier, parameters, description, features, last_modified FROM user_plugins WHERE uid = ? ORDER BY vendor ASC, name ASC`,
        args: [vst.uid],
      });

      const deduped = new Map<string, any>();
      for (const row of result.rows || []) {
        const vendor = String(row.vendor || "Unknown");
        const name = String(row.name || "");
        const key = canonicalPluginKey(vendor, name);
        if (deduped.has(key)) continue;
        deduped.set(key, {
          vendor,
          name,
          type: String(row.type || "Creative FX"),
          version: String(row.version || ""),
          tier: String(row.tier || ""),
          parameters: row.parameters ? JSON.parse(String(row.parameters)) : [],
          description: String(row.description || ""),
          features: row.features ? JSON.parse(String(row.features)) : [],
          canonicalKey: key,
          canonicalName: canonicalPluginNameOnly(name),
        });
      }

      const schemaRows = await db.execute({
        sql: `SELECT plugin_name, vendor, vst3_cid, preset_ext, param_count, plugin_version, CASE WHEN template_b64 IS NOT NULL AND template_b64 != '' THEN 1 ELSE 0 END AS has_template FROM plugin_preset_schemas WHERE LOWER(owner_email) = LOWER(?)`,
        args: [vst.email],
      });

      return res.json({
        plugins: Array.from(deduped.values()),
        learnedSchemas: (schemaRows.rows || []).map((r: any) => ({
          pluginName: String(r.plugin_name),
          vendor: String(r.vendor || ""),
          vst3Cid: String(r.vst3_cid || ""),
          presetExt: String(r.preset_ext || ".vst3preset"),
          paramCount: Number(r.param_count || 0),
          pluginVersion: r.plugin_version ? String(r.plugin_version) : "",
          hasTemplate: Boolean(Number(r.has_template || 0)),
        })),
      });
    } catch (err: any) {
      return res.status(500).json({ error: err.message });
    }
  });

  // 4. Research unuploaded VSTs using BeatGangsta's software-only research pipeline & save to user's Gear Rack
  app.post("/api/vst/research-and-sync", async (req: any, res: Response) => {
    try {
      const vst = await resolveVstSession(req, deps);
      if (!vst) return res.status(401).json({ error: "VST authentication required." });

      const rawPlugins = req.body?.plugins;
      if (!Array.isArray(rawPlugins) || rawPlugins.length === 0) {
        return res.status(400).json({ error: "Provide a non-empty plugins array." });
      }

      const db = deps.getDb();
      const inputBatch = rawPlugins.slice(0, 25).map((p: any) => ({
        name: String(p?.name || "").trim(),
        vendor: String(p?.vendor || "Unknown").trim() || "Unknown",
        version: String(p?.version || "").trim(),
        categoryHint: String(p?.category || "").trim(),
        format: String(p?.format || "VST3").trim(),
        vst3Cid: String(p?.uid || p?.vst3Cid || "").trim(),
        presetExt: String(p?.presetExt || "").trim(),
        templateB64: typeof p?.templateB64 === "string" ? p.templateB64.trim() : "",
        scannedParameters: Array.isArray(p?.parameters) ? p.parameters : [],
      })).filter((p: any) => p.name.length > 0);

      if (inputBatch.length === 0) {
        return res.status(400).json({ error: "No valid plugin names supplied." });
      }

      const resolved: any[] = new Array(inputBatch.length);
      const pendingGeminiIndices: number[] = [];

      for (let i = 0; i < inputBatch.length; i++) {
        const item = inputBatch[i];
        const lowerName = item.name.toLowerCase();
        const lowerVendor = item.vendor.toLowerCase();

        // A. Certified UAD software database first (strictly software GUI controls per AGENTS.md)
        if (
          lowerVendor.includes("universal audio") ||
          lowerVendor.includes("uad") ||
          lowerName.startsWith("uad")
        ) {
          const uadMatch = UAD_DATABASE.find(
            (u) =>
              lowerName === u.name ||
              lowerName === u.displayName.toLowerCase() ||
              lowerName.includes(u.name) ||
              u.name.includes(lowerName)
          );
          if (uadMatch) {
            resolved[i] = {
              vendor: item.vendor,
              name: item.name,
              type: uadMatch.category === "Virtual Instruments" ? "Instruments" : uadMatch.category,
              version: item.version,
              tier: "",
              description: uadMatch.description,
              features: uadMatch.proTips.slice(0, 5),
              parameters: uadMatch.parameters.map((pr) => pr.name),
              researchSource: "uad_software_db",
            };
            continue;
          }
        }

        // B. Server vst_cache lookup (case-insensitive)
        const cacheRes = await db.execute({
          sql: `SELECT vendor, name, type, description, features, parameters, version, tier FROM vst_cache WHERE LOWER(name) = LOWER(?) LIMIT 1`,
          args: [item.name],
        });
        if (cacheRes.rows && cacheRes.rows.length > 0) {
          const c = cacheRes.rows[0];
          const scannedNames = item.scannedParameters.map((sp: any) => String(sp?.name || "")).filter(Boolean);
          const cachedParams = c.parameters ? JSON.parse(String(c.parameters)) : [];
          resolved[i] = {
            vendor: item.vendor || String(c.vendor || "Unknown"),
            name: item.name,
            type: String(c.type || "Creative FX"),
            version: item.version || String(c.version || ""),
            tier: String(c.tier || ""),
            description: String(c.description || "Studio audio plugin."),
            features: c.features ? JSON.parse(String(c.features)) : ["Loaded from BeatGangsta Cache"],
            parameters: Array.from(new Set([...cachedParams, ...scannedNames])).slice(0, 256),
            researchSource: "vst_cache",
          };
          continue;
        }

        pendingGeminiIndices.push(i);
      }

      // C. Gemini Research for cache misses (strictly software GUI controls)
      if (pendingGeminiIndices.length > 0) {
        const apiKey = process.env.GEMINI_API_KEY;
        if (apiKey) {
          try {
            const { GoogleGenAI, Type } = await import("@google/genai");
            const ai = new GoogleGenAI({ apiKey });
            const listText = pendingGeminiIndices
              .map((idx, pos) => {
                const p = inputBatch[idx];
                const paramNames = p.scannedParameters
                  .slice(0, 24)
                  .map((sp: any) => sp?.name)
                  .filter(Boolean)
                  .join(", ");
                return `${pos + 1}. ${p.vendor} - ${p.name}${p.version ? ` (v${p.version})` : ""}${p.categoryHint ? ` [Hint: ${p.categoryHint}]` : ""}${paramNames ? ` [Exposed GUI Params: ${paramNames}]` : ""}`;
              })
              .join("\n");

            const prompt = `You are the BeatGangsta audio plugin research engine.
Analyze these ${pendingGeminiIndices.length} digital audio plugins (VST3/AU).
PLUGINS TO ANALYZE:
${listText}

CRITICAL RULES:
1. SOFTWARE EMULATION ONLY: Research each item strictly as its digital software plugin GUI (NEVER include physical hardware chassis pots, tube bias switches, internal trimmers, or hardware-only controls omitted in the software GUI).
2. CATEGORY must be exactly one of: 'Instruments', 'Dynamics', 'Equalizers', 'Reverb & Delay', 'Modulation', 'Distortion & Saturation', 'Utility & Metering', 'Creative FX'.
3. Return results in the EXACT order listed with accurate technical GUI parameter names. If Exposed GUI Params are provided, prioritize matching those exact GUI labels.`;

            const aiRes = await ai.models.generateContent({
              model: "gemini-3.5-flash-lite",
              contents: [{ role: "user", parts: [{ text: prompt }] }],
              config: {
                temperature: 0.1,
                responseMimeType: "application/json",
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    plugins: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          name: { type: Type.STRING },
                          description: { type: Type.STRING },
                          features: { type: Type.ARRAY, items: { type: Type.STRING } },
                          parameters: { type: Type.ARRAY, items: { type: Type.STRING } },
                          category: { type: Type.STRING },
                        },
                        required: ["name", "description", "features", "parameters", "category"],
                      },
                    },
                  },
                  required: ["plugins"],
                },
              },
            });

            const parsed = JSON.parse(String(aiRes.text || '{"plugins":[]}'));
            const aiPlugins = Array.isArray(parsed?.plugins) ? parsed.plugins : [];

            pendingGeminiIndices.forEach((origIdx, pos) => {
              const item = inputBatch[origIdx];
              const aiItem = aiPlugins[pos];
              const scannedNames = item.scannedParameters.map((sp: any) => String(sp?.name || "")).filter(Boolean);
              const combinedParams = Array.from(
                new Set([...(Array.isArray(aiItem?.parameters) ? aiItem.parameters : []), ...scannedNames])
              ).slice(0, 256);

              resolved[origIdx] = {
                vendor: item.vendor,
                name: item.name,
                type: aiItem?.category || (item.categoryHint.toLowerCase().includes("synth") || item.categoryHint.toLowerCase().includes("instrument") ? "Instruments" : "Creative FX"),
                version: item.version,
                tier: "",
                description: aiItem?.description || `${item.vendor} ${item.name} digital ${item.format} plugin.`,
                features: Array.isArray(aiItem?.features) && aiItem.features.length > 0 ? aiItem.features : ["Digital software plugin control map"],
                parameters: combinedParams,
                researchSource: "gemini_research",
              };
            });
          } catch (aiErr) {
            console.warn("[VST RESEARCH] Gemini fallback triggered:", aiErr);
          }
        }

        // Fill any remaining un-resolved with scanned parameter fallback
        for (const origIdx of pendingGeminiIndices) {
          if (!resolved[origIdx]) {
            const item = inputBatch[origIdx];
            const scannedNames = item.scannedParameters.map((sp: any) => String(sp?.name || "")).filter(Boolean);
            const hint = item.categoryHint.toLowerCase();
            const type = hint.includes("synth") || hint.includes("instrument")
              ? "Instruments"
              : hint.includes("eq")
              ? "Equalizers"
              : hint.includes("comp") || hint.includes("dyn")
              ? "Dynamics"
              : hint.includes("reverb") || hint.includes("delay")
              ? "Reverb & Delay"
              : "Creative FX";
            resolved[origIdx] = {
              vendor: item.vendor,
              name: item.name,
              type,
              version: item.version,
              tier: "",
              description: `${item.vendor} ${item.name} scanned directly from BeatGangsta Rack (${item.format}).`,
              features: [`${scannedNames.length} scanned software GUI parameters`],
              parameters: scannedNames.slice(0, 256),
              researchSource: "vst_scanner_fallback",
            };
          }
        }
      }

      // Persist researched entries to vst_cache, user_plugins, and plugin_preset_schemas
      const now = Date.now();
      for (let i = 0; i < inputBatch.length; i++) {
        const input = inputBatch[i];
        const r = resolved[i];
        if (!r) continue;

        await db.execute({
          sql: `INSERT INTO vst_cache (vendor, name, type, description, features, parameters, version, tier)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(vendor, name, tier) DO UPDATE SET
                  type = excluded.type,
                  description = excluded.description,
                  features = excluded.features,
                  parameters = excluded.parameters,
                  version = excluded.version`,
          args: [
            r.vendor,
            r.name,
            r.type,
            r.description,
            JSON.stringify(r.features || []),
            JSON.stringify(r.parameters || []),
            r.version || "",
            r.tier || "",
          ],
        }).catch(() => {});

        await db.execute({
          sql: `INSERT INTO user_plugins (uid, vendor, name, type, version, tier, parameters, description, features)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(uid, vendor, name) DO UPDATE SET
                  type = excluded.type,
                  version = excluded.version,
                  tier = excluded.tier,
                  parameters = excluded.parameters,
                  description = excluded.description,
                  features = excluded.features,
                  last_modified = CURRENT_TIMESTAMP`,
          args: [
            vst.uid,
            r.vendor,
            r.name,
            r.type,
            r.version || "",
            r.tier || "",
            JSON.stringify(r.parameters || []),
            r.description || "",
            JSON.stringify(r.features || []),
          ],
        });

        if (input.scannedParameters.length > 0 || input.templateB64 || input.vst3Cid) {
          const schemaId = `${vst.email.toLowerCase()}::${(input.vst3Cid || input.name).toLowerCase().replace(/[^a-z0-9_]+/g, "_")}`;
          const lowerPlg = input.name.toLowerCase();
          const detectedExt =
            input.presetExt ||
            (lowerPlg.includes("pro-q") || lowerPlg.includes("fabfilter") ? ".ffp" : ".vst3preset");
          await db.execute({
            sql: `
              INSERT INTO plugin_preset_schemas (id, owner_email, plugin_name, vendor, vst3_cid, preset_ext, param_count, parameters_json, template_b64, plugin_version, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                plugin_name = excluded.plugin_name,
                vendor = excluded.vendor,
                vst3_cid = COALESCE(NULLIF(excluded.vst3_cid, ''), plugin_preset_schemas.vst3_cid),
                preset_ext = excluded.preset_ext,
                param_count = CASE WHEN excluded.param_count > 0 THEN excluded.param_count ELSE plugin_preset_schemas.param_count END,
                parameters_json = CASE WHEN excluded.param_count > 0 THEN excluded.parameters_json ELSE plugin_preset_schemas.parameters_json END,
                template_b64 = COALESCE(excluded.template_b64, plugin_preset_schemas.template_b64),
                plugin_version = COALESCE(NULLIF(excluded.plugin_version, ''), plugin_preset_schemas.plugin_version),
                updated_at = excluded.updated_at
            `,
            args: [
              schemaId,
              vst.email.toLowerCase(),
              input.name,
              input.vendor,
              input.vst3Cid || null,
              detectedExt,
              input.scannedParameters.length,
              JSON.stringify(
                input.scannedParameters.slice(0, 1024).map((sp: any, idx: number) => ({
                  id: String(sp?.id ?? sp?.index ?? idx),
                  index: Number(sp?.index ?? idx),
                  name: String(sp?.name || `Param ${idx}`),
                  defaultValue: Number(sp?.default ?? sp?.defaultValue ?? 0),
                  label: String(sp?.label || ""),
                  steps: Number(sp?.steps ?? 0),
                }))
              ),
              input.templateB64 || null,
              input.version || null,
              now,
            ],
          }).catch(() => {});
        }
      }

      return res.json({
        success: true,
        syncedCount: resolved.filter(Boolean).length,
        plugins: resolved.filter(Boolean),
      });
    } catch (err: any) {
      console.error("[VST RESEARCH] Error:", err);
      return res.status(500).json({ error: err.message || "Research sync failed" });
    }
  });

  // 5. Connect & list signed-in user's Google Drive Sample Vault / Drum Vault
  app.get("/api/vst/vault", async (req: any, res: Response) => {
    try {
      const vst = await resolveVstSession(req, deps);
      if (!vst) return res.status(401).json({ error: "VST authentication required." });

      const emailKey = vst.email.toLowerCase().trim();
      const forceDrive = req.query.refresh === "1" || req.query.refresh === "true";

      let entry = deps.userVaultMemoryStore[emailKey] || (await deps.loadVaultFromDb(emailKey));
      const accessToken = await getFreshGoogleTokenForAccount(vst.uid, vst.email, vst, deps);

      let driveFolderId: string | null = entry?.folderId || null;
      let samples: any[] = Array.isArray(entry?.samples) ? [...entry.samples] : [];
      const hasMissingDriveIds = samples.some((s) => !s?.driveFileId);

      if (accessToken && (forceDrive || samples.length === 0 || !driveFolderId || hasMissingDriveIds)) {
        try {
          const driveData = await fetchDriveVaultItems(accessToken);
          if (driveData.folderId) driveFolderId = driveData.folderId;

          const existingByDriveId = new Map<string, any>();
          const existingByCatName = new Map<string, any>();
          const existingByBareName = new Map<string, any>();
          for (const s of samples) {
            if (s.driveFileId) existingByDriveId.set(String(s.driveFileId), s);
            const normName = String(s.name || "").replace(/\.[^/.]+$/, "").trim().toLowerCase();
            if (normName) {
              existingByCatName.set(`${String(s.category || "").toLowerCase()}::${normName}`, s);
              if (!existingByBareName.has(normName)) existingByBareName.set(normName, s);
            }
          }

          for (const dItem of driveData.items) {
            const did = dItem.driveFileId ? String(dItem.driveFileId) : "";
            const normDName = String(dItem.name || "").replace(/\.[^/.]+$/, "").trim().toLowerCase();
            const nkey = `${String(dItem.category || "").toLowerCase()}::${normDName}`;
            if (did && existingByDriveId.has(did)) {
              Object.assign(existingByDriveId.get(did), {
                ...dItem,
                ...existingByDriveId.get(did),
                driveFileId: did,
                driveFolderId: dItem.driveFolderId || existingByDriveId.get(did).driveFolderId,
              });
            } else if (existingByCatName.has(nkey)) {
              const ex = existingByCatName.get(nkey);
              if (did && !ex.driveFileId) {
                ex.driveFileId = did;
                ex.driveFolderId = dItem.driveFolderId;
                ex.source = "google_drive";
              }
            } else if (normDName && existingByBareName.has(normDName)) {
              const ex = existingByBareName.get(normDName);
              if (did && !ex.driveFileId) {
                ex.driveFileId = did;
                ex.driveFolderId = dItem.driveFolderId;
                ex.source = "google_drive";
              }
            } else {
              samples.unshift(dItem);
            }
          }

          if (samples.length > 0 || driveFolderId) {
            const updatedEntry = {
              userEmail: vst.email,
              folderId: driveFolderId || undefined,
              samples: samples.map((s) => deps.sanitizeVaultSample(s)),
              gearRack: entry?.gearRack || [],
              updatedAt: Date.now(),
            };
            deps.userVaultMemoryStore[emailKey] = updatedEntry;
            await deps.saveVaultToDb(emailKey, updatedEntry);
            deps.saveVaultCacheToDisk();
          }
        } catch (driveErr) {
          console.warn("[VST VAULT] Drive fetch note:", driveErr);
        }
      }

      const categoryCounts: Record<string, number> = {};
      let driveLinkedCount = 0;
      for (const s of samples) {
        const c = String(s.category || "percs").toLowerCase();
        categoryCounts[c] = (categoryCounts[c] || 0) + 1;
        if (s.driveFileId) driveLinkedCount++;
      }

      return res.json({
        userEmail: vst.email,
        driveConnected: Boolean(accessToken),
        folderId: driveFolderId,
        driveFolderUrl: driveFolderId
          ? `https://drive.google.com/drive/folders/${driveFolderId}`
          : null,
        totalSamples: samples.length,
        driveLinkedCount,
        synthPreviewCount: Math.max(0, samples.length - driveLinkedCount),
        categoryCounts,
        samples,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err.message });
    }
  });

  // 6. Upload analyzed one-shot from VST directly into user's Google Drive Sample Vault (same folder structure & one-shot policy as web app)
  app.post("/api/vst/vault/upload-oneshot", async (req: any, res: Response) => {
    try {
      const vst = await resolveVstSession(req, deps);
      if (!vst) return res.status(401).json({ error: "VST authentication required." });

      const { fileName, mimeType, audioBase64, category, acoustic } = req.body || {};
      if (!fileName || !audioBase64) {
        return res.status(400).json({ error: "fileName and audioBase64 are required." });
      }

      const durationSeconds = Number(acoustic?.durationSeconds ?? 0);
      if (!acoustic?.isOneShot || durationSeconds < 0.02 || durationSeconds > 20.0) {
        return res.status(400).json({
          error: acoustic?.rejectionReason || "Rejected: Only isolated single-hit one-shots (0.02s - 20.0s, non-loop) are allowed in the Drum Vault.",
        });
      }

      const accessToken = await getFreshGoogleTokenForAccount(vst.uid, vst.email, vst, deps);
      if (!accessToken) {
        return res.status(401).json({
          error: "Google Drive permission required. Please sign out and sign in with Google in BeatGangsta Rack to grant Drive access.",
        });
      }

      const targetCategory = (category ||
        inferVaultCategory(String(fileName), acoustic || {})) as DrumOneShotCategory;
      const rootId = await getOrCreateDriveFolderServer(DRIVE_VAULT_ROOT_NAME, undefined, accessToken);
      const subFolderName = DRIVE_CATEGORY_FOLDERS[targetCategory] || "08_Percs";
      const catFolderId = await getOrCreateDriveFolderServer(subFolderName, rootId, accessToken);

      const dspResearch = generateStudioDspResearch(String(fileName), targetCategory, {
        durationSeconds,
        fundamentalHz: Number(acoustic?.fundamentalHz || 0),
        detectedKey: String(acoustic?.detectedKey || "Atonal / Transient"),
        centsDetune: Number(acoustic?.centsDetune || 0),
        punchFrequencyHz: Number(acoustic?.punchFrequencyHz || 100),
        attackMs: Number(acoustic?.attackMs || 5),
        decayMs: Number(acoustic?.decayMs || 150),
        peakDb: Number(acoustic?.peakDb || -1),
        isOneShot: true,
        spectralCentroidHz: Number(acoustic?.spectralCentroidHz || 2000),
        brightnessScore: Number(acoustic?.brightnessScore || 50),
        dynamicsScore: Number(acoustic?.dynamicsScore || 50),
        spaceScore: Number(acoustic?.spaceScore || 50),
        inferredCategory: targetCategory,
      });

      const cleanBase64 = String(audioBase64).includes(",")
        ? String(audioBase64).split(",")[1]
        : String(audioBase64);
      const audioBytes = Buffer.from(cleanBase64, "base64");
      if (audioBytes.byteLength > 25 * 1024 * 1024) {
        return res.status(400).json({ error: "One-shot exceeds 25 MB limit." });
      }

      const metadata = {
        name: String(fileName),
        parents: [catFolderId],
        description: JSON.stringify({
          exactType: dspResearch.exactType,
          detectedKey: acoustic?.detectedKey || "Atonal / Transient",
          fundamentalHz: Number(acoustic?.fundamentalHz || 0),
          tags: dspResearch.tags,
        }),
      };

      const boundary = "-------bgvstupload314159265";
      const head =
        `\r\n--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(
          metadata
        )}\r\n` +
        `\r\n--${boundary}\r\nContent-Type: ${mimeType || "audio/wav"}\r\n\r\n`;
      const tail = `\r\n--${boundary}--`;
      const multipartBuffer = Buffer.concat([
        Buffer.from(head, "utf8"),
        audioBytes,
        Buffer.from(tail, "utf8"),
      ]);

      const uploadRes = await driveJsonFetch(
        "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart",
        accessToken,
        {
          method: "POST",
          headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
          body: multipartBuffer,
        }
      );

      if (!uploadRes.ok) {
        const errTxt = await uploadRes.text();
        throw new Error(`Google Drive upload failed (${uploadRes.status}): ${errTxt.slice(0, 140)}`);
      }
      const uploadedFile: any = await uploadRes.json();

      const newVaultItem = {
        id: `sample_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: String(fileName).replace(/\.[^/.]+$/, ""),
        category: targetCategory,
        exactType: dspResearch.exactType,
        detectedKey: String(acoustic?.detectedKey || "Atonal / Transient"),
        fundamentalHz: Number(acoustic?.fundamentalHz || 0),
        centsDetune: Number(acoustic?.centsDetune || 0),
        durationSeconds,
        punchFrequencyHz: Number(acoustic?.punchFrequencyHz || 100),
        attackMs: Number(acoustic?.attackMs || 5),
        decayMs: Number(acoustic?.decayMs || 150),
        peakDb: Number(acoustic?.peakDb || -1),
        spectralCentroidHz: Number(acoustic?.spectralCentroidHz || 2000),
        brightnessScore: Number(acoustic?.brightnessScore || 50),
        dynamicsScore: Number(acoustic?.dynamicsScore || 50),
        spaceScore: Number(acoustic?.spaceScore || 50),
        isFavorite: false,
        tags: dspResearch.tags,
        guidance: dspResearch.guidance,
        researchStatus: dspResearch.researchStatus,
        researchSource: dspResearch.researchSource,
        driveFileId: String(uploadedFile.id),
        driveFolderId: catFolderId,
        source: "google_drive",
        uploadedAt: new Date().toISOString(),
        userEmail: vst.email,
      };

      const emailKey = vst.email.toLowerCase().trim();
      const existing =
        deps.userVaultMemoryStore[emailKey] || (await deps.loadVaultFromDb(emailKey));
      const existingSamples = Array.isArray(existing?.samples) ? existing.samples : [];
      const nextSamples = [newVaultItem, ...existingSamples];

      const nextEntry = {
        userEmail: vst.email,
        folderId: rootId,
        samples: nextSamples.map((s) => deps.sanitizeVaultSample(s)),
        gearRack: existing?.gearRack || [],
        updatedAt: Date.now(),
      };
      deps.userVaultMemoryStore[emailKey] = nextEntry;
      await deps.saveVaultToDb(emailKey, nextEntry);
      deps.saveVaultCacheToDisk();

      await upsertDriveVaultIndexServer(nextEntry.samples, rootId, accessToken).catch(() => {});

      return res.json({
        success: true,
        sample: newVaultItem,
        folderId: rootId,
        categoryFolder: subFolderName,
      });
    } catch (err: any) {
      console.error("[VST VAULT UPLOAD] Error:", err);
      return res.status(500).json({ error: err.message || "Failed to upload one-shot" });
    }
  });

  // 7. Stream audio bytes for playback inside the VST (Owner OR BeatGangsta Admin)
  app.get("/api/vst/vault/stream/:fileId", async (req: any, res: Response) => {
    try {
      const vst = await resolveVstSession(req, deps);
      const webEmail = typeof req.session?.user?.email === "string" ? req.session.user.email : "";
      const requesterEmail = (vst?.email || webEmail).toLowerCase().trim();
      if (!requesterEmail) {
        return res.status(401).json({ error: "Authentication required to stream sample audio." });
      }

      const rawOwner = Array.isArray(req.query.ownerEmail)
        ? req.query.ownerEmail[0]
        : req.query.ownerEmail;
      const targetEmail = typeof rawOwner === "string" && rawOwner.trim()
        ? rawOwner.trim().toLowerCase()
        : requesterEmail;

      const isAdmin = Boolean(vst?.isAdmin || deps.isAdminRequest(req));
      if (targetEmail !== requesterEmail && !isAdmin) {
        return res.status(403).json({
          error: "Forbidden: Only BeatGangsta Admins can play another producer's Vault samples.",
        });
      }

      const fileId = String(req.params.fileId || "").trim();
      if (!fileId) return res.status(400).json({ error: "Missing fileId" });

      let driveToken = await getFreshGoogleTokenForAccount(
        targetEmail === requesterEmail ? vst?.uid : undefined,
        targetEmail,
        targetEmail === requesterEmail ? vst : null,
        deps
      );

      // Fallback: if inspecting another user who hasn't linked an offline Drive token yet, try admin's own token (works on shared Drive files)
      if (!driveToken && isAdmin && vst) {
        driveToken = await getFreshGoogleTokenForAccount(vst.uid, vst.email, vst, deps);
      }

      if (!driveToken) {
        return res.status(404).json({ error: "No active Google Drive authorization found for this sample." });
      }

      const mediaUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`;
      let driveRes = await driveJsonFetch(mediaUrl, driveToken);

      // If target user's stored token rejected, try Admin's token for publicly shared files
      if (!driveRes.ok && isAdmin && vst && targetEmail !== requesterEmail) {
        const adminTok = await getFreshGoogleTokenForAccount(vst.uid, vst.email, vst, deps);
        if (adminTok && adminTok !== driveToken) {
          driveRes = await driveJsonFetch(mediaUrl, adminTok);
        }
      }

      if (!driveRes.ok) {
        return res.status(driveRes.status).json({
          error: `Unable to fetch sample audio from Google Drive (HTTP ${driveRes.status}). Ensure Drive access is linked.`,
        });
      }

      const metaUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=name,mimeType&supportsAllDrives=true`;
      const metaRes = await driveJsonFetch(metaUrl, driveToken).catch(() => null);
      const metaJson: any = metaRes && metaRes.ok ? await metaRes.json().catch(() => ({})) : {};
      const driveFileName = String(metaJson?.name || "");
      const extMatch = driveFileName.match(/\.(wav|mp3|aif|aiff|flac|ogg|m4a)$/i);

      const contentType = driveRes.headers.get("content-type") || metaJson?.mimeType || "audio/wav";
      let resolvedExt = extMatch ? extMatch[1].toLowerCase() : "wav";
      if (!extMatch) {
        if (contentType.includes("mpeg") || contentType.includes("mp3")) resolvedExt = "mp3";
        else if (contentType.includes("flac")) resolvedExt = "flac";
        else if (contentType.includes("aiff")) resolvedExt = "aiff";
        else if (contentType.includes("ogg")) resolvedExt = "ogg";
      }

      const arrBuf = await driveRes.arrayBuffer();
      res.setHeader("Content-Type", contentType);
      res.setHeader("X-BG-Audio-Ext", resolvedExt);
      res.setHeader("Cache-Control", "private, max-age=300");
      return res.send(Buffer.from(arrBuf));
    } catch (err: any) {
      return res.status(500).json({ error: err.message });
    }
  });

  // 8. Admin-Only Directory of all BeatGangsta Users inside the VST
  app.get("/api/vst/admin/users", async (req: any, res: Response) => {
    try {
      const vst = await resolveVstSession(req, deps);
      const isAdmin = Boolean(vst?.isAdmin || deps.isAdminRequest(req));
      if (!isAdmin) {
        return res.status(403).json({ error: "Unauthorized: BeatGangsta Admin privileges required." });
      }

      await deps.initDb();
      const db = deps.getDb();
      const usersResult = await db.execute(`SELECT uid, email, name, photo, credits, role FROM users ORDER BY credits DESC`);
      const gearCountsRes = await db.execute(`SELECT uid, COUNT(*) as cnt FROM user_plugins GROUP BY uid`);
      const vaultRes = await db.execute(`SELECT email_key, folder_id, sample_count, updated_at FROM vault_shares`);

      const gearCountByUid = new Map<string, number>();
      for (const r of gearCountsRes.rows || []) {
        gearCountByUid.set(String(r.uid), Number(r.cnt || 0));
      }
      const vaultByEmail = new Map<string, any>();
      for (const r of vaultRes.rows || []) {
        vaultByEmail.set(String(r.email_key || "").toLowerCase(), r);
      }

      const users = (usersResult.rows || []).map((u: any) => {
        const email = String(u.email || "");
        const emailKey = email.toLowerCase().trim();
        const dbVault = vaultByEmail.get(emailKey);
        const memVault = emailKey ? deps.userVaultMemoryStore[emailKey] : undefined;
        return {
          uid: String(u.uid),
          email,
          name: String(u.name || email),
          credits: Number(u.credits ?? 0),
          role: String(u.role || "user"),
          gearCount: gearCountByUid.get(String(u.uid)) || 0,
          vaultCount: Number(dbVault?.sample_count ?? memVault?.samples?.length ?? 0),
          vaultFolderId: dbVault?.folder_id || memVault?.folderId || null,
          vaultUpdatedAt: Number(dbVault?.updated_at ?? memVault?.updatedAt ?? 0) || null,
        };
      });

      return res.json({ users });
    } catch (err: any) {
      return res.status(500).json({ error: err.message });
    }
  });

  // 9. Admin-Only Sample Vault Inspector for clicking a user in the VST Admin Menu
  app.get("/api/vst/admin/user-vault", async (req: any, res: Response) => {
    try {
      const vst = await resolveVstSession(req, deps);
      const isAdmin = Boolean(vst?.isAdmin || deps.isAdminRequest(req));
      if (!isAdmin) {
        return res.status(403).json({ error: "Unauthorized: BeatGangsta Admin privileges required." });
      }

      const targetEmail = String(req.query.email || "").trim().toLowerCase();
      const targetUid = String(req.query.uid || "").trim();
      if (!targetEmail) {
        return res.status(400).json({ error: "Target user email is required." });
      }

      let entry =
        deps.userVaultMemoryStore[targetEmail] || (await deps.loadVaultFromDb(targetEmail));
      let samples: any[] = Array.isArray(entry?.samples) ? [...entry.samples] : [];
      let folderId: string | null = entry?.folderId || null;

      // Also check if user has stored Google Drive tokens & pull Drive Vault live if requested or empty
      if (req.query.refresh === "1" || samples.length === 0) {
        const userDriveToken = await getFreshGoogleTokenForAccount(
          targetUid || undefined,
          targetEmail,
          null,
          deps
        );
        if (userDriveToken) {
          try {
            const driveData = await fetchDriveVaultItems(userDriveToken);
            if (driveData.folderId) folderId = driveData.folderId;
            if (driveData.items.length > 0) {
              const seen = new Set(samples.map((s) => String(s.driveFileId || s.id || s.name)));
              for (const di of driveData.items) {
                if (!seen.has(String(di.driveFileId || di.id || di.name))) {
                  samples.push(di);
                }
              }
            }
          } catch {}
        }
      }

      let gear: any[] = [];
      if (targetUid) {
        const gearRes = await deps.getDb().execute({
          sql: `SELECT vendor, name, type, version FROM user_plugins WHERE uid = ? ORDER BY vendor ASC, name ASC`,
          args: [targetUid],
        });
        gear = (gearRes.rows || []).map((g: any) => ({
          vendor: String(g.vendor || ""),
          name: String(g.name || ""),
          type: String(g.type || ""),
          version: String(g.version || ""),
        }));
      }

      const categoryCounts: Record<string, number> = {};
      for (const s of samples) {
        const c = String(s.category || "percs").toLowerCase();
        categoryCounts[c] = (categoryCounts[c] || 0) + 1;
      }

      return res.json({
        userEmail: targetEmail,
        folderId,
        driveFolderUrl: folderId ? `https://drive.google.com/drive/folders/${folderId}` : null,
        totalSamples: samples.length,
        categoryCounts,
        samples,
        gear,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err.message });
    }
  });

  // 10. Save captured native preset template (.vst3preset / .ffp) & parameter schema from BeatGangsta Rack -> DB + Google Drive BeatGangsta_Presets/
  app.post("/api/vst/preset-templates", async (req: any, res: Response) => {
    try {
      const vst = await resolveVstSession(req, deps);
      if (!vst) return res.status(401).json({ error: "VST authentication required." });

      const {
        pluginName,
        vendor,
        vst3Cid,
        presetExt,
        presetName,
        pluginVersion,
        version,
        templateB64,
        parameters,
      } = req.body || {};

      const cleanPluginName = String(pluginName || "").trim();
      const cleanTemplateB64 = String(templateB64 || "").trim();
      const resolvedVersion = String(pluginVersion || version || "").trim();
      if (!cleanPluginName) {
        return res.status(400).json({ error: "pluginName is required." });
      }

      const rawExt = String(presetExt || ".vst3preset").trim().toLowerCase();
      const safeExt = rawExt === ".ffp" || rawExt === ".vstpreset" || rawExt === ".bgchain" ? rawExt : ".vst3preset";
      const cleanParams = Array.isArray(parameters)
        ? parameters.slice(0, 1024).map((sp: any, idx: number) => ({
            id: String(sp?.id ?? sp?.index ?? idx),
            index: Number(sp?.index ?? idx),
            name: String(sp?.name || `Param ${idx}`),
            defaultValue: Number(sp?.value ?? sp?.defaultValue ?? sp?.default ?? 0),
            label: String(sp?.label || ""),
            steps: Number(sp?.steps ?? 0),
          }))
        : [];

      const safePresetBase = String(presetName || cleanPluginName)
        .replace(/[^a-z0-9._-]+/gi, "_")
        .replace(/^_+|_+$/g, "") || "Captured_Preset";
      const presetFileName = `${safePresetBase}${safeExt}`;

      let driveFileId: string | null = null;
      const accessToken = await getFreshGoogleTokenForAccount(vst.uid, vst.email, vst, deps);
      if (accessToken && cleanTemplateB64) {
        try {
          const presetRootId = await getOrCreateDriveFolderServer("BeatGangsta_Presets", undefined, accessToken);
          const binaryBuf = Buffer.from(cleanTemplateB64, "base64");
          driveFileId = await upsertDriveFileInFolderServer(
            presetRootId,
            presetFileName,
            "application/octet-stream",
            binaryBuf,
            `BeatGangsta learned preset for ${cleanPluginName} (${vst3Cid || "VST3"})`,
            accessToken
          );
        } catch (driveErr) {
          console.warn("[VST PRESET DRIVE] Drive preset mirror note:", driveErr);
        }
      }

      const db = deps.getDb();
      const now = Date.now();
      const schemaId = `${vst.email.toLowerCase()}::${(String(vst3Cid || "").trim() || cleanPluginName).toLowerCase().replace(/[^a-z0-9_]+/g, "_")}`;

      await db.execute({
        sql: `
          INSERT INTO plugin_preset_schemas (id, owner_email, plugin_name, vendor, vst3_cid, preset_ext, param_count, parameters_json, template_b64, plugin_version, drive_file_id, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            plugin_name = excluded.plugin_name,
            vendor = COALESCE(NULLIF(excluded.vendor, ''), plugin_preset_schemas.vendor),
            vst3_cid = COALESCE(NULLIF(excluded.vst3_cid, ''), plugin_preset_schemas.vst3_cid),
            preset_ext = excluded.preset_ext,
            param_count = CASE WHEN excluded.param_count > 0 THEN excluded.param_count ELSE plugin_preset_schemas.param_count END,
            parameters_json = CASE WHEN excluded.param_count > 0 THEN excluded.parameters_json ELSE plugin_preset_schemas.parameters_json END,
            template_b64 = COALESCE(NULLIF(excluded.template_b64, ''), plugin_preset_schemas.template_b64),
            plugin_version = COALESCE(NULLIF(excluded.plugin_version, ''), plugin_preset_schemas.plugin_version),
            drive_file_id = COALESCE(excluded.drive_file_id, plugin_preset_schemas.drive_file_id),
            updated_at = excluded.updated_at
        `,
        args: [
          schemaId,
          vst.email.toLowerCase(),
          cleanPluginName,
          String(vendor || "VST3"),
          String(vst3Cid || "").trim() || null,
          safeExt,
          cleanParams.length,
          JSON.stringify(cleanParams),
          cleanTemplateB64 || null,
          resolvedVersion || null,
          driveFileId,
          now,
        ],
      });

      if (cleanParams.length > 0) {
        const paramNames = Array.from(new Set(cleanParams.map((p) => p.name).filter(Boolean))).slice(0, 256);
        await db.execute({
          sql: `INSERT INTO user_plugins (uid, vendor, name, type, version, tier, parameters, description, features)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(uid, vendor, name) DO UPDATE SET
                  parameters = CASE WHEN json_array_length(COALESCE(user_plugins.parameters, '[]')) < ? THEN excluded.parameters ELSE user_plugins.parameters END,
                  version = COALESCE(NULLIF(excluded.version, ''), user_plugins.version),
                  last_modified = CURRENT_TIMESTAMP`,
          args: [
            vst.uid,
            String(vendor || "VST3"),
            cleanPluginName,
            "Creative FX",
            resolvedVersion,
            "",
            JSON.stringify(paramNames),
            `${String(vendor || "VST3")} ${cleanPluginName} learned by BeatGangsta Rack.`,
            JSON.stringify([`${paramNames.length} learned GUI parameters`]),
            paramNames.length,
          ],
        }).catch(() => {});
      }

      return res.json({
        success: true,
        schemaId,
        presetFileName,
        driveFileId,
        driveSynced: Boolean(driveFileId),
        paramCount: cleanParams.length,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err.message || "Failed saving preset template" });
    }
  });

  app.post("/api/vst/preset-map", async (req: any, res: Response) => {
    try {
      const vst = await resolveVstSession(req, deps);
      if (!vst) return res.status(401).json({ error: "VST authentication required." });

      const rawText = String(req.body?.mapJsonText || "").trim();
      if (!rawText) return res.status(400).json({ error: "mapJsonText is required." });

      const accessToken = await getFreshGoogleTokenForAccount(vst.uid, vst.email, vst, deps);
      if (!accessToken) {
        return res.json({ success: true, driveSynced: false, reason: "No Drive token linked" });
      }

      const presetRootId = await getOrCreateDriveFolderServer("BeatGangsta_Presets", undefined, accessToken);
      const driveFileId = await upsertDriveFileInFolderServer(
        presetRootId,
        "Gear_Preset_Map.json",
        "application/json",
        Buffer.from(rawText, "utf8"),
        "BeatGangsta Rack Master Plugin & Parameter Schema Map",
        accessToken
      );

      return res.json({ success: true, driveSynced: Boolean(driveFileId), driveFileId });
    } catch (err: any) {
      return res.status(500).json({ error: err.message || "Failed mirroring Gear_Preset_Map.json" });
    }
  });

  app.get("/api/vst/preset-templates", async (req: any, res: Response) => {
    try {
      const vst = await resolveVstSession(req, deps);
      if (!vst) return res.status(401).json({ error: "VST authentication required." });

      const rows = (
        await deps.getDb().execute({
          sql: `SELECT id, plugin_name, vendor, vst3_cid, preset_ext, param_count, plugin_version, drive_file_id, updated_at, CASE WHEN template_b64 IS NOT NULL AND template_b64 != '' THEN 1 ELSE 0 END AS has_template FROM plugin_preset_schemas WHERE LOWER(owner_email) = LOWER(?) ORDER BY updated_at DESC`,
          args: [vst.email],
        })
      ).rows;

      return res.json({
        presets: (rows || []).map((r: any) => ({
          id: String(r.id),
          pluginName: String(r.plugin_name),
          vendor: String(r.vendor || ""),
          vst3Cid: String(r.vst3_cid || ""),
          presetExt: String(r.preset_ext || ".vst3preset"),
          paramCount: Number(r.param_count || 0),
          pluginVersion: String(r.plugin_version || ""),
          driveFileId: r.drive_file_id ? String(r.drive_file_id) : undefined,
          hasTemplate: Boolean(Number(r.has_template || 0)),
          updatedAt: Number(r.updated_at || 0),
        })),
      });
    } catch (err: any) {
      return res.status(500).json({ error: err.message });
    }
  });
}
