<?php
declare(strict_types=1);

/** Carga la configuración (fuera de public_html si es posible). */
function config(): array {
    static $cfg = null;
    if ($cfg !== null) return $cfg;
    $candidatos = [
        getenv('JMARTING_ADMIN_CONFIG') ?: '',
        dirname(__DIR__, 3) . '/jmarting-admin/config.php', // fuera de public_html
        dirname(__DIR__) . '/config.php',                   // solo pruebas locales
    ];
    foreach ($candidatos as $ruta) {
        if ($ruta !== '' && is_file($ruta)) { $cfg = require $ruta; return $cfg; }
    }
    http_response_code(500);
    exit('Falta el archivo de configuración del panel (ver admin/README.md).');
}

function iniciar_sesion(): void {
    if (session_status() === PHP_SESSION_ACTIVE) return;
    $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
    session_name('jm_admin');
    session_set_cookie_params([
        'lifetime' => 0, 'path' => rtrim(dirname($_SERVER['SCRIPT_NAME'] ?? '/'), '/') ?: '/', 'secure' => $https,
        'httponly' => true, 'samesite' => 'Strict',
    ]);
    session_start();
    // Caduca tras 2 horas sin actividad
    if (isset($_SESSION['ultimo']) && time() - $_SESSION['ultimo'] > 7200) {
        $_SESSION = [];
        session_regenerate_id(true);
    }
    $_SESSION['ultimo'] = time();
}

function csrf_token(): string {
    iniciar_sesion();
    if (empty($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(32));
    return $_SESSION['csrf'];
}

function csrf_valido(?string $t): bool {
    iniciar_sesion();
    return !empty($_SESSION['csrf']) && is_string($t) && hash_equals($_SESSION['csrf'], $t);
}

function usuario_actual(): ?string {
    iniciar_sesion();
    return $_SESSION['usuario'] ?? null;
}

function json_out(array $data, int $code = 200): never {
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function cabeceras_seguras(): void {
    header('X-Frame-Options: SAMEORIGIN');
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: same-origin');
    header('X-Robots-Tag: noindex, nofollow');
}

/* ---------- Límite de intentos de login ---------- */
function intentos_archivo(): string {
    $ip = $_SERVER['REMOTE_ADDR'] ?? 'x';
    return sys_get_temp_dir() . '/jm_admin_login_' . hash('sha256', $ip) . '.json';
}
function bloqueado(): bool {
    $f = intentos_archivo();
    if (!is_file($f)) return false;
    $d = json_decode((string)file_get_contents($f), true) ?: [];
    $recientes = array_filter($d, fn($t) => $t > time() - 900);
    return count($recientes) >= 5;
}
function registrar_fallo(): void {
    $f = intentos_archivo();
    $d = is_file($f) ? (json_decode((string)file_get_contents($f), true) ?: []) : [];
    $d = array_values(array_filter($d, fn($t) => $t > time() - 900));
    $d[] = time();
    file_put_contents($f, json_encode($d), LOCK_EX);
}
function limpiar_fallos(): void { @unlink(intentos_archivo()); }
