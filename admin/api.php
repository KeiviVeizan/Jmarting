<?php
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';
require __DIR__ . '/inc/github.php';
require __DIR__ . '/inc/catalogo.php';

cabeceras_seguras();
if (!usuario_actual()) json_out(['error' => 'Sesión caducada. Vuelve a iniciar sesión.'], 401);

$accion = $_GET['accion'] ?? '';
$esPost = $_SERVER['REQUEST_METHOD'] === 'POST';
if ($esPost && !csrf_valido($_SERVER['HTTP_X_CSRF_TOKEN'] ?? null)) {
    json_out(['error' => 'Token de seguridad inválido. Recarga la página.'], 403);
}

try {
    switch ($accion) {
        case 'lineas':
            [$lineas, $sha] = leer_lineas();
            json_out(['lineas' => $lineas, 'sha' => $sha]);

        case 'guardar':
            if (!$esPost) json_out(['error' => 'Método no permitido.'], 405);
            $in = json_decode((string)file_get_contents('php://input'), true);
            if (!is_array($in) || !isset($in['lineas'], $in['sha'])) json_out(['error' => 'Datos incompletos.'], 400);

            // Evitar pisar cambios hechos por otra persona
            [, $shaActual] = leer_lineas();
            if (!hash_equals($shaActual, (string)$in['sha'])) {
                json_out(['error' => 'El catálogo cambió mientras editabas (otra persona o un despliegue). Recarga la página y repite tus cambios.'], 409);
            }

            // Reemplazar referencias "pending:ID" por rutas definitivas y preparar las imágenes
            $imagenes = is_array($in['imagenes'] ?? null) ? $in['imagenes'] : [];
            $archivos = [];
            $usadas = [];
            $lineas = $in['lineas'];
            $erroresImg = [];
            $resolver = function (&$ref, string $carpeta, string $base) use ($imagenes, &$archivos, &$usadas, &$erroresImg) {
                if (!is_string($ref) || !str_starts_with($ref, 'pending:')) return;
                $id = substr($ref, 8);
                if (!isset($imagenes[$id]) || !is_string($imagenes[$id])) { $erroresImg[] = "Falta una imagen nueva ($base)."; return; }
                if (isset($usadas[$id])) { $ref = $usadas[$id]; return; }
                try {
                    [$bin, $ext] = procesar_imagen($imagenes[$id]);
                } catch (RuntimeException $e) { $erroresImg[] = "$base: " . $e->getMessage(); return; }
                $ruta = '/images/catalogo/' . $carpeta . '/' . slugify($base) . '-' . bin2hex(random_bytes(3)) . '.' . $ext;
                $archivos['public' . $ruta] = ['binario' => $bin];
                $usadas[$id] = $ruta;
                $ref = $ruta;
            };
            foreach ($lineas as &$l) {
                if (!is_array($l)) continue;
                $carpeta = slugify((string)($l['slug'] ?? 'linea'));
                if (isset($l['logo'])) $resolver($l['logo'], $carpeta, 'logo-' . ($l['nombre'] ?? ''));
                if (isset($l['imagenEncabezado'])) $resolver($l['imagenEncabezado'], $carpeta, 'encabezado');
                if (isset($l['productos']) && is_array($l['productos'])) {
                    foreach (array_keys($l['productos']) as $k) {
                        if (is_array($l['productos'][$k]) && isset($l['productos'][$k]['imagen'])) {
                            $resolver($l['productos'][$k]['imagen'], $carpeta, (string)($l['productos'][$k]['titulo'] ?? 'producto'));
                        }
                    }
                }
            }
            unset($l);
            if ($erroresImg) json_out(['error' => 'Problemas con las imágenes.', 'detalles' => $erroresImg], 422);

            [$limpias, $errores] = normalizar_lineas($lineas);
            if ($errores) json_out(['error' => 'Revisa los datos antes de publicar.', 'detalles' => $errores], 422);

            $archivos['src/content/lineas.json'] = ['texto' => json_encode($limpias, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n"];
            $usuario = usuario_actual();
            $commit = commit_archivos($archivos, "Catálogo actualizado desde el panel ($usuario)");
            json_out(['ok' => true, 'commit' => $commit]);

        case 'estado':
            $sha = (string)($_GET['commit'] ?? '');
            if (!preg_match('/^[0-9a-f]{40}$/', $sha)) json_out(['error' => 'Commit inválido.'], 400);
            json_out(estado_despliegue($sha));

        default:
            json_out(['error' => 'Acción desconocida.'], 404);
    }
} catch (RuntimeException $e) {
    json_out(['error' => $e->getMessage()], 502);
} catch (Throwable $e) {
    error_log('admin error: ' . $e);
    json_out(['error' => 'Error interno del panel.'], 500);
}
