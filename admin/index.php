<?php
declare(strict_types=1);
require __DIR__ . '/inc/bootstrap.php';
cabeceras_seguras();
iniciar_sesion();

$error = '';
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (!csrf_valido($_POST['csrf'] ?? null)) {
        $error = 'La página caducó. Inténtalo de nuevo.';
    } elseif (($_POST['accion'] ?? '') === 'salir') {
        $_SESSION = [];
        session_destroy();
        header('Location: ./');
        exit;
    } elseif (bloqueado()) {
        $error = 'Demasiados intentos. Espera 15 minutos.';
    } else {
        $u = trim((string)($_POST['usuario'] ?? ''));
        $p = (string)($_POST['clave'] ?? '');
        $hash = config()['usuarios'][$u] ?? null;
        // password_verify con un hash falso evita diferencias de tiempo si el usuario no existe
        $ok = password_verify($p, is_string($hash) ? $hash : '$2y$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ01234');
        if ($hash && $ok) {
            limpiar_fallos();
            session_regenerate_id(true);
            $_SESSION['usuario'] = $u;
            $_SESSION['csrf'] = bin2hex(random_bytes(32));
            header('Location: ./');
            exit;
        }
        registrar_fallo();
        $error = 'Usuario o contraseña incorrectos.';
    }
}

$logueado = usuario_actual() !== null;
$csrf = csrf_token();
?><!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>Panel de catálogo | Marting</title>
  <link rel="stylesheet" href="assets/app.css">
</head>
<body>
<?php if (!$logueado): ?>
  <main class="login">
    <form method="post" class="login-card">
      <img src="/logo-principal.webp" alt="Marting" width="180" height="43">
      <h1>Panel de catálogo</h1>
      <?php if ($error): ?><p class="error" role="alert"><?= htmlspecialchars($error) ?></p><?php endif; ?>
      <input type="hidden" name="csrf" value="<?= htmlspecialchars($csrf) ?>">
      <label for="usuario">Usuario</label>
      <input id="usuario" name="usuario" autocomplete="username" required autofocus>
      <label for="clave">Contraseña</label>
      <input id="clave" name="clave" type="password" autocomplete="current-password" required>
      <button type="submit" class="btn primario">Entrar</button>
    </form>
  </main>
<?php else: ?>
  <div id="app" data-csrf="<?= htmlspecialchars($csrf) ?>" data-usuario="<?= htmlspecialchars(usuario_actual()) ?>">
    <p class="cargando">Cargando panel…</p>
  </div>
  <form method="post" id="form-salir" hidden>
    <input type="hidden" name="csrf" value="<?= htmlspecialchars($csrf) ?>">
    <input type="hidden" name="accion" value="salir">
  </form>
  <script type="module" src="assets/app.js"></script>
<?php endif; ?>
</body>
</html>
