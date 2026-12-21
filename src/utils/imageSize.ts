import sharp from "sharp";
import { existsSync } from "node:fs";
import { join } from "node:path";

const cache = new Map<string, { width: number; height: number } | null>();

/**
 * Devuelve el ancho/alto reales de una imagen de /public (ej. "/images/x.webp").
 * Se usa en build para poner width/height y evitar saltos de layout (CLS).
 */
export async function imageSize(src: string) {
  if (!src || !src.startsWith("/")) return null;
  if (cache.has(src)) return cache.get(src)!;
  const file = join(process.cwd(), "public", decodeURIComponent(src));
  let result: { width: number; height: number } | null = null;
  if (existsSync(file)) {
    try {
      const m = await sharp(file).metadata();
      if (m.width && m.height) result = { width: m.width, height: m.height };
    } catch {
      result = null;
    }
  }
  cache.set(src, result);
  return result;
}
