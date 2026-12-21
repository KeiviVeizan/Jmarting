<?php
declare(strict_types=1);

const MAX_LADO = 1200;          // px; si la imagen es más grande se reduce
const MAX_BYTES = 3 * 1024 * 1024;

function slugify(string $t): string {
    $t = iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $t) ?: $t;
    $t = strtolower(preg_replace('/[^A-Za-z0-9]+/', '-', $t));
    $t = trim($t, '-');
    return $t !== '' ? substr($t, 0, 50) : 'producto';
}

/**
 * Valida y normaliza el catálogo completo. Devuelve [lineas_limpias, errores].
 * Solo se conservan las claves permitidas (el panel no puede inyectar campos).
 */
function normalizar_lineas(array $lineas): array {
    $errores = [];
    $out = [];
    $slugs = [];
    $texto = fn($v, int $max) => is_string($v) ? trim(mb_substr($v, 0, $max)) : '';
    $ruta_ok = fn($v) => is_string($v) && preg_match('#^/[\p{L}\p{N}_./ %()+&-]+\.(webp|png|jpe?g|svg)$#iu', $v) && !str_contains($v, '..');
    $url_ok = fn($v) => is_string($v) && preg_match('#^https?://#i', $v) && filter_var($v, FILTER_VALIDATE_URL);

    foreach ($lineas as $i => $l) {
        $n = $i + 1;
        if (!is_array($l)) { $errores[] = "Línea $n inválida."; continue; }
        $slug = (string)($l['slug'] ?? '');
        if (!preg_match('/^[A-Za-z0-9-]+$/', $slug)) $errores[] = "Línea $n: el identificador (slug) no es válido.";
        if (isset($slugs[strtolower($slug)])) $errores[] = "Línea $n: el identificador «$slug» está repetido.";
        $slugs[strtolower($slug)] = true;

        $nombre = $texto($l['nombre'] ?? '', 80);
        $titulo = $texto($l['titulo'] ?? '', 120);
        $desc = $texto($l['descripcion'] ?? '', 300);
        if ($nombre === '') $errores[] = "Línea $n: falta el nombre.";
        if ($titulo === '') $errores[] = "Línea «$nombre»: falta el título de la página.";
        if ($desc === '') $errores[] = "Línea «$nombre»: falta la descripción para Google.";

        $enc = $l['imagenEncabezado'] ?? '/images/product-section.webp';
        if (!$ruta_ok($enc)) $errores[] = "Línea «$nombre»: imagen de encabezado inválida.";
        $logo = $l['logo'] ?? null;
        if ($logo !== null && !$ruta_ok($logo)) $errores[] = "Línea «$nombre»: logo inválido.";
        $enListado = (bool)($l['enListado'] ?? false);
        if ($enListado && !$logo) $errores[] = "Línea «$nombre»: para mostrarla en Productos necesita un logo.";

        $prods = [];
        foreach (($l['productos'] ?? []) as $j => $p) {
            $m = $j + 1;
            $pt = $texto($p['titulo'] ?? '', 160);
            $pd = $texto($p['descripcion'] ?? '', 4000);
            $pi = $p['imagen'] ?? '';
            if ($pt === '') $errores[] = "«$nombre», producto $m: falta el título.";
            if ($pd === '') $errores[] = "«$nombre», producto «$pt»: falta la descripción.";
            if (!$ruta_ok($pi)) $errores[] = "«$nombre», producto «$pt»: falta la imagen.";
            $prod = ['titulo' => $pt, 'descripcion' => $pd, 'imagen' => $pi];
            $alt = $texto($p['alt'] ?? '', 200);
            if ($alt !== '') $prod['alt'] = $alt;
            $link = $texto($p['link'] ?? '', 500);
            if ($link !== '') {
                if (!$url_ok($link)) $errores[] = "«$nombre», producto «$pt»: el enlace no es una dirección web válida.";
                else $prod['link'] = $link;
            }
            if (!empty($p['proximamente'])) $prod['proximamente'] = true;
            $prods[] = $prod;
        }

        $linea = ['id' => $slug, 'slug' => $slug, 'nombre' => $nombre, 'titulo' => $titulo, 'descripcion' => $desc,
                  'imagenEncabezado' => $enc];
        if ($logo) $linea['logo'] = $logo;
        $linea['enListado'] = $enListado;
        $linea['mostrarEnlaces'] = (bool)($l['mostrarEnlaces'] ?? true);
        $linea['productos'] = $prods;
        $out[] = $linea;
    }
    return [$out, $errores];
}

/**
 * Valida una imagen recibida (base64) y la devuelve como WebP (o PNG si el servidor no soporta WebP).
 * Devuelve [binario, extension].
 */
function procesar_imagen(string $b64): array {
    if (str_contains($b64, ',')) $b64 = substr($b64, strpos($b64, ',') + 1);
    $bin = base64_decode($b64, true);
    if ($bin === false || $bin === '') throw new RuntimeException('Imagen corrupta.');
    if (strlen($bin) > MAX_BYTES) throw new RuntimeException('La imagen pesa más de 3 MB.');

    $mime = (new finfo(FILEINFO_MIME_TYPE))->buffer($bin);
    if (!in_array($mime, ['image/webp', 'image/png', 'image/jpeg'], true)) {
        throw new RuntimeException('Formato de imagen no permitido.');
    }
    $info = @getimagesizefromstring($bin);
    if (!$info || $info[0] > 6000 || $info[1] > 6000) throw new RuntimeException('Dimensiones de imagen no válidas.');

    $necesitaReducir = max($info[0], $info[1]) > MAX_LADO;
    if ($mime === 'image/webp' && !$necesitaReducir) return [$bin, 'webp'];

    if (!function_exists('imagecreatefromstring')) throw new RuntimeException('El servidor no puede procesar imágenes (GD).');
    $im = @imagecreatefromstring($bin);
    if (!$im) throw new RuntimeException('No se pudo leer la imagen.');
    if ($necesitaReducir) {
        $esc = MAX_LADO / max($info[0], $info[1]);
        $r = imagescale($im, (int)round($info[0] * $esc), (int)round($info[1] * $esc));
        if ($r) { imagedestroy($im); $im = $r; }
    }
    imagepalettetotruecolor($im);
    imagealphablending($im, false);
    imagesavealpha($im, true);
    ob_start();
    if (function_exists('imagewebp')) { imagewebp($im, null, 85); $ext = 'webp'; }
    else { imagepng($im, null, 8); $ext = 'png'; }
    $out = (string)ob_get_clean();
    imagedestroy($im);
    return [$out, $ext];
}
