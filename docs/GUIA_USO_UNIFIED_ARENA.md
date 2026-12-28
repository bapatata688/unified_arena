# Manual Completo de Uso y Estudio — Unified Arena (`v2.1.3`)

**URL en vivo:** `https://frontend-seven-rouge-6z6gaosewb.vercel.app`  
**Stack `$0.00`:** Vercel (Frontend) + Render Free (Backend + GitHub Actions keep-alive `4:00 AM – 9:59 PM` SV) + Neon PostgreSQL 16 (Persistencia permanente).

---

## 1. Primer Paso Obligatorio: Desbloquear Owner Mode (Una sola vez por navegador)

Por seguridad, el sitio abre en **Visitor Mode** (solo lectura): puedes correr código y quizzes, pero nada se guarda en Neon DB hasta activar tu llave.

1. Haz clic en el botón **`···`** (arriba a la derecha, junto al contador `11/128`). Si tiene un punto **ámbar**, estás en Visitor Mode.
2. Pega tu **`ARENA_WRITE_KEY`** (está en Render → `unified-arena-api` → `Environment` → `ARENA_WRITE_KEY`) y dale **Guardar Key**.
3. El punto cambia a **verde (`Owner Mode`)** y queda guardado en `localStorage` de tu navegador. Desde ese momento todas tus soluciones, lecturas, videos vistos, mini-quizzes, milestones y sesiones diarias se guardan en Neon PG 16.
4. En ese mismo menú `···` tienes **Exportar Bitácora (`.md`)** para descargar un respaldo limpio de todo tu progreso en cualquier momento.

---

## 2. Mapa de la Plataforma (Las 2 Vistas Principales)

En la barra superior izquierda alternas entre **`Arena`** (donde estudias y programas) y **`Roadmap`** (donde controlas tu ruta, progreso visual, hitos y rutina diaria).

### A. Vista `Arena` (Espacio de Estudio y Práctica)
- **Selector Central (`SQL / 1. Bono de Empleados...`):**
  - Abre el menú unificado con las **7 arenas** (`SQL`, `DSA`, `Pandas`, `Backend`, `SysDesign`, `Data Eng`, `GCP DE`), cada una mostrando su **`%` de avance**.
  - **Filtro de Track:** filtra por certificación (`HackerRank SQL`, `Python`, `REST API`, `SWE`, `System Design`, `Data Eng`, `GCP PDE`).
  - **Selector de Módulo:** ahora muestra **`% (hechos/total)`** y `✓` en cada módulo (`01. Manejo de Nulos — 100% (3/3) ✓`), más una barra de progreso de la arena y del módulo activo.
- **Barra de Flujo en 3 Pasos (arriba del área de trabajo):**
  - `1. Premisa / Teoría` → `2. Video & Mini-Quiz` → `3. Ejercicios & Consolidación`.
- **Paneles Redimensionables (Desktop):**
  - Arrastra la **barra vertical central** para dar más ancho a la Guía o al Editor/Quiz (`25%–75%`; **doble clic** vuelve a `50/50`).
  - Arrastra la **barra horizontal** entre Editor y Consola (`25%–80%`; **doble clic** vuelve a `60/40`).
- **Pestañas del Panel Izquierdo:**
  - **`Guide` (Guía Staff de 6 secciones + Video embebido + Mini-Quiz):** lees la teoría y marcas **`Leído`**, ves el video dentro de la misma página sin salir a YouTube (`youtube-nocookie.com`) y marcas **`Visto`**, y respondes el **Mini-Quiz del video**.
  - **`Problem` (Enunciado + Notas `Patrón` / `Insight`):** incluye tus notas personales sincronizadas a Neon. **Regla recomendada:** escribe `Patrón` e `Insight` en **inglés** para cerrar tu brecha `EF SET Writing 51`.
  - **`Notebooks` (solo en DSA):** acceso directo a tus 12 notebooks de Blind 75 con botón para cargar snippets al editor.
  - **`Socratic Tutor` (cajón inferior izquierdo):** da pistas graduadas por niveles (**Tier 1 → Tier 2 → Tier 3**) sobre invariantes y complejidad sin regalarte la solución.
- **Panel Derecho:**
  - **Arenas de Código (`SQL`, `DSA`, `Pandas`, `Backend`):** Editor Monaco (`Ctrl+Enter` = **Run** casos visibles; `Ctrl+Shift+Enter` = **Submit** casos ocultos + adversariales + guarda en Neon). Al obtener **`ACCEPTED`**, se despliega el **Mini-Quiz Post-Ejercicio** en la consola para fijar el concepto.
  - **Arenas de Escenarios (`SysDesign`, `Data Eng`, `GCP DE`):** Navegador compacto `1 / 40` con popover de grilla, escenarios de producción (*single-choice* y *multi-select*) y explicación detallada de trade-offs.

### B. Vista `Roadmap` (5 Sub-pestañas en la barra secundaria)
1. **`Skill Tree` (Árbol de Habilidades + Desglose por Módulo):**
   - Grafo DAG por arena estilo NeetCode con los **Milestones intercalados** en el punto exacto donde se desbloquean (ej. `HackerRank SQL Basic @12` justo después del Módulo 5).
   - Clic en cualquier nodo del grafo baja suavemente a su tarjeta de módulo para ver el resumen de cada ejercicio y abrir directo `Teoría`, `Video` o el ejercicio puntual.
2. **`Progress` (Dashboard Visual + `matplotlib`):**
   - Muestra tus **4 pilares** (Lectura, Video, Quizzes y Ejercicios), **gauges radiales**, **pipeline de milestones**, **matriz semanal de hábitos Lun–Dom** y la **Galería `matplotlib` del servidor** (`Horas & Energía`, `7 Arenas`, `Velocidad de Hitos` en `SVG`/`PNG`, clic para abrir en **Zoom**).
3. **`Milestones`:**
   - Lista completa de certificaciones HackerRank, `q1-bairesdev-gate`, `cert-dbt-core`, `cert-gcp-pde` y Capstones. Puedes actualizar estado (`Pendiente` / `En Progreso` / `Completado`) y nota de evidencia (ID de certificado, link).
4. **`Routine` (Rutina Semanal 2027 + Daily Session Tracker):**
   - **Izquierda:** tus bloques exactos en formato **12h AM/PM** (`Lun–Dom`, Tigo + UoPeople + Arena + Gym 4×/sem + Iglesia). Marca los bloques completados del día haciendo clic sobre ellos.
   - **Derecha (`Daily Session Tracker`):**
     - Las pestañas **`Lun`–`Dom`** y el selector de **`Fecha`** están sincronizados automáticamente (si cambias a `Mar`, cambia la fecha al martes de esa semana).
     - Ingresa **Ejercicios realizados**, **Minutos de estudio**, **Energía (1–5)** y **Notas** (en inglés).
     - Presiona **`Guardar Sesión Diaria`** (o **`Actualizar Sesión`**) → revisa el cuadro resumen → pulsa **`Confirmar`**.
     - Para corregir un día anterior, haz clic en **`Editar`** en `Sesiones Recientes`, ajusta los campos y confirma.
5. **`Gaps`:** auditoría viva de tus brechas (SQL/BairesDev, `dbt/PySpark/Airflow`, `Writing 51`, UoPeople `CGPA 4.00`, FinOps, Fitness).

---

## 3. Método Óptimo de Estudio Diario (Cómo Sacar el Máximo Provecho en 4–5 Meses)

### Flujo por Módulo (Sin Saltarse Pasos)
1. **Bloque de Bus / Lectura (`15–20 min`):** Abre `Guide`, lee la premisa y las 6 secciones del módulo, marca **`Leído`**.
2. **Video + Mini-Quiz (`15–20 min`):** Reproduce el video embebido en la página, marca **`Visto`** y contesta el Mini-Quiz hasta entender cada error.
3. **Práctica Deliberada (`35 min` máx. por ejercicio):**
   - Intenta resolver **25 min solo** sin IA (`Run` con `Ctrl+Enter`).
   - Si te trabas al minuto 25, usa el **Tutor Socrático** (`Tier 1`, luego `Tier 2`) durante 10 min.
   - **Regla anti-estancamiento (`35 min`):** si tras 35 min no sale, anota en inglés cuál fue tu hipótesis y el invariante que falló, y cambia al track paralelo o a lectura/video para no quemarte; retomas al día siguiente fresco.
4. **Consolidación (`3 min` tras cada `ACCEPTED`):** Responde el **Mini-Quiz Post-Ejercicio** y escribe **2–3 líneas en inglés** en `Patrón` e `Insight` antes de pasar al siguiente.
5. **Cierre del Día (`2 min` antes de las `8:45 PM`):** Entra a `Roadmap → Routine`, marca los bloques completados, registra `Ejercicios realizados`, `Minutos` y `Energía`, y presiona `Guardar → Confirmar`.

### Orden Recomendado de Arenas (Paralelismo Acotado — Máx. 2 Arenas a la Vez)
1. **Etapa 1 (Arranque martes 29 dic):** Cierra `SQL` (`11/36 → 24/36`; estás a **1 ejercicio** de `HackerRank SQL Basic @12` con `strings-1`).
2. **Etapa 2 (Emparejamiento):** `SQL (Módulos 6–12)` + `Pandas (Módulos 1–5)` en paralelo (álgebra relacional SQL ↔ operaciones vectorizadas Pandas).
3. **Etapa 3 (Gate BairesDev Q1):** `Pandas (Módulos 6–8)` + `DSA Golden 4` (`Arrays`, `Two Pointers`, `Stack`, `Sliding Window`) → desbloqueas **`q1-bairesdev-gate`** (`SQL>=24`, `Pandas>=12`, `DSA>=8`).
4. **Etapa 4:** `Backend (REST + FastAPI)` + `System Design` en paralelo (código en almuerzo/mañana, escenarios de arquitectura en bus/fin de semana).
5. **Etapa 5:** `DSA (Tier 2–6)` + `Data Eng (dbt/PySpark/Airflow)` + `GCP DE` → al terminar todo (~4–5 meses), arrancas tu **3er proyecto de CV con `dbt`**.
