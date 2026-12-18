# Cuentas de Casa RV — gastos entre los dos

PWA estática (HTML + JS, sin build) para anotar los gastos de la casa entre Carlo y Ana: quién pagó, de quién era y, en todo momento, **quién le debe cuánto a quién**. Funciona en los dos celulares con los mismos datos, en tiempo real y sin señal.

Usa **el mismo proyecto de Supabase y el mismo hogar que Menú de Casa RV**: si ya están unidos ahí, aquí también (mismo código de invitación). Los gastos viven en su propia tabla `cc_docs`, así que no tocan los datos del menú.

## Cómo se usa
- **Anotar gasto**: monto (acepta sumas como `120+35.50`), qué fue, **¿quién pagó?** y **¿de quién es?**
  - *De los dos* → se divide a la mitad.
  - *Solo mío* / *Solo de Ana* → le toca completo a uno. Si lo pagó el otro, se lo debe completo; si lo pagó el mismo, queda solo como registro.
  - Abajo se ve en una frase lo que provoca: “Con esto, Ana te debe $625.25”.
- **Saldo** arriba, siempre: “Ana te debe $X”, “Le debes a Ana $X” o “Están a mano 🤝”.
- **Saldar cuentas**: registra la transferencia o el efectivo que uno le da al otro (sugiere el monto exacto para quedar a mano).
- Toca cualquier movimiento para **editarlo o borrarlo** (con “Deshacer”).
- **Ahorro** (pestaña de arriba): varios ahorros con meta opcional (vacaciones, emergencias…). Cada aportación dice quién puso el dinero y de quién es; si es “de los dos”, la mitad entra al saldo de gastos como deuda. Muestra cuánto es de cada quien y el avance a la meta.
- **Resumen del mes**: total, lo que pagó cada quien y por categoría. La categoría se adivina sola por la descripción.
- **Ajustes** (engrane): nombres, de quién es este teléfono, invitación, respaldo en CSV.

Colores azul y crema; el modo noche se activa solo cuando el celular está en modo oscuro. Todo en pesos mexicanos; los montos se guardan en centavos para que nunca se descuadren las sumas.

## Archivos
- `index.html` — interfaz y estilos
- `app.js` — lógica (saldo, movimientos, hojas de gasto/pago, ajustes, entrada)
- `sync.js` — cuentas, hogar, caché local y cola de cambios (el mismo motor de Menú de Casa RV)
- `supabase-config.js` — URL y llave pública de Supabase (ya viene con la del proyecto del menú)
- `cuentas.sql` — la tabla `cc_docs` con sus permisos (se pega una vez)
- `vendor/supabase.js` — supabase-js 2.120.0 empaquetado
- `sw.js`, `manifest.webmanifest`, `icons/` — instalación como app y modo sin conexión

## 1. Supabase (una sola vez, 1 minuto)
En el proyecto que ya usa Menú de Casa RV: **SQL Editor → New query →** pega todo `cuentas.sql` → **Run**.

Eso es todo: el login sin correo, los hogares y las invitaciones ya están configurados por el menú.
(Si algún día lo montas en otro proyecto, corre primero `supabase.sql` de Menú de Casa RV y luego `cuentas.sql`.)

Mientras no corras el SQL, la app avisa con una franja amarilla y guarda lo que anotes en el teléfono; se sube solo en cuanto exista la tabla.

## 2. GitHub Pages
1. Crea el repo **`Cuentas-de-casa-RV`** en GitHub y sube todos estos archivos a la raíz (arrastrándolos en *Add file → Upload files* funciona).
2. **Settings → Pages → Source: Deploy from a branch → `main` / `(root)` → Save.**
3. En un par de minutos queda en `https://carlo33ivan.github.io/Cuentas-de-casa-RV/`.

Como vive en el mismo dominio que el menú (`carlo33ivan.github.io`), en el navegador donde ya entraste al menú abre directo, sin pedir nada.

## 3. En los teléfonos
- **Tú**: abre el enlace, “Agregar a pantalla de inicio”. La primera vez te pide los dos nombres y listo.
- **Ana**: desde Ajustes (engrane) → *Compartir invitación*. Ella abre el enlace, escribe su nombre y entra a la misma casa. En iPhone, que lo agregue a la pantalla de inicio **desde ese enlace**.
- Si les pregunta “¿Quién eres tú en este teléfono?”, cada quien toca su nombre (se puede cambiar en Ajustes).

## Actualizar la app
Cuando cambies archivos, sube el número en `sw.js` (`cuentas-casa-v1` → `v2`) para que los teléfonos tomen la versión nueva.

**Probar en local:** `python3 -m http.server 8000` y abre http://localhost:8000.
