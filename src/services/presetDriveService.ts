import { getOrCreateDriveFolder } from './sampleVaultService';
import type { PluginPresetSchemaRecord } from '../types';

export const PRESET_DRIVE_ROOT_FOLDER = 'BeatGangsta_Presets';
export const PRESET_MAP_FILE_NAME = 'Gear_Preset_Map.json';

export interface GearPresetMapManifest {
  version: number;
  updatedAt: string;
  scannedPlugins: Array<{
    pluginName: string;
    vendor: string;
    vst3ClassId?: string;
    format: 'ffp' | 'vst3preset' | 'bgchain';
    parameterCount: number;
    parameterNames?: string[];
  }>;
  presetFiles: Array<{
    fileName: string;
    pluginName: string;
    driveFileId?: string;
    uploadedAt: string;
  }>;
}

async function findDriveFileInFolder(
  fileName: string,
  parentFolderId: string,
  accessToken: string
): Promise<string | null> {
  const query = encodeURIComponent(
    `name = '${fileName.replace(/'/g, "\\'")}' and '${parentFolderId}' in parents and trashed = false`
  );
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name)&pageSize=1`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!res.ok) return null;
  const data = await res.json();
  return data?.files?.[0]?.id || null;
}

async function uploadMultipartToDrive(
  fileName: string,
  mimeType: string,
  bodyBytes: Uint8Array | string,
  parentFolderId: string,
  accessToken: string,
  existingFileId?: string | null
): Promise<string> {
  const boundary = '-------bg_preset_boundary_' + Date.now();
  const metadata = existingFileId
    ? { name: fileName, mimeType }
    : { name: fileName, mimeType, parents: [parentFolderId] };

  const bytes =
    typeof bodyBytes === 'string' ? new TextEncoder().encode(bodyBytes) : bodyBytes;

  const pre = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`;
  const post = `\r\n--${boundary}--`;
  const preBytes = new TextEncoder().encode(pre);
  const postBytes = new TextEncoder().encode(post);

  const combined = new Uint8Array(preBytes.length + bytes.length + postBytes.length);
  combined.set(preBytes, 0);
  combined.set(bytes, preBytes.length);
  combined.set(postBytes, preBytes.length + bytes.length);

  const url = existingFileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${existingFileId}?uploadType=multipart`
    : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart`;

  const res = await fetch(url, {
    method: existingFileId ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body: combined,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Drive upload failed (${res.status}): ${errText}`);
  }
  const json = await res.json();
  return json.id;
}

export async function getOrCreatePresetsDriveFolder(accessToken: string): Promise<string> {
  return await getOrCreateDriveFolder(PRESET_DRIVE_ROOT_FOLDER, undefined, accessToken);
}

export async function uploadPresetFileToDrive(
  fileName: string,
  bytes: Uint8Array | string,
  accessToken: string,
  mimeType: string = 'application/octet-stream'
): Promise<{ folderId: string; fileId: string }> {
  const folderId = await getOrCreatePresetsDriveFolder(accessToken);
  const existingId = await findDriveFileInFolder(fileName, folderId, accessToken);
  const fileId = await uploadMultipartToDrive(
    fileName,
    mimeType,
    bytes,
    folderId,
    accessToken,
    existingId
  );
  return { folderId, fileId };
}

export async function syncPresetMapToDrive(
  manifest: GearPresetMapManifest,
  accessToken: string
): Promise<{ folderId: string; fileId: string }> {
  const folderId = await getOrCreatePresetsDriveFolder(accessToken);
  const existingId = await findDriveFileInFolder(PRESET_MAP_FILE_NAME, folderId, accessToken);
  const jsonText = JSON.stringify(
    { ...manifest, updatedAt: new Date().toISOString() },
    null,
    2
  );
  const fileId = await uploadMultipartToDrive(
    PRESET_MAP_FILE_NAME,
    'application/json',
    jsonText,
    folderId,
    accessToken,
    existingId
  );
  return { folderId, fileId };
}

export async function fetchPresetMapFromDrive(
  accessToken: string
): Promise<{ folderId: string; manifest: GearPresetMapManifest | null }> {
  const folderId = await getOrCreatePresetsDriveFolder(accessToken);
  const existingId = await findDriveFileInFolder(PRESET_MAP_FILE_NAME, folderId, accessToken);
  if (!existingId) {
    return { folderId, manifest: null };
  }
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${existingId}?alt=media`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!res.ok) return { folderId, manifest: null };
  try {
    const manifest = (await res.json()) as GearPresetMapManifest;
    return { folderId, manifest };
  } catch {
    return { folderId, manifest: null };
  }
}

export async function registerLearnedPresetSchema(
  record: PluginPresetSchemaRecord
): Promise<{ ok: boolean }> {
  try {
    const res = await fetch('/api/presets/schemas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerEmail: record.ownerEmail || undefined,
        driveFileId: record.driveFileId,
        schemas: [record],
      }),
    });
    return { ok: res.ok };
  } catch {
    return { ok: false };
  }
}
