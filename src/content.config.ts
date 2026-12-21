import { defineCollection, z } from "astro:content";
import { file } from "astro/loaders";

const producto = z.object({
  titulo: z.string().trim().min(1, "El título es obligatorio"),
  descripcion: z.string().trim().min(1, "La descripción es obligatoria"),
  imagen: z.string().min(1, "La imagen es obligatoria").startsWith("/", "La ruta de la imagen debe empezar con /"),
  alt: z.string().optional(), // texto alternativo; por defecto se usa el título
  link: z.string().url("El enlace no es una URL válida").optional(), // opcional: los productos locales no lo tienen
  proximamente: z.boolean().optional(),
});

const lineas = defineCollection({
  loader: file("src/content/lineas.json"),
  schema: z.object({
    slug: z.string().regex(/^[A-Za-z0-9-]+$/, "El slug solo admite letras, números y guiones"),
    nombre: z.string().min(1), // nombre corto (footer, listados)
    titulo: z.string().min(1), // título de la página
    descripcion: z.string().min(1), // meta description (SEO)
    imagenEncabezado: z.string().default("/images/product-section.webp"),
    logo: z.string().optional(), // si existe junto a enListado, aparece en /products
    enListado: z.boolean().default(false), // aparece en /products y en el footer
    mostrarEnlaces: z.boolean().default(true), // false: productos propios, sin enlace externo
    productos: z.array(producto),
  }),
});

export const collections = { lineas };
