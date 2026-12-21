# Panel de catálogo (/admin)

Permite al cliente crear líneas y productos sin tocar código. Flujo:

1. El cliente entra a `https://www.jmarting.com/admin/` con usuario y contraseña.
2. Edita líneas/productos. Las imágenes se convierten a **WebP** y (opcional) se **quita el fondo** en su navegador.
3. «Publicar cambios» → el servidor PHP crea **un commit** en GitHub (`src/content/lineas.json` + imágenes).
4. GitHub Actions (`.github/workflows/deploy.yml`) compila Astro y sube el sitio a SiteGround por SSH (2–3 min).
5. El panel muestra «Publicando…» → «¡Publicado!».

Si `lineas.json` queda mal, el build falla y **no se despliega nada** (el sitio anterior sigue intacto).

## Puesta en marcha (una sola vez)

### 1. Token de GitHub (fine-grained)
GitHub → Settings → Developer settings → Fine-grained tokens → repositorio **Jmarting** solamente.
Permisos: **Contents: Read and write**, **Actions: Read-only**, **Metadata: Read-only**.

### 2. Configuración del panel en SiteGround
Copia `admin/config.example.php` a `<carpeta-del-dominio>/jmarting-admin/config.php`
(**fuera de `public_html`**) y completa usuarios (hash con `password_hash`) y token.

### 3. Secrets del repositorio (Settings → Secrets and variables → Actions)
| Secret | Valor |
|---|---|
| `SG_HOST` | host SSH de SiteGround (Site Tools → Devs → SSH Keys Manager) |
| `SG_PORT` | `18765` |
| `SG_USER` | usuario SSH |
| `SG_SSH_KEY` | llave privada (creada en SSH Keys Manager; la pública queda en SiteGround) |
| `SG_PATH` | ruta absoluta de `public_html`, p. ej. `/home/USUARIO/www/jmarting.com/public_html/` |

### 4. Primer despliegue
Haz push a `main`. El workflow sube el sitio y la carpeta `admin/`.

## Seguridad
- Sesión con cookie `HttpOnly` + `SameSite=Strict`, token CSRF en cada escritura, límite de 5 intentos / 15 min.
- El servidor revalida todo (campos, rutas, URLs) y las imágenes (tipo real, tamaño, dimensiones).
- El token de GitHub nunca llega al navegador.
- `/admin/` está en `robots.txt` como `Disallow` y con `noindex`.

## Notas
- El recorte de fondo usa `onnx-community/BiRefNet_lite` (MIT) con Transformers.js desde jsDelivr; el modelo (~200 MB) se descarga la primera vez y queda en la caché del navegador. Si falla, se usa la imagen original.
- Requiere PHP 8.1+ con `curl`, `fileinfo` y (recomendado) `gd` con WebP.
