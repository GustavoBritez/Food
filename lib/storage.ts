import type { SupabaseClient } from '@supabase/supabase-js';

const BUCKET = 'menus';
const MAX_INPUT_BYTES = 15 * 1024 * 1024; // antes de comprimir
const MAX_SIDE = 1200;
const MAX_LOGO_SIDE = 512;

/** Reduce y convierte a WebP en el navegador: fotos de celular de 4 MB -> ~150 KB */
async function compressImage(file: File): Promise<Blob> {
  if (typeof createImageBitmap === 'undefined') return file;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return file;

  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return file;
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/webp', 0.82)
  );
  return blob && blob.size < file.size ? blob : file;
}

/**
 * Redimensiona el logo del local a máx. 512x512 px conservando formato PNG
 * para que `next/og` (Satori) pueda renderizarlo siempre en los íconos PWA White-Label.
 */
async function resizeLogoToPng(file: File): Promise<Blob> {
  if (typeof createImageBitmap === 'undefined') return file;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return file;

  const scale = Math.min(1, MAX_LOGO_SIDE / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return file;
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();

  const pngBlob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/png')
  );
  return pngBlob ?? file;
}

const EXT: Record<string, string> = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
};

/** Sube una imagen optimizada (WebP) a menus/{userId}/{uuid}.ext y devuelve la URL pública */
export async function uploadImage(supabase: SupabaseClient, userId: string, file: File) {
  if (!file.type.startsWith('image/')) throw new Error('El archivo tiene que ser una imagen.');
  if (file.size > MAX_INPUT_BYTES) throw new Error('La imagen es muy pesada (máx. 15 MB).');

  const blob = await compressImage(file);
  const type = EXT[blob.type] ? blob.type : 'image/jpeg';
  const path = `${userId}/${crypto.randomUUID()}.${EXT[type]}`;

  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, {
    contentType: type,
    cacheControl: '31536000',
    upsert: false,
  });
  if (error) throw new Error('No se pudo subir la imagen. Probá de nuevo.');

  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

/** Sube un logo de marca en PNG (<=512px) compatible con Satori / PWA White-Label */
export async function uploadLogoImage(supabase: SupabaseClient, userId: string, file: File) {
  if (!file.type.startsWith('image/')) throw new Error('El archivo tiene que ser una imagen.');
  if (file.size > MAX_INPUT_BYTES) throw new Error('El logo es muy pesado (máx. 15 MB).');

  const blob = await resizeLogoToPng(file);
  const type = blob.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
  const ext = type === 'image/jpeg' ? 'jpg' : 'png';
  const path = `${userId}/logo-${crypto.randomUUID()}.${ext}`;

  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, {
    contentType: type,
    cacheControl: '31536000',
    upsert: false,
  });
  if (error) throw new Error('No se pudo subir el logo. Probá de nuevo.');

  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

const VIDEO_EXT: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
};
const MAX_VIDEO_BYTES = 4 * 1024 * 1024; // 4 MB máx. para proteger egress de Supabase

/** Sube un video corto (sin recomprimir) a menus/{userId}/{uuid}.ext */
export async function uploadVideo(supabase: SupabaseClient, userId: string, file: File) {
  const ext = VIDEO_EXT[file.type];
  if (!ext) throw new Error('El video tiene que ser MP4, WEBM o MOV.');
  if (file.size > MAX_VIDEO_BYTES) {
    throw new Error('El video es muy pesado (máx. 4 MB). Probá con uno más corto o comprimido.');
  }

  const path = `${userId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, {
    contentType: file.type,
    cacheControl: '31536000',
    upsert: false,
  });
  if (error) throw new Error('No se pudo subir el video. Probá de nuevo.');

  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

/**
 * Solicita limpieza segura en servidor de archivos del bucket `menus`
 * (solo los borra si ninguna tienda, plato, promo ni publicación los sigue referenciando).
 */
export async function cleanupUnusedMediaClient(
  urls: Array<string | null | undefined>
): Promise<void> {
  const valid = urls.filter(
    (u): u is string =>
      typeof u === 'string' && u.includes(`/storage/v1/object/public/${BUCKET}/`)
  );
  if (valid.length === 0 || typeof window === 'undefined') return;

  try {
    await fetch('/api/storage/cleanup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ urls: valid }),
      keepalive: true,
    });
  } catch {
    /* best-effort */
  }
}

/** Borra de forma segura una imagen propia verificando referencias cruzadas */
export async function removeImageByUrl(
  _supabase: SupabaseClient,
  url: string | null | undefined
) {
  if (!url) return;
  await cleanupUnusedMediaClient([url]);
}

/** Extrae el storage_path interno de una URL pública del bucket "menus" */
export function extractStoragePathFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const marker = `/storage/v1/object/public/${BUCKET}/`;
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  return decodeURIComponent(url.slice(idx + marker.length).split('?')[0]);
}
