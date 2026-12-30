# Carta App 🍽️📲

> **El ecosistema gastronómico y plataforma SaaS de cartas digitales interactivas sin comisiones.**  
> Conectamos bares, restaurantes, cafeterías y food trucks directamente con sus comensales: Paseo Gastronómico interactivo, promociones verificadas, pedidos directos por WhatsApp o en mesa, y atribución comercial de punta a punta.

---

## ⚡ Características Principales

### 🗺️ 1. Descubrimiento B2C (`/`, `/mapa`, `/menu-principal`, `/que-hacemos`)
* **Portada B2C 100% Estática (Edge CDN):** Entrada inmediata orientada a comensales para explorar promociones cercanas, abrir el Paseo Gastronómico o instalar la PWA, con enlace discreto para dueños de locales.
* **Paseo Gastronómico (`/mapa`):** Mapa interactivo con íconos gastronómicos ilustrados, soporte multitáctil (*pinch-to-zoom* y rueda), filtros por rubro/food trucks y **Puntos de Evento** creados por administradores donde los locales se adhieren.
* **Explorar (`/menu-principal`):** Carrusel de promociones activas por 15 días con rotación aleatoria anti-spam y directorio filtrable por barrio, rubro y destacados.
* **Muro Editorial (`¿Qué hacemos?`):** Novedades y lanzamientos curados con galería de hasta 3 fotos y acceso en 1 clic a la carta o WhatsApp del local.

---

### 📱 2. Carta Digital White-Label para Comensales (`/p/[slug]`)
* **4 Vistas y Motor de Plantillas:** Modos *Feed*, *Lista*, *Grilla*, *Editorial* y *Reels* en pantalla completa, además de soporte para variantes de precio (tamaños/porciones), tablas matriciales y filtros dietarios (*Sin TACC*, *Vegano*, *Vegetariano*, *Picante*).
* **Doble Flujo de Pedidos sin Comisiones:**
  * **En mesa (Mostrar al mozo):** Resumen claro y tipográfico para tomar el pedido sin errores.
  * **WhatsApp Directo (`wa.me`):** Detalle estructurado con variantes, cantidades y total listo para enviar al local.
* **PWA White-Label por Local:** Cada carta `/p/[slug]` cuenta con su propio `manifest.webmanifest` e íconos PNG generados dinámicamente con la identidad del negocio.

---

### 🛠️ 3. Panel del Dueño y Moderación por Tickets (`/admin`)
* **Simulador Móvil en Vivo:** Vista previa instantánea de cambios de diseño, tipografía, texturas y catálogo.
* **Gestión Multi-Sucursal y Food Trucks:** Herencia de catálogo desde la casa matriz con exclusión selectiva de platos por sucursal.
* **Optimización Inteligente de Medios y Limpieza de Huérfanos:** Compresión de fotos a WebP (~150 KB), logos en PNG compatibles con PWA, videos cortos de hasta **4 MB** y limpieza automática en servidor verificando referencias cruzadas en toda la base de datos.
* **Sistema de Solicitudes Moderadas:** Los locales envían tickets para publicar promociones o fijar/mover su punto en el Paseo Gastronómico; los Super-Administradores verifican, contactan por WhatsApp en 1 clic y aprueban o rechazan.

---

### 📈 4. Marketing, Atribución UTM, Predictibilidad y CRM (`/marketing`)
* **Atribución First-Party sin Cookies de Terceros:** Captura automática de `utm_source`, `utm_medium`, `utm_campaign` y `utm_content` con persistencia de 30 días, conectando cada escaneo de QR o clic en anuncio con pedidos B2C, altas Free y suscripciones pagas.
* **Simulador de Predictibilidad:** Proyección en escenarios Conservador (`-20%`), Esperado y Optimista (`+20%`) de visitas, pedidos, altas Free, conversiones pagas, MRR, CAC y meses de *Payback*, con semáforo de confianza estadística.
* **Generador de Campañas y QRs HD (1024×1024 px):** Códigos QR nítidos sin suavizado borroso listos para stickers, folletos de calle e imprenta.
* **CRM Operativo Territorial y Alertas de Vencimiento:** Directorio filtrable por barrio de CABA, estado en el mapa, cantidad de platos y estado comercial, con plantillas contextuales de WhatsApp en 1 clic y bandeja preventiva de vencimientos (`≤ 3d`, `4–15d` y *win-back* de recién vencidos), sin exponer jamás datos sensibles de cobro.

---

### 💳 5. Modelo Freemium y Facturación USD / Dólar MEP (Mercado Pago)
* **Plan Free Permanente:** 1 negocio gratuito sin vencimiento con acceso a todas las vistas de carta, QR, PDF y pedidos por WhatsApp.
* **Planes Multi-Negocio cotizados en USD al Dólar MEP en ARS:**
  * **Plan Mensual (`USD 50 / mes`):** Hasta 3 negocios activos (principal + 2 sucursales o food trucks) + soporte prioritario.
  * **Plan Anual (`USD 500 / año` · 2 meses bonificados):** Todo lo incluido en Mensual + contacto directo con el equipo de desarrollo para integraciones personalizadas.
  * **Cupo Extra (`USD 25` pago único):** Suma sucursales o food trucks adicionales.
* **Integridad Financiera Anti-Fraude:** El monto exacto en ARS calculado al Dólar MEP se congela en la preferencia firmada de Mercado Pago (`expected_ars`) y se valida de forma estricta en webhooks idempotentes con bloqueo atómico en PostgreSQL.

---

## 🏛️ Stack Tecnológico

* **Frontend:** Next.js 14 (App Router), React 18, TypeScript, TailwindCSS, Lucide Icons, Leaflet + Esri ArcGIS Topo Tiles.
* **Backend y Base de Datos:** Supabase (PostgreSQL 15, RLS estricto, Triggers PL/pgSQL `SECURITY DEFINER`, RPCs analíticos y Storage S3).
* **Autenticación y RBAC:** Supabase Auth (OTP / Magic Link PKCE) con roles `super_admin` y `marketing` verificados en servidor (*fail-closed*).
* **Pagos:** Mercado Pago Checkout Pro + Webhooks firmados HMAC-SHA256.
