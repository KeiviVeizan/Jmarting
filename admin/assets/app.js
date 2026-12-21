// Panel de catálogo — Marting. JavaScript puro, sin build.
const app = document.getElementById("app");
const CSRF = app.dataset.csrf;
const USUARIO = app.dataset.usuario;

const S = {
  lineas: [],
  sha: "",
  imagenes: new Map(), // id -> { dataUrl, tipo, bytes }
  vista: { tipo: "lista" }, // lista | linea
  sucio: false,
  publicando: false,
  mensaje: null, // { tipo: ok|error|info, texto }
  errores: null, // { titulo, detalles[] }
};

/* ---------------- utilidades ---------------- */
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const slugify = (t) =>
  t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50);

const nuevoId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

function imgSrc(ref) {
  if (typeof ref === "string" && ref.startsWith("pending:")) return S.imagenes.get(ref.slice(8))?.dataUrl ?? "";
  return ref || "";
}

async function api(accion, { metodo = "GET", cuerpo, query = "" } = {}) {
  const r = await fetch(`api.php?accion=${accion}${query}`, {
    method: metodo,
    credentials: "same-origin",
    headers: { "X-CSRF-Token": CSRF, ...(cuerpo ? { "Content-Type": "application/json" } : {}) },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const data = await r.json().catch(() => ({ error: "Respuesta inválida del servidor." }));
  if (r.status === 401) location.reload();
  if (!r.ok) {
    const e = new Error(data.error || "Error desconocido");
    e.detalles = data.detalles;
    e.status = r.status;
    throw e;
  }
  return data;
}

function marcarSucio() {
  S.sucio = true;
  const b = document.getElementById("btn-publicar");
  if (b) b.disabled = S.publicando;
  const m = document.querySelector(".publicar .msg");
  if (m && !S.mensaje) m.textContent = "Tienes cambios sin publicar.";
}
window.addEventListener("beforeunload", (e) => {
  if (S.sucio) { e.preventDefault(); e.returnValue = ""; }
});

/* ---------------- procesamiento de imágenes (en el navegador) ---------------- */
let modeloP = null;
async function cargarModelo(estado) {
  if (!modeloP) {
    modeloP = (async () => {
      const tf = await import("https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1");
      tf.env.allowLocalModels = false;
      const device = navigator.gpu ? "webgpu" : "wasm";
      const progress_callback = (p) => {
        if (p.status === "progress" && typeof p.progress === "number") estado(`Descargando el modelo de recorte… ${Math.round(p.progress)}% (solo la primera vez)`);
      };
      const nombre = "onnx-community/BiRefNet_lite"; // licencia MIT
      const model = await tf.AutoModel.from_pretrained(nombre, { dtype: "fp32", device, progress_callback });
      const processor = await tf.AutoProcessor.from_pretrained(nombre);
      return { tf, model, processor };
    })().catch((e) => { modeloP = null; throw e; });
  }
  return modeloP;
}

async function quitarFondoCanvas(canvas, estado) {
  const { tf, model, processor } = await cargarModelo(estado);
  estado("Quitando el fondo…");
  const imagen = await tf.RawImage.fromCanvas(canvas);
  const { pixel_values } = await processor(imagen);
  let salida;
  try { salida = await model({ input_image: pixel_values }); }
  catch { salida = await model({ input: pixel_values }); }
  const tensor = salida.output_image ?? salida.output ?? Object.values(salida)[0];
  const t0 = tensor[0];
  const dims = t0.dims;
  const h = dims[dims.length - 2], w = dims[dims.length - 1];
  const datos = t0.data;
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < h * w; i++) { const v = datos[i]; if (v < min) min = v; if (v > max) max = v; }
  const sigmoide = min < 0 || max > 1;

  const mc = document.createElement("canvas");
  mc.width = w; mc.height = h;
  const mctx = mc.getContext("2d");
  const md = mctx.createImageData(w, h);
  for (let i = 0; i < h * w; i++) {
    let v = datos[i];
    if (sigmoide) v = 1 / (1 + Math.exp(-v));
    const a = Math.max(0, Math.min(1, (v - 0.1) / 0.8));
    md.data[i * 4] = md.data[i * 4 + 1] = md.data[i * 4 + 2] = 255;
    md.data[i * 4 + 3] = Math.round(a * 255);
  }
  mctx.putImageData(md, 0, 0);

  const W = canvas.width, H = canvas.height;
  const escala = document.createElement("canvas");
  escala.width = W; escala.height = H;
  const ectx = escala.getContext("2d");
  ectx.imageSmoothingQuality = "high";
  ectx.drawImage(mc, 0, 0, W, H);
  const alfa = ectx.getImageData(0, 0, W, H).data;

  const res = document.createElement("canvas");
  res.width = W; res.height = H;
  const rctx = res.getContext("2d");
  rctx.drawImage(canvas, 0, 0);
  const px = rctx.getImageData(0, 0, W, H);
  for (let i = 0; i < W * H; i++) px.data[i * 4 + 3] = alfa[i * 4 + 3];
  rctx.putImageData(px, 0, 0);
  return res;
}

function recortarTransparencia(canvas) {
  const W = canvas.width, H = canvas.height;
  const d = canvas.getContext("2d").getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (d[(y * W + x) * 4 + 3] > 16) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 <= x0 || y1 <= y0) return canvas; // máscara vacía: no recortar
  const pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.04);
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
  x1 = Math.min(W - 1, x1 + pad); y1 = Math.min(H - 1, y1 + pad);
  const out = document.createElement("canvas");
  out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
  out.getContext("2d").drawImage(canvas, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

const blobADataUrl = (blob) =>
  new Promise((res, rej) => { const f = new FileReader(); f.onload = () => res(f.result); f.onerror = rej; f.readAsDataURL(blob); });

/** Redimensiona, (opcional) quita el fondo y convierte a WebP. */
async function procesarImagen(file, { quitarFondo, lado = 1000, estado = () => {} }) {
  if (!/^image\/(jpeg|png|webp|gif|avif)$/.test(file.type)) {
    throw new Error("Formato no soportado. Usa una imagen JPG, PNG o WebP.");
  }
  estado("Leyendo la imagen…");
  const bmp = await createImageBitmap(file);
  const esc = Math.min(1, lado / Math.max(bmp.width, bmp.height));
  const base = document.createElement("canvas");
  base.width = Math.round(bmp.width * esc); base.height = Math.round(bmp.height * esc);
  base.getContext("2d").drawImage(bmp, 0, 0, base.width, base.height);
  const antes = base.toDataURL("image/jpeg", 0.8);

  let salida = base, aviso = null;
  if (quitarFondo) {
    try { salida = recortarTransparencia(await quitarFondoCanvas(base, estado)); }
    catch (e) {
      console.error("Quitar fondo falló:", e);
      aviso = "No se pudo quitar el fondo automáticamente; se usará la imagen original.";
      salida = base;
    }
  }
  estado("Convirtiendo a WebP…");
  const blob = await new Promise((r) => salida.toBlob(r, "image/webp", 0.85));
  if (!blob) throw new Error("No se pudo convertir la imagen.");
  return { dataUrl: await blobADataUrl(blob), tipo: blob.type, bytes: blob.size, antes, aviso };
}

/* ---------------- vista previa ---------------- */
function tarjetaHtml(p, linea) {
  const src = esc(imgSrc(p.imagen));
  const completa = linea.mostrarEnlaces ? "" : " full-content";
  const soon = p.proximamente ? " coming-soon" : "";
  const badge = p.proximamente
    ? `<span class="badge"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>PRÓXIMAMENTE</span>`
    : "";
  const pie = p.proximamente
    ? `<div class="notify"><span>¡Mantente al tanto!</span><small>Te avisaremos cuando esté disponible.</small></div>`
    : linea.mostrarEnlaces && p.link
      ? `<a href="#" onclick="return false">Ver más información del producto</a>`
      : "";
  return `<article class="producto-card${completa}${soon}">${badge}<img src="${src}" alt=""><h2>${esc(p.titulo || "(sin título)")}</h2><p>${esc(p.descripcion || "")}</p>${pie}</article>`;
}

function previewHtml(linea, productos, conEncabezado) {
  const enc = conEncabezado
    ? `<section class="enc"><img src="${esc(imgSrc(linea.imagenEncabezado))}" alt=""><div class="ov"></div><h1>${esc(linea.titulo)}</h1></section>`
    : "";
  return `<!doctype html><html lang="es"><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Lato:wght@300;400;700;900&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/css/producto-card.css">
<style>body{margin:0;font-family:Lato,sans-serif}
.enc{position:relative;height:180px;overflow:hidden;display:grid;place-items:center}
.enc img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;aspect-ratio:auto}
.enc .ov{position:absolute;inset:0;background:#1c1c1d;opacity:.7}
.enc h1{position:relative;margin:0;color:#fff;font:400 3.5rem "Bebas Neue",sans-serif;text-align:center;padding:0 1rem}</style></head>
<body>${enc}<section class="catalogo-grid">${productos.map((p) => tarjetaHtml(p, linea)).join("")}</section></body></html>`;
}

function abrirPreview(titulo, html, ancho = true) {
  const d = document.createElement("dialog");
  if (ancho) d.className = "ancho";
  d.innerHTML = `<div class="cuerpo"><h2>${esc(titulo)}</h2><p class="muted">Así se verá en el sitio (la animación de entrada no se muestra aquí).</p><iframe sandbox title="Vista previa" id="pv"></iframe></div>
  <div class="pie"><button class="btn primario" value="cerrar">Cerrar</button></div>`;
  document.body.appendChild(d);
  d.querySelector("#pv").srcdoc = html;
  d.querySelector("button").addEventListener("click", () => d.close());
  d.addEventListener("close", () => d.remove());
  d.showModal();
}

/* ---------------- carga y render ---------------- */
async function cargar() {
  const r = await api("lineas");
  S.lineas = r.lineas;
  S.sha = r.sha;
}

function barraPublicar() {
  const m = S.mensaje
    ? `<span class="msg ${S.mensaje.tipo}" role="status">${esc(S.mensaje.texto)}</span>`
    : `<span class="msg muted" role="status">${S.sucio ? "Tienes cambios sin publicar." : "Todo publicado."}</span>`;
  return `<div class="publicar">${m}
    <button class="btn primario" id="btn-publicar" ${!S.sucio || S.publicando ? "disabled" : ""}>${S.publicando ? "Publicando…" : "Publicar cambios"}</button></div>`;
}

function erroresHtml() {
  if (!S.errores) return "";
  return `<div class="errores" role="alert"><strong>${esc(S.errores.titulo)}</strong>${
    S.errores.detalles?.length ? `<ul>${S.errores.detalles.map((d) => `<li>${esc(d)}</li>`).join("")}</ul>` : ""}</div>`;
}

function render() {
  const cuerpo = S.vista.tipo === "lista" ? vistaLista() : vistaLinea(S.vista.idx);
  app.innerHTML = `<header class="barra"><span class="titulo">Catálogo Marting</span>
      <span class="muted">${esc(USUARIO)}</span>
      <button class="btn chico" data-accion="salir">Salir</button></header>
    <main class="contenedor">${erroresHtml()}${cuerpo}</main>${barraPublicar()}`;
}

function vistaLista() {
  const items = S.lineas
    .map(
      (l, i) => `<div class="tarjeta fila entre">
      <div><h2>${esc(l.nombre)}</h2>
        <span class="muted">${l.productos.length} producto${l.productos.length === 1 ? "" : "s"} · /Productos/${esc(l.slug)}${l.enListado ? " · aparece en Productos" : ""}</span></div>
      <button class="btn primario" data-accion="editar-linea" data-i="${i}">Editar</button></div>`
    )
    .join("");
  return `<div class="fila entre" style="margin-bottom:1rem"><h1>Líneas de productos</h1>
    <button class="btn primario" data-accion="nueva-linea">+ Nueva línea</button></div>${items}`;
}

function widgetImagen(etiqueta, ref, campo, { fondo = false, ayuda = "" } = {}) {
  return `<div class="campo"><span class="etiqueta">${etiqueta}</span>
    ${ref ? `<img class="damero" src="${esc(imgSrc(ref))}" alt="" style="max-width:160px;max-height:120px;object-fit:contain">` : `<span class="muted">Sin imagen</span>`}
    <input type="file" accept="image/*" data-img="${campo}" aria-label="${esc(etiqueta)}">
    ${fondo ? `<label class="check"><input type="checkbox" data-fondo="${campo}"> Quitar el fondo automáticamente</label>` : ""}
    ${ayuda ? `<small>${ayuda}</small>` : ""}<div class="estado-img" data-estado="${campo}" hidden></div></div>`;
}

function vistaLinea(idx) {
  const l = S.lineas[idx];
  const prods = l.productos
    .map(
      (p, j) => `<div class="item">
      <img src="${esc(imgSrc(p.imagen))}" alt="">
      <div class="info"><strong>${esc(p.titulo)}${p.proximamente ? '<span class="etiqueta-px">Próximamente</span>' : ""}</strong>
        <span class="muted">${p.link ? "Con enlace" : "Sin enlace"}</span></div>
      <div class="fila">
        <button class="btn chico" data-accion="subir" data-j="${j}" ${j === 0 ? "disabled" : ""} aria-label="Subir ${esc(p.titulo)}">↑</button>
        <button class="btn chico" data-accion="bajar" data-j="${j}" ${j === l.productos.length - 1 ? "disabled" : ""} aria-label="Bajar ${esc(p.titulo)}">↓</button>
        <button class="btn chico" data-accion="editar-prod" data-j="${j}">Editar</button>
        <button class="btn chico peligro" data-accion="borrar-prod" data-j="${j}">Eliminar</button></div></div>`
    )
    .join("");
  return `<p class="migas"><button data-accion="volver">← Todas las líneas</button></p>
  <section class="tarjeta"><h2>${l._nueva ? "Nueva línea" : "Datos de la línea"}</h2>
    <div class="cuadricula">
      <div class="campo"><label for="f-nombre">Nombre <span class="req">*</span></label>
        <input type="text" id="f-nombre" data-l="nombre" value="${esc(l.nombre)}" maxlength="80">
        <small>Se muestra en el menú inferior y en la página Productos.</small></div>
      <div class="campo"><label for="f-titulo">Título de la página <span class="req">*</span></label>
        <input type="text" id="f-titulo" data-l="titulo" value="${esc(l.titulo)}" maxlength="120"></div>
    </div>
    <div class="campo"><label for="f-desc">Descripción corta para Google <span class="req">*</span></label>
      <textarea id="f-desc" data-l="descripcion" maxlength="300" style="min-height:4.5rem">${esc(l.descripcion)}</textarea>
      <small>Una o dos frases (máx. 160 caracteres recomendados).</small></div>
    <div class="campo"><label for="f-slug">Dirección web</label>
      <input type="text" id="f-slug" data-l="slug" value="${esc(l.slug)}" ${l._nueva ? "" : "readonly"} maxlength="50">
      <small>/Productos/${esc(l.slug || "…")} ${l._nueva ? "(se genera del nombre)" : "(no se puede cambiar para no romper enlaces)"}</small></div>
    <label class="check"><input type="checkbox" data-l="enListado" ${l.enListado ? "checked" : ""}> Mostrar esta línea en la página <em>Productos</em> y en el menú inferior (necesita logo)</label>
    <label class="check"><input type="checkbox" data-l="mostrarEnlaces" ${l.mostrarEnlaces ? "checked" : ""}> Mostrar el enlace «Ver más información» en cada producto
      <small>(desmárcalo para productos propios de Marting)</small></label>
    <div class="cuadricula">
      ${widgetImagen("Logo (para la página Productos)", l.logo, "logo", { fondo: true, ayuda: "Imagen horizontal con el logo de la marca." })}
      ${widgetImagen("Imagen del encabezado (opcional)", l.imagenEncabezado, "enc", { ayuda: "Si no subes una, se usa la imagen estándar." })}
    </div>
  </section>
  <section class="tarjeta"><div class="fila entre"><h2>Productos (${l.productos.length})</h2>
    <div class="fila"><button class="btn" data-accion="preview-linea">Vista previa de la página</button>
      <button class="btn primario" data-accion="nuevo-prod">+ Agregar producto</button></div></div>
    ${prods || '<p class="muted">Todavía no hay productos.</p>'}
  </section>
  ${l._nueva ? "" : `<p><button class="btn peligro" data-accion="borrar-linea">Eliminar esta línea</button></p>`}`;
}

/* ---------------- formulario de producto ---------------- */
function abrirProducto(idx, j) {
  const linea = S.lineas[idx];
  const draft = j == null
    ? { titulo: "", descripcion: "", imagen: "", link: "", alt: "", proximamente: false }
    : { ...linea.productos[j], link: linea.productos[j].link ?? "", alt: linea.productos[j].alt ?? "" };
  let archivo = null;
  let procesando = false;

  const d = document.createElement("dialog");
  d.innerHTML = `<form method="dialog" novalidate><div class="cuerpo">
    <h2>${j == null ? "Nuevo producto" : "Editar producto"}</h2>
    <div class="errores" id="p-err" role="alert" hidden></div>
    <div class="campo"><label for="p-titulo">Título <span class="req">*</span></label>
      <input type="text" id="p-titulo" value="${esc(draft.titulo)}" maxlength="160"></div>
    <div class="campo"><label for="p-desc">Descripción <span class="req">*</span></label>
      <textarea id="p-desc" maxlength="4000">${esc(draft.descripcion)}</textarea></div>
    <div class="campo"><span class="etiqueta">Imagen del producto <span class="req">*</span></span>
      <input type="file" accept="image/*" id="p-img" aria-label="Imagen del producto">
      <label class="check"><input type="checkbox" id="p-fondo" checked> Quitar el fondo automáticamente</label>
      <small>Sube la foto como la tengas (JPG, PNG…); se convierte a WebP sola. Revisa el resultado antes de guardar.</small>
      <div class="estado-img" id="p-estado" hidden></div>
      <div class="antes-despues" id="p-ad">${draft.imagen ? `<figure><img class="damero" src="${esc(imgSrc(draft.imagen))}" alt="Imagen actual"><figcaption class="muted">Imagen actual</figcaption></figure>` : ""}</div>
    </div>
    <div class="campo"><label for="p-link">Enlace de información (opcional)</label>
      <input type="url" id="p-link" value="${esc(draft.link)}" placeholder="https://…" style="padding:.6rem .7rem;border:2px solid var(--borde);border-radius:.5rem">
      <small>Déjalo vacío para productos propios.</small></div>
    <div class="campo"><label for="p-alt">Texto alternativo de la imagen (opcional)</label>
      <input type="text" id="p-alt" value="${esc(draft.alt)}" maxlength="200"><small>Para personas con lector de pantalla. Si está vacío se usa el título.</small></div>
    <label class="check"><input type="checkbox" id="p-px" ${draft.proximamente ? "checked" : ""}> Marcar como «Próximamente»</label>
  </div>
  <div class="pie"><button type="button" class="btn" id="p-cancel">Cancelar</button>
    <button type="button" class="btn" id="p-prev">Vista previa</button>
    <button type="button" class="btn primario" id="p-save">Guardar producto</button></div></form>`;
  document.body.appendChild(d);
  const q = (s) => d.querySelector(s);
  const mostrarEstado = (txt, malo = false) => { const e = q("#p-estado"); e.hidden = !txt; e.textContent = txt; e.classList.toggle("malo", malo); };

  async function procesar() {
    if (!archivo) return;
    procesando = true; q("#p-save").disabled = true;
    try {
      const r = await procesarImagen(archivo, { quitarFondo: q("#p-fondo").checked, estado: (t) => mostrarEstado(t) });
      const id = draft.imagen?.startsWith("pending:") ? draft.imagen.slice(8) : nuevoId();
      S.imagenes.set(id, { dataUrl: r.dataUrl, tipo: r.tipo, bytes: r.bytes });
      draft.imagen = "pending:" + id;
      q("#p-ad").innerHTML = `<figure><img src="${r.antes}" alt="Original"><figcaption class="muted">Original</figcaption></figure>
        <figure><img class="damero" src="${r.dataUrl}" alt="Resultado"><figcaption class="muted">Resultado (${Math.round(r.bytes / 1024)} KB, ${r.tipo === "image/webp" ? "WebP" : "PNG"})</figcaption></figure>`;
      mostrarEstado(r.aviso || "Imagen lista.", !!r.aviso);
    } catch (e) {
      mostrarEstado(e.message, true);
    } finally { procesando = false; q("#p-save").disabled = false; }
  }
  q("#p-img").addEventListener("change", (e) => { archivo = e.target.files[0] || null; procesar(); });
  q("#p-fondo").addEventListener("change", procesar);

  function leer() {
    draft.titulo = q("#p-titulo").value.trim();
    draft.descripcion = q("#p-desc").value.trim();
    draft.link = q("#p-link").value.trim();
    draft.alt = q("#p-alt").value.trim();
    draft.proximamente = q("#p-px").checked;
  }
  function validar() {
    const e = [];
    if (!draft.titulo) e.push("Falta el título.");
    if (!draft.descripcion) e.push("Falta la descripción.");
    if (!draft.imagen) e.push("Falta la imagen.");
    if (draft.link) { try { if (!/^https?:$/.test(new URL(draft.link).protocol)) throw 0; } catch { e.push("El enlace no es una dirección web válida (debe empezar con https://)."); } }
    return e;
  }
  q("#p-prev").addEventListener("click", () => {
    leer();
    const lista = linea.productos.slice();
    j == null ? lista.push(draft) : (lista[j] = draft);
    abrirPreview("Vista previa del producto", previewHtml(linea, [draft], false), false);
  });
  q("#p-cancel").addEventListener("click", () => d.close());
  q("#p-save").addEventListener("click", () => {
    if (procesando) return;
    leer();
    const errs = validar();
    const box = q("#p-err");
    if (errs.length) { box.hidden = false; box.innerHTML = `<ul>${errs.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`; return; }
    const limpio = { titulo: draft.titulo, descripcion: draft.descripcion, imagen: draft.imagen };
    if (draft.alt) limpio.alt = draft.alt;
    if (draft.link) limpio.link = draft.link;
    if (draft.proximamente) limpio.proximamente = true;
    j == null ? linea.productos.push(limpio) : (linea.productos[j] = limpio);
    marcarSucio(); d.close(); render();
  });
  d.addEventListener("close", () => d.remove());
  d.showModal();
}

/* ---------------- subida de logo / encabezado ---------------- */
async function subirImagenLinea(campo, input) {
  const linea = S.lineas[S.vista.idx];
  const archivo = input.files[0];
  if (!archivo) return;
  const estadoEl = document.querySelector(`[data-estado="${campo}"]`);
  const fondo = document.querySelector(`[data-fondo="${campo}"]`)?.checked ?? false;
  const pon = (t, malo = false) => { estadoEl.hidden = !t; estadoEl.textContent = t; estadoEl.classList.toggle("malo", malo); };
  try {
    const r = await procesarImagen(archivo, { quitarFondo: fondo, lado: campo === "enc" ? 1600 : 800, estado: (t) => pon(t) });
    const id = nuevoId();
    S.imagenes.set(id, { dataUrl: r.dataUrl, tipo: r.tipo, bytes: r.bytes });
    linea[campo === "logo" ? "logo" : "imagenEncabezado"] = "pending:" + id;
    marcarSucio();
    // refrescar solo la miniatura sin perder lo escrito
    const img = input.closest(".campo").querySelector("img.damero");
    if (img) img.src = r.dataUrl; else render();
    pon(r.aviso || "Imagen lista.", !!r.aviso);
  } catch (e) { pon(e.message, true); }
}

/* ---------------- publicar ---------------- */
async function publicar() {
  S.publicando = true; S.errores = null;
  S.mensaje = { tipo: "info", texto: "Enviando cambios…" };
  render();
  try {
    const lineas = JSON.parse(JSON.stringify(S.lineas, (k, v) => (k.startsWith("_") ? undefined : v)));
    const usadas = new Set();
    JSON.stringify(lineas, (k, v) => { if (typeof v === "string" && v.startsWith("pending:")) usadas.add(v.slice(8)); return v; });
    const imagenes = {};
    usadas.forEach((id) => { imagenes[id] = S.imagenes.get(id).dataUrl; });
    const r = await api("guardar", { metodo: "POST", cuerpo: { lineas, sha: S.sha, imagenes } });
    S.mensaje = { tipo: "info", texto: "Cambios enviados. Publicando el sitio (2–3 minutos)…" };
    S.sucio = false;
    render();
    await esperarDespliegue(r.commit);
  } catch (e) {
    S.errores = { titulo: e.message, detalles: e.detalles };
    S.mensaje = { tipo: "error", texto: "No se pudo publicar." };
  } finally { S.publicando = false; render(); }
}

async function esperarDespliegue(commit) {
  const limite = Date.now() + 12 * 60 * 1000;
  while (Date.now() < limite) {
    await new Promise((r) => setTimeout(r, 6000));
    let est;
    try { est = await api("estado", { query: "&commit=" + commit }); } catch { continue; }
    if (est.estado === "publicado") {
      await cargar(); S.imagenes.clear();
      S.mensaje = { tipo: "ok", texto: "¡Publicado! Los cambios ya están en el sitio." };
      return;
    }
    if (est.estado === "error") {
      S.errores = { titulo: "El sitio no se pudo publicar. Los cambios quedaron guardados pero no se ven todavía; avisa a soporte.", detalles: [] };
      S.mensaje = { tipo: "error", texto: "Error al publicar el sitio." };
      return;
    }
  }
  S.mensaje = { tipo: "info", texto: "La publicación está tardando más de lo normal. Revisa el sitio en unos minutos." };
}

/* ---------------- eventos ---------------- */
app.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-accion], #btn-publicar");
  if (!b) return;
  if (b.id === "btn-publicar") return publicar();
  const a = b.dataset.accion;
  const idx = S.vista.idx;
  const j = Number(b.dataset.j);
  const linea = S.lineas[idx];
  switch (a) {
    case "salir":
      if (S.sucio && !confirm("Tienes cambios sin publicar. ¿Salir de todos modos?")) return;
      S.sucio = false; document.getElementById("form-salir").submit(); break;
    case "editar-linea": S.vista = { tipo: "linea", idx: Number(b.dataset.i) }; S.mensaje = null; render(); break;
    case "nueva-linea":
      S.lineas.push({ id: "", slug: "", nombre: "", titulo: "", descripcion: "", imagenEncabezado: "/images/product-section.webp",
        enListado: true, mostrarEnlaces: true, productos: [], _nueva: true, _tituloAuto: true });
      S.vista = { tipo: "linea", idx: S.lineas.length - 1 }; marcarSucio(); render(); break;
    case "volver": {
      const l = S.lineas[idx];
      if (l?._nueva && !l.nombre && !l.productos.length) S.lineas.splice(idx, 1);
      S.vista = { tipo: "lista" }; render(); break;
    }
    case "nuevo-prod": abrirProducto(idx, null); break;
    case "editar-prod": abrirProducto(idx, j); break;
    case "borrar-prod":
      if (confirm(`¿Eliminar «${linea.productos[j].titulo}»?`)) { linea.productos.splice(j, 1); marcarSucio(); render(); }
      break;
    case "subir": [linea.productos[j - 1], linea.productos[j]] = [linea.productos[j], linea.productos[j - 1]]; marcarSucio(); render(); break;
    case "bajar": [linea.productos[j + 1], linea.productos[j]] = [linea.productos[j], linea.productos[j + 1]]; marcarSucio(); render(); break;
    case "borrar-linea":
      if (confirm(`¿Eliminar la línea «${linea.nombre}» con todos sus productos? Se publicará al darle «Publicar cambios».`)) {
        S.lineas.splice(idx, 1); S.vista = { tipo: "lista" }; marcarSucio(); render();
      }
      break;
    case "preview-linea": abrirPreview(linea.titulo || linea.nombre, previewHtml(linea, linea.productos, true)); break;
  }
});

app.addEventListener("input", (e) => {
  const t = e.target;
  if (!t.dataset.l || S.vista.tipo !== "linea") return;
  const l = S.lineas[S.vista.idx];
  const campo = t.dataset.l;
  if (t.type === "checkbox") { l[campo] = t.checked; marcarSucio(); return; }
  l[campo] = t.value;
  if (l._nueva && campo === "nombre") {
    l.slug = slugify(t.value); l.id = l.slug;
    document.getElementById("f-slug").value = l.slug;
    if (l._tituloAuto) { l.titulo = t.value ? "PRODUCTOS " + t.value.toUpperCase() : ""; document.getElementById("f-titulo").value = l.titulo; }
  }
  if (campo === "titulo") l._tituloAuto = false;
  if (campo === "slug") { l.slug = slugify(t.value); l.id = l.slug; }
  marcarSucio();
});

app.addEventListener("change", (e) => {
  const t = e.target;
  if (t.dataset.img) subirImagenLinea(t.dataset.img, t);
});

/* ---------------- arranque ---------------- */
try {
  await cargar();
  render();
} catch (e) {
  app.innerHTML = `<main class="contenedor"><div class="errores" role="alert"><strong>No se pudo cargar el catálogo.</strong><br>${esc(e.message)}</div></main>`;
}
