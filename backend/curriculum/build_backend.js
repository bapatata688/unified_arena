import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const topics = [
  {
    id: 'rest-http-query-params',
    slug: 'rest-http-query-params',
    arena: 'backend',
    order: 1,
    title: 'HTTP Requests, Query Params & Status Handling',
    subtitle: 'Anatomía HTTP/1.1, pooling TCP con Session/Client, query encoding RFC 3986 y contratos 2xx/4xx/5xx.',
    certTracks: ['rest-api-intermediate', 'python-basic', 'swe'],
    guideMarkdown: `# Módulo 01: HTTP Requests, Query Params & Status Handling

Consumir una API REST en producción no consiste en lanzar llamadas sueltas con \`requests.get(url)\`. Un **Staff Data / Backend Engineer** diseña clientes HTTP conscientes del ciclo de vida TCP/TLS, de la semántica formal de idempotencia en HTTP (RFC 9110), de la codificación segura de parámetros (RFC 3986) y de la validación estricta de contratos de estado y cuerpo JSON.

---

## 1. Fundamentos Teóricos de HTTP, REST y ASGI

### Semántica Formal de Métodos HTTP (Seguridad e Idempotencia)
Según el estándar **RFC 9110**, cada método HTTP define dos invariantes algebraicos críticos para clientes y gateways:
- **Seguro (*Safe*):** No altera el estado observable del recurso en el servidor (\`GET\`, \`HEAD\`, \`OPTIONS\`).
- **Idempotente (*Idempotent*):** Ejecutar la petición $1$ o $N$ veces produce exactamente el mismo estado en el servidor (\`GET\`, \`HEAD\`, \`PUT\`, \`DELETE\`). Por el contrario, \`POST\` **no es seguro ni idempotente** salvo que exista una cabecera \`Idempotency-Key\`.

### Modelo de Madurez de Richardson y Contrato Query vs Path
- **Path Parameters (\`/users/{id}\`):** Identifican un recurso único dentro de la jerarquía del dominio.
- **Query Parameters (\`/users?role=engineer&active=true\`):** Proyectan, filtran, ordenan o paginan una colección sin cambiar la identidad del recurso.
- **Codificación RFC 3986:** Caracteres reservados (\`&\`, \`=\`, \`?\`, espacio, \`+\`) deben percent-codificarse (\`%20\`, \`%26\`). Jamás se interpolan manualmente con f-strings.

### La Interfaz ASGI en el Ecosistema Python
Aunque el cliente habla HTTP sobre bytes TCP, los servidores Python modernos (FastAPI/Starlette) traducen esos bytes al contrato **ASGI** (*Asynchronous Server Gateway Interface*):
\`\`\`python
# Firma conceptual ASGI 3.0
async def app(scope: dict, receive: Callable, send: Callable) -> None: ...
\`\`\`
- \`scope["query_string"]\` llega como \`bytes\` crudos sin decodificar (\`b"role=engineer&active=true"\`).
- \`scope["headers"]\` es una lista de tuplas \`(bytes, bytes)\` en minúsculas.

---

## 2. Modelos Mentales Visuales en Diagramas ASCII / Unicode

\`\`\`text
┌──────────────────────────────────────────────────────────────────────────────┐
│  CICLO DE VIDA HTTP/1.1 CON CONNECTION POOLING (requests.Session / httpx)    │
├──────────────────────────────────────────────────────────────────────────────┤
│  Cliente Python (Session / httpx.Client)                                     │
│    │                                                                         │
│    ├──[1] Reutiliza socket TCP del Pool (Keep-Alive, evita 3-way handshake) │
│    ├──[2] Serializa URI + params RFC 3986: GET /orders?status=paid HTTP/1.1  │
│    ├──[3] Envía Headers: Host, Accept: application/json, X-API-Key: ***      │
│    │                                                                         │
│    ▼                                                                         │
│  Servidor ASGI (Starlette / FastAPI)                                         │
│    ├──[2xx] 200 OK / 204 No Content ──► Parseo JSON seguro + tipado          │
│    ├──[404] Not Found               ──► Decisión de negocio (ej. return None)│
│    ├──[401/403/422]                 ──► Error de cliente (NO reintentar)     │
│    └──[429/500/503]                 ──► Falla transitoria / Rate Limit       │
└──────────────────────────────────────────────────────────────────────────────┘
\`\`\`

---

## 3. Comportamiento Interno de FastAPI, Starlette y Pydantic v2

- **Pooling interno en \`requests\` vs \`httpx\`:** Llamar \`requests.get()\` directamente crea una \`Session\` efímera, abre un socket TCP nuevo, realiza el handshake TLS (1–2 RTT extra) y lo cierra al terminar. Bajo alta concurrencia esto agota los puertos efímeros del sistema operativo dejándolos en estado \`TIME_WAIT\` (60–120s de retención en el kernel). Usar \`with requests.Session() as session:\` o \`with httpx.Client() as client:\` reutiliza descriptores mediante \`urllib3.PoolManager\` (\`pool_connections\`, \`pool_maxsize\`) o \`httpcore.ConnectionPool\` con HTTP Keep-Alive.
- **Ciclo de Vida ASGI 3.0 (\`lifespan\`) en FastAPI:** Al arrancar Uvicorn, envía eventos \`lifespan.startup\` y al apagar \`lifespan.shutdown\` antes de aceptar/cerrar sockets HTTP—lugar canónico para inicializar y drenar un \`httpx.AsyncClient\` o pool \`asyncpg\` compartido entre requests.
- **Parseo de Query en Starlette:** Starlette decodifica \`scope["query_string"]\` usando \`urllib.parse.parse_qsl\`, manteniendo el orden y permitiendo claves repetidas (\`?tag=a&tag=b\`).
- **Validación en FastAPI + Pydantic v2:** Si un endpoint espera \`active: bool\`, Pydantic v2 (\`pydantic-core\` compilado en Rust) coacciona strings HTTP (\`"true"\`, \`"1"\`, \`"yes"\` -> \`True\`; \`"false"\`, \`"0"\` -> \`False\`) o responde \`422 Unprocessable Content\` antes de invocar tu función.

---

## 4. Patrones de Producción y Modismos Canónicos

\`\`\`python
from typing import Any
import requests

def fetch_active_orders(
    base_url: str,
    api_key: str,
    status: str = "paid",
    timeout: tuple[float, float] = (3.05, 10.0),
) -> list[dict[str, Any]]:
    url = f"{base_url.rstrip('/')}/orders"
    headers = {
        "Accept": "application/json",
        "X-API-Key": api_key,
    }
    with requests.Session() as session:
        resp = session.get(
            url,
            params={"status": status, "active": "true"},
            headers=headers,
            timeout=timeout,
        )
        if resp.status_code == 404:
            return []
        resp.raise_for_status()
        payload = resp.json()
        if not isinstance(payload, dict):
            raise ValueError("Expected JSON object envelope")
        return list(payload.get("orders", []))
\`\`\`

---

## 5. Antipatrones Reales de Producción y Escenarios de Falla

- **Antipatrón 1 — Llamadas sin \`timeout\`:** En \`requests\`, el timeout por defecto es \`None\` (infinito). Si un balanceador remoto cae silenciosamente (*half-open TCP socket*), el worker queda bloqueado para siempre agotando el pool de hilos. **Fix:** Pasa siempre \`timeout=(connect_s, read_s)\`.
- **Antipatrón 2 — Interpolación manual de Query Strings:** Escribir \`f"{base}/users?name={q}"\` rompe la URL cuando \`q\` contiene \`&\`, \`#\` o espacios. **Fix:** Usa siempre \`params={...}\`.
- **Antipatrón 3 — Asumir JSON válido en respuestas de error:** Un proxy inverso (Nginx/Cloudflare) en \`502\` o \`504\` devuelve HTML. Llamar \`resp.json()\` antes de \`resp.raise_for_status()\` oculta el código HTTP real detrás de un \`JSONDecodeError\`.

---

## 6. Heurísticas Avanzadas para Entrevistas FAANG / HackerRank

1. **Orden estricto al consumir HTTP:** Verifica primero el código de estado (\`404\` esperado vs \`raise_for_status()\`), y recién después invoca \`resp.json()\`.
2. **Normalización de \`base_url\`:** Aplica siempre \`base_url.rstrip("/")\` antes de concatenar rutas para ser inmune a barras finales inesperadas.
3. **Defensa contra nulos y tipos:** En APIs estilo HackerRank, campos como \`total\`, \`tags\` o \`num_comments\` pueden venir como \`None\` o como \`str\`; usa \`.get(key, default)\` y cast explícito.`,
  },
  {
    id: 'rest-page-pagination',
    slug: 'rest-page-pagination',
    arena: 'backend',
    order: 2,
    title: 'Offset & Page-Based Pagination Loops',
    subtitle: 'Paginación por página/offset, invariantes de parada con total_pages, anomalías de drift y patrones HackerRank REST API.',
    certTracks: ['rest-api-intermediate', 'swe'],
    guideMarkdown: `# Módulo 02: Offset & Page-Based Pagination Loops

La mayoría de APIs REST heredadas y casi todos los retos de la certificación **HackerRank REST API (Intermediate)** exponen colecciones mediante **paginación por página u offset** (\`?page=1&per_page=10\`). Dominar su contrato evita bucles infinitos, registros duplicados, páginas faltantes y errores fuera-por-uno (*off-by-one*).

---

## 1. Fundamentos Teóricos de HTTP, REST y ASGI

### Álgebra del Desplazamiento (Offset Pagination)
Dada una colección ordenada de $N$ elementos y un tamaño de página $P$ (\`per_page\`):
$$\\text{offset}(p) = (p - 1) \\times P, \\qquad \\text{total\\_pages} = \\left\\lceil \\frac{N}{P} \\right\\rceil$$

El sobre (*envelope*) estándar devuelto por el servidor contiene cinco campos canónicos:
- \`page\`: índice 1-based de la página actual.
- \`per_page\`: capacidad máxima de elementos por página.
- \`total\`: cardinalidad total estimada o exacta de la colección.
- \`total_pages\`: cota superior inclusiva de páginas válidas ($0$ cuando \`total == 0\`).
- \`data\`: arreglo de registros de la página actual.

### Anomalía de Page Drift (Lectura No Repetible)
Bajo aislamiento \`READ COMMITTED\`, si se inserta o elimina una tupla en la página $1$ mientras el cliente avanza hacia la página $2$, la ventana de desplazamiento se corre $1$ posición: una fila puede **aparecer duplicada** en dos páginas o **perderse silenciosamente**.

---

## 2. Modelos Mentales Visuales en Diagramas ASCII / Unicode

\`\`\`text
┌──────────────────────────────────────────────────────────────────────────────┐
│  RECORRIDO DETERMINISTA DE PÁGINAS (1-INDEXED) + DETECCIÓN DE DRIFT          │
├──────────────────────────────────────────────────────────────────────────────┤
│  GET /matches?year=2025&page=1                                               │
│     └──► { "page": 1, "total_pages": 3, "data": [m1, m2] }                   │
│             │                                                                │
│             ├── ¿total_pages == 0? ──► Retornar agregado vacío (0 / [])      │
│             └── Procesar página 1; luego iterar p = 2 .. total_pages         │
│                                                                              │
│  ANOMALÍA DE DRIFT (Inserción en p=1 antes de leer p=2):                     │
│  Snapshot t0: [A, B] | [C, D] | [E]                                          │
│  Insert X@0 : [X, A] | [B, C] | [D, E]  ──► ¡B se lee dos veces!             │
└──────────────────────────────────────────────────────────────────────────────┘
\`\`\`

---

## 3. Comportamiento Interno de FastAPI, Starlette y Pydantic v2

- **Costo en el Motor SQL Subyacente:** Cuando un endpoint FastAPI traduce \`?page=5000&per_page=20\` a \`LIMIT 20 OFFSET 99980\`, el motor relacional (PostgreSQL/MySQL) debe escanear y descartar las primeras $99,980$ filas en el heap o índice B+ Tree antes de materializar las $20$ requeridas ($O(\\text{offset} + P)$).
- **Serialización en FastAPI:** Construir un modelo genérico \`PageEnvelope[T]\` con \`pydantic.BaseModel\` permite a \`pydantic-core\` validar en Rust el arreglo \`data: list[T]\` de forma contigua, evitando crear diccionarios intermedios redundantes con \`model_dump()\`.
- **Reutilización de Conexión TCP (Keep-Alive):** Al iterar $K$ páginas contra el mismo host, reutilizar una única instancia \`requests.Session\` o \`httpx.Client\` mantiene abierto el socket TCP Keep-Alive del pool, reduciendo la latencia total en un factor de $3\\times$ a $10\\times$ frente a abrir conexiones TCP+TLS nuevas por cada página y evitando agotar descriptores de archivo (\`ulimit -n\`).

---

## 4. Patrones de Producción y Modismos Canónicos

\`\`\`python
from typing import Any, Iterator
import requests

def iter_paginated(
    session: requests.Session,
    url: str,
    params: dict[str, Any] | None = None,
    timeout: float = 10.0,
) -> Iterator[dict[str, Any]]:
    base_params = dict(params or {})
    first_resp = session.get(url, params={**base_params, "page": 1}, timeout=timeout)
    first_resp.raise_for_status()
    first_payload = first_resp.json()

    total_pages = int(first_payload.get("total_pages", 0) or 0)
    if total_pages <= 0:
        return

    for item in first_payload.get("data", []):
        yield item

    for page in range(2, total_pages + 1):
        resp = session.get(url, params={**base_params, "page": page}, timeout=timeout)
        resp.raise_for_status()
        payload = resp.json()
        rows = payload.get("data", [])
        if not rows:
            break
        for item in rows:
            yield item
\`\`\`

---

## 5. Antipatrones Reales de Producción y Escenarios de Falla

- **Antipatrón 1 — \`while True\` sin límite de \`total_pages\`:** Si una API defectuosa devuelve la última página indefinidamente cuando \`page > total_pages\`, el cliente entra en un bucle infinito consumiendo cuota y memoria. **Fix:** Lee \`total_pages\` en la página 1 y usa \`range(2, total_pages + 1)\`.
- **Antipatrón 2 — Empezar en \`page=0\` sobre APIs 1-indexed:** Muchas APIs tratan \`page=0\` como sinónimo de \`page=1\`. Si el loop incrementa \`page += 1\`, leerás la página 1 **dos veces** duplicando métricas financieras.
- **Antipatrón 3 — Materializar todo en RAM antes de filtrar:** Guardar \`all_items.extend(data)\` de 500 páginas cuando solo necesitas una suma escalar multiplica el uso de memoria innecesariamente. **Fix:** Usa generadores (\`yield\`) o reduce al vuelo.

---

## 6. Heurísticas Avanzadas para Entrevistas FAANG / HackerRank

1. **Lectura previa de página 1:** En los problemas clásicos de HackerRank (*Total Goals*, *Winner's Goals*, *Draws*), consulta siempre \`page=1\` primero: obtienes \`total_pages\` y ya procesas la primera página sin hacer un request extra.
2. **Tipos numéricos codificados como string:** En varias APIs REST de entrevistas, campos numéricos como \`"team1goals": "2"\` llegan como \`str\`; convierte explícitamente con \`int()\` o \`float()\`.
3. **Caso borde de \`total_pages == 0\`:** Verifica siempre qué ocurre cuando el filtro no coincide con ningún registro y \`data\` llega vacío.`,
  },
  {
    id: 'rest-cursor-filtering',
    slug: 'rest-cursor-filtering',
    arena: 'backend',
    order: 3,
    title: 'Cursor Pagination, Filtering & Aggregation',
    subtitle: 'Keyset/cursor pagination O(1), tokens opacos Base64, filtrado en cliente y desempate determinista Top-N.',
    certTracks: ['rest-api-intermediate', 'problem-solving', 'swe'],
    guideMarkdown: `# Módulo 03: Cursor Pagination, Filtering & Aggregation

Cuando los conjuntos de datos crecen a millones de filas o reciben escrituras concurrentes constantes (feeds, logs de auditoría, transacciones), la paginación por \`OFFSET\` colapsa tanto en latencia como en consistencia. La solución estándar de arquitectura es **Cursor / Keyset Pagination** combinada con agregación determinista y desempate lexicográfico estricto.

---

## 1. Fundamentos Teóricos de HTTP, REST y ASGI

### Paginación por Keyset vs Offset
En lugar de contar filas descartadas (\`OFFSET K\`), el servidor entrega un puntero opaco (\`next_cursor\`) que codifica la última tupla vista $(k_{last}, id_{last})$:
$$\\text{WHERE } (k, id) > (k_{last}, id_{last}) \\text{ ORDER BY } k \\text{ ASC}, id \\text{ ASC LIMIT } P$$
Con un índice compuesto B+ Tree en $(k, id)$, cada página se resuelve en **$O(\\log N + P)$** independiente de cuán profundo esté el cursor en la colección.

### Invariantes de Terminación y Desempate (Tie-Breaking)
- **Terminación:** El recorrido finaliza cuando \`next_cursor\` es \`None\` o cadena vacía \`""\`. Un cliente defensivo además mantiene un conjunto \`seen_cursors\` para abortar ciclos si el servidor falla.
- **Orden Total Estricto:** Para ordenar métricas Top-N de manera determinista ante empates (ej. mayor cantidad de comentarios, desempate alfabético ascendente), toda clave de comparación debe formar una relación de orden total mediante tuplas compuestas: \`(-metric, name)\`.

---

## 2. Modelos Mentales Visuales en Diagramas ASCII / Unicode

\`\`\`text
┌──────────────────────────────────────────────────────────────────────────────┐
│  OFFSET SCAN O(N) vs KEYSET CURSOR SEEK O(log N)                             │
├──────────────────────────────────────────────────────────────────────────────┤
│  OFFSET 100000: [x][x][x]...(descarta 100k filas)...[x] ──► [page_items]     │
│                                                                              │
│  CURSOR SEEK  : B+ Tree Seek(last_key, last_id) ──────────► [page_items]     │
│                                                                              │
│  BUCLE CLIENTE CON DETECCIÓN DE CICLOS:                                      │
│  cursor = None; seen = set()                                                 │
│     ├──► GET /events?cursor=cursor                                           │
│     ├──► Procesar payload["items"]                                           │
│     ├──► nxt = payload.get("next_cursor")                                    │
│     └──► Si not nxt or nxt in seen: BREAK  (else seen.add(nxt); cursor=nxt)  │
└──────────────────────────────────────────────────────────────────────────────┘
\`\`\`

---

## 3. Comportamiento Interno de FastAPI, Starlette y Pydantic v2

- **Cursores Opacos en FastAPI:** En producción, el servidor codifica el estado del cursor en JSON + \`base64.urlsafe_b64encode\` firmado con HMAC-SHA256 para impedir que el cliente manipule valores internos, inyecte columnas arbitrarias o infiera el tamaño del catálogo.
- **Consistencia de Orden Total (Keyset Tie-Breaker):** Toda paginación keyset exige un índice compuesto terminado en clave única \`(sort_col, id)\` con comparación de tupla SQL \`(sort_col, id) > (:c_val, :c_id)\` para nunca omitir filas que empatan en \`sort_col\`.
- **Estabilidad de Timsort en Python:** \`sorted()\` y \`list.sort()\` en CPython utilizan **Timsort** ($O(N \\log N)$ estable en C). Sin embargo, mezclar números y strings con \`reverse=True\` invierte también la dirección del desempate alfabético. Negar la componente numérica \`(-score, name)\` permite ordenar descendente por métrica y ascendente por nombre en una única pasada determinista.

---

## 4. Patrones de Producción y Modismos Canónicos

\`\`\`python
from collections import defaultdict
from typing import Any
import requests

def top_n_by_cursor(
    session: requests.Session,
    url: str,
    limit: int,
) -> list[str]:
    if limit <= 0:
        return []

    totals: defaultdict[str, int] = defaultdict(int)
    cursor: str | None = None
    seen_cursors: set[str] = set()

    while True:
        params = {"cursor": cursor} if cursor else {}
        resp = session.get(url, params=params, timeout=10.0)
        resp.raise_for_status()
        payload = resp.json()

        for item in payload.get("items", []):
            title = item.get("title") or item.get("story_title")
            if not title:
                continue
            comments = int(item.get("num_comments") or 0)
            totals[title] += comments

        nxt = payload.get("next_cursor")
        if not nxt or nxt in seen_cursors:
            break
        seen_cursors.add(nxt)
        cursor = nxt

    ranked = sorted(totals.items(), key=lambda kv: (-kv[1], kv[0]))
    return [name for name, _ in ranked[:limit]]
\`\`\`

---

## 5. Antipatrones Reales de Producción y Escenarios de Falla

- **Antipatrón 1 — Cursor basado en columna no única (ej. \`created_at\`):** Si 50 eventos comparten exactamente el mismo timestamp y la página corta en el evento 20, usar \`created_at > last_ts\` **descarta silenciosamente** los otros 30 eventos. **Fix:** Usar clave compuesta \`(created_at, id)\`.
- **Antipatrón 2 — \`sorted(..., reverse=True)\` sobre tuplas \`(score, title)\`:** Si dos artículos empatan en \`score=10\`, \`reverse=True\` coloca \`"Zeta"\` antes que \`"Alpha"\`, violando el desempate alfabético ascendente esperado. **Fix:** Usa \`key=lambda x: (-x[0], x[1])\` sin \`reverse=True\`.
- **Antipatrón 3 — Olvidar validar \`next_cursor == ""\`:** Algunas APIs devuelven cadena vacía \`""\` en lugar de \`null\` en la última página; comprobar \`if nxt is None:\` genera una llamada redundante a \`?cursor=\` o un ciclo infinito.

---

## 6. Heurísticas Avanzadas para Entrevistas FAANG / HackerRank

1. **Truco universal de ordenamiento multi-criterio:** Para *"mayor métrica, empate alfabético ascendente"*, usa siempre \`key=lambda x: (-x["score"], x["name"])\`.
2. **Guarda de ciclo \`seen_cursors\`:** Añadir \`seen_cursors\` cuesta 3 líneas y evita timeouts catastróficos frente a servidores con paginadores defectuosos.
3. **Campos alternativos (*fallback keys*):** En problemas como *Top Articles*, \`title\` puede ser \`None\` o \`""\` mientras \`story_title\` contiene el nombre real; si ambos son nulos o vacíos, el registro se descarta.`,
  },
  {
    id: 'rest-resilient-etl',
    slug: 'rest-resilient-etl',
    arena: 'backend',
    order: 4,
    title: 'Multi-Endpoint Joins, `429` Retries & Normalization',
    subtitle: 'Joins distribuidos /users + /orders sin N+1, backoff exponencial con Retry-After, circuit breaking y flattening JSON.',
    certTracks: ['rest-api-intermediate', 'swe'],
    guideMarkdown: `# Módulo 04: Multi-Endpoint Joins, \`429\` Retries & Normalization

En pipelines de ingestión y microservicios reales, los datos raramente residen en un solo endpoint limpio. Un Staff Engineer debe cruzar múltiples recursos REST (\`/users\` + \`/orders\`) sin caer en el antipatrón $N+1$, absorber fallos transitorios (\`429 Too Many Requests\`, \`503 Service Unavailable\`) respetando \`Retry-After\` y normalizar JSON anidados con garantías estructurales.

---

## 1. Fundamentos Teóricos de HTTP, REST y ASGI

### Joins Distribuidos: Nested Loop \`N+1\` vs Bulk Hash Join
Supongamos $U$ usuarios y $O$ órdenes:
- **Nested Loop Remoto (\`N+1\`):** Por cada orden, consultar \`GET /users/{user_id}\`. Costo de red: $1 + O$ viajes RTT completos; con $O = 10,000$, saturas el rate-limiter del proveedor en segundos.
- **Bulk Hash Join en Cliente:** Descargar \`/users\` paginado ($\\lceil U/P \\rceil$ llamadas), construir una tabla hash \`users_by_id: dict[int, dict]\` en $O(U)$, y luego cruzar \`/orders\` paginado en $O(1)$ por registro. Costo total: $O(U + O)$ en RAM y un número mínimo acotado de llamadas HTTP.

### Teoría de Reintentos, Backoff y \`Retry-After\` (RFC 9110)
- **Códigos Reintentables (Transitorios):** \`429\` (Rate Limit), \`502\`, \`503\`, \`504\`, y errores de timeout/conexión en métodos idempotentes.
- **Códigos NO Reintentables (Deterministas):** \`400\`, \`401\`, \`403\`, \`404\`, \`422\`. Reintentarlos agrava la carga sin posibilidad de éxito.
- **Cabecera \`Retry-After\`:** Indica cuántos segundos debe esperar el cliente antes de reintentar tras un \`429\` o \`503\`. Sin jitter en sistemas concurrentes, múltiples workers reintentan simultáneamente provocando un *thundering herd*.

---

## 2. Modelos Mentales Visuales en Diagramas ASCII / Unicode

\`\`\`text
┌──────────────────────────────────────────────────────────────────────────────┐
│  MÁQUINA DE ESTADOS DE REINTENTO RESILIENTE + HASH JOIN EN MEMORIA           │
├──────────────────────────────────────────────────────────────────────────────┤
│  GET /metrics?page=1                                                         │
│     ├──► 200 OK           ──► Retornar JSON                                  │
│     ├──► 429 Too Many Req ──► Leer header Retry-After (s); sleep(s); retry++ │
│     ├──► 502 / 503 / 504  ──► Backoff exponencial acotado; retry++           │
│     └──► 400 / 401 / 404  ──► Fail-Fast inmediato (NO reintentar)            │
│                                                                              │
│  HASH JOIN SIN N+1:                                                          │
│  GET /users  ──► users_by_id = { u["id"]: u for u in users }   [Build O(U)]  │
│  GET /orders ──► for o in orders: u = users_by_id.get(o["user_id"]) [Probe]  │
└──────────────────────────────────────────────────────────────────────────────┘
\`\`\`

---

## 3. Comportamiento Interno de FastAPI, Starlette y Pydantic v2

- **Pooling y \`urllib3.Retry\` vs Loop Explícito:** \`requests\` permite configurar \`HTTPAdapter(max_retries=Retry(...))\` sobre \`urllib3.PoolManager\`, pero un loop explícito con \`time.sleep\` da control granular sobre \`Retry-After\` (segundos o fecha RFC 9110), *Full Jitter* contra tormentas de reintentos, telemetría de intentos y preservación exacta del error HTTP final.
- **Presupuesto de Reintentos y Circuit Breaking:** Reintentar ciegamente bajo una caída prolongada multiplica la carga sobre el upstream degradado (amplificación $3\\times$–$5\\times$). En producción se acota tanto \`max_retries\` por petición como un *retry budget* global (ej. $\\le 10\\%$ del tráfico activo) o un Circuit Breaker que abre ante errores \`5xx\` sostenidos.
- **Event Loop Blocking en FastAPI:** Si un servicio FastAPI actúa como BFF (*Backend for Frontend*) llamando a APIs externas dentro de un handler \`async def\`, usar \`requests\` (síncrono/bloqueante) congela todo el event loop de \`asyncio\`; en rutas \`async def\` se debe usar \`httpx.AsyncClient\`, o declarar el handler como \`def\` síncrono para que Starlette lo despache al threadpool de \`anyio\`.
- **Normalización de Esquemas (1NF):** Desempaquetar objetos anidados (\`payload.location.city\`) con acceso seguro encadenado (\`(obj.get("location") or {}).get("city", "")\`) evita \`AttributeError\` cuando un campo intermedio viene explícitamente como \`null\` en JSON.

---

## 4. Patrones de Producción y Modismos Canónicos

\`\`\`python
import time
from typing import Any
import requests

RETRYABLE_STATUSES = {429, 500, 502, 503, 504}

def get_json_resilient(
    session: requests.Session,
    url: str,
    params: dict[str, Any] | None = None,
    max_retries: int = 3,
    base_delay: float = 0.01,
) -> dict[str, Any]:
    for attempt in range(max_retries + 1):
        resp = session.get(url, params=params, timeout=10.0)
        if resp.status_code == 200:
            return resp.json()
        if resp.status_code not in RETRYABLE_STATUSES:
            resp.raise_for_status()
        if attempt == max_retries:
            raise RuntimeError(f"Max retries exceeded ({resp.status_code})")

        retry_after = resp.headers.get("Retry-After")
        if retry_after is not None:
            delay = max(0.0, float(retry_after))
        else:
            delay = base_delay * (2 ** attempt)
        if delay > 0:
            time.sleep(delay)
    raise RuntimeError("Unreachable")
\`\`\`

---

## 5. Antipatrones Reales de Producción y Escenarios de Falla

- **Antipatrón 1 — El \`N+1\` sobre HTTP:** Iterar 5,000 órdenes y disparar 5,000 peticiones a \`/users/{id}\`. Destruye la latencia $p_{99}$ y provoca cascadas de \`429\`. **Fix:** Pre-cargar el catálogo o usar un endpoint batch \`/users?ids=...\`.
- **Antipatrón 2 — \`(obj.get("address") or {}).get("city")\` olvidando el \`or {}\`:** En JSON, si la clave existe con valor \`null\`, \`obj.get("address", {})\` devuelve \`None\` (¡no \`{}\`!), lanzando \`AttributeError: 'NoneType' object has no attribute 'get'\`.
- **Antipatrón 3 — Reintentar \`POST\` no idempotentes sin \`Idempotency-Key\`:** Si un \`POST /payments\` hizo timeout tras procesarse en el servidor y el cliente reintenta, generas doble cobro al usuario.

---

## 6. Heurísticas Avanzadas para Entrevistas FAANG / HackerRank

1. **Regla de Oro de Joins:** Detecta relaciones \`1:N\` entre endpoints; siempre materializa primero el lado \`1\` (\`users\`) en un \`dict\` indexado por PK antes de recorrer el lado \`N\` (\`orders\`).
2. **Claves foráneas huérfanas (\`NULL\` o inexistentes):** Pregunta o verifica si el contrato exige \`LEFT JOIN\` (incluir usuarios con 0 órdenes) o \`INNER JOIN\` (descartar órdenes sin usuario válido).
3. **Semántica exacta de \`max_retries\`:** $1$ intento inicial + \`max_retries\` reintentos = hasta \`max_retries + 1\` peticiones totales.`,
  },
  {
    id: 'fastapi-routing-params',
    slug: 'fastapi-routing-params',
    arena: 'backend',
    order: 5,
    title: 'FastAPI Routing, Path/Query Params & Type Coercion',
    subtitle: 'Árbol de rutas Starlette, precedencia estática vs dinámica, coerción Pydantic y restricciones Path/Query.',
    certTracks: ['rest-api-intermediate', 'swe'],
    guideMarkdown: `# Módulo 05: FastAPI Routing, Path/Query Params & Type Coercion

FastAPI combina el enrutamiento ligero de **Starlette** con la coerción y validación declarativa de **Pydantic v2**. Entender cómo Starlette compila las rutas en orden secuencial y cómo FastAPI analiza las firmas de tus funciones en tiempo de arranque evita errores sutiles de precedencia, colisiones \`422\` vs \`404\` y bloqueos del event loop.

---

## 1. Fundamentos Teóricos de HTTP, REST y ASGI

### De Bytes HTTP a Parámetros Tipados
Cuando un servidor ASGI (Uvicorn/Hypercorn) recibe \`GET /items/42?min_price=10.5\`, construye el diccionario \`scope\` con:
- \`scope["method"] = "GET"\`
- \`scope["path"] = "/items/42"\`
- \`scope["query_string"] = b"min_price=10.5"\`

El enrutador debe resolver **dos problemas ortogonales**:
1. **Despacho de Ruta (*Routing*):** Emparejar \`scope["path"]\` y \`scope["method"]\` contra la tabla de rutas registradas.
2. **Coerción y Restricción (*Binding & Validation*):** Todo en una URL HTTP viaja como **texto**. Convertir \`"42"\` en \`int(42)\` y verificar \`42 >= 1\` ocurre antes de que la primera línea de tu controlador se ejecute.

---

## 2. Modelos Mentales Visuales en Diagramas ASCII / Unicode

\`\`\`text
┌──────────────────────────────────────────────────────────────────────────────┐
│  PIPELINE DE ENRUTAMIENTO STARLETTE + COERCIÓN FASTAPI                       │
├──────────────────────────────────────────────────────────────────────────────┤
│  GET /users/me                                                               │
│    │                                                                         │
│    ▼  Evaluación lineal de app.router.routes (FIRST-MATCH WINS!)             │
│  ┌────────────────────────────────────────────────────────────────────────┐  │
│  │ Caso CORRECTO:                                                         │  │
│  │   1. @app.get("/users/me")        ──► MATCH! Ejecuta handler estático  │  │
│  │   2. @app.get("/users/{user_id}")                                      │  │
│  ├────────────────────────────────────────────────────────────────────────┤  │
│  │ Caso ROTO (Orden invertido):                                           │  │
│  │   1. @app.get("/users/{user_id}") ──► MATCH! user_id="me"              │  │
│  │                                       Pydantic intenta int("me")       │  │
│  │                                       ──► 422 Unprocessable Content!   │  │
│  │   2. @app.get("/users/me")        ──► CÓDIGO MUERTO (inalcanzable)     │  │
│  └────────────────────────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────────────────┘
\`\`\`

---

## 3. Comportamiento Interno de FastAPI, Starlette y Pydantic v2

- **Compilación de Rutas en Starlette:** \`starlette.routing.compile_path\` transforma \`/users/{user_id}\` en una expresión regular (\`^/users/(?P<user_id>[^/]+)$\`) y un diccionario de convertidores (\`:int\`, \`:str\`, \`:path\`, \`:uuid\`). El \`Router\` itera \`self.routes\` **de arriba hacia abajo** en el orden exacto de registro; la primera ruta cuyo patrón coincida gana (si el método HTTP difiere, retorna \`405 Method Not Allowed\` con cabecera \`Allow\`).
- **Inspección Estática al Arrancar (\`Dependant\`):** Al evaluar el decorador \`@app.get(...)\`, FastAPI inspecciona la firma de la función mediante \`inspect.signature\` y \`get_typed_signature\`, clasificando cada parámetro en Path, Query, Header, Cookie, Body o \`Depends\` y compilando un único \`SchemaValidator\` de \`pydantic-core\` por ruta.
- **Threadpool vs Event Loop ASGI:** En FastAPI, las rutas \`def\` síncronas se ejecutan automáticamente en el pool de hilos de \`anyio\` (por defecto 40 tokens) para no bloquear el event loop, mientras que las rutas \`async def\` corren directamente en el hilo principal del event loop sin costo de cambio de contexto.

---

## 4. Patrones de Producción y Modismos Canónicos

\`\`\`python
from enum import Enum
from typing import Annotated
from fastapi import FastAPI, Path, Query

app = FastAPI()

class Environment(str, Enum):
    DEV = "dev"
    STAGING = "staging"
    PROD = "prod"

@app.get("/users/me")
def get_current_user() -> dict[str, str]:
    return {"user_id": "me", "role": "current"}

@app.get("/users/{user_id}")
def get_user(
    user_id: Annotated[int, Path(ge=1, description="Positive user ID")],
) -> dict[str, int | str]:
    return {"user_id": user_id, "role": "member"}

@app.get("/deployments/{env}/services")
def list_services(
    env: Environment,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    active: bool | None = Query(default=None),
) -> dict[str, object]:
    return {"env": env.value, "limit": limit, "active": active}
\`\`\`

---

## 5. Antipatrones Reales de Producción y Escenarios de Falla

- **Antipatrón 1 — Registrar \`/resource/{id}\` antes de \`/resource/summary\`:** La ruta dinámica captura \`"summary"\` y devuelve \`422\` (si \`id: int\`) o ejecuta la lógica equivocada (si \`id: str\`). **Fix:** Declara siempre rutas estáticas antes que parametrizadas.
- **Antipatrón 2 — Usar \`requests.get()\` dentro de \`async def\`:** Bloquea el event loop entero de Uvicorn durante cada espera de red, colapsando el throughput a 1 request concurrente. **Fix:** Usa \`def\` síncrono con \`requests\` o \`async def\` con \`httpx.AsyncClient\`.
- **Antipatrón 3 — Usar \`tags: list[str] = []\` o mutar estado sin control:** Un valor por defecto mutable en Python estándar se comparte entre llamadas si el parámetro es opcional. **Fix:** Usa \`Query(default_factory=list)\` o \`None\`.

---

## 6. Heurísticas Avanzadas para Entrevistas FAANG / HackerRank

1. **\`422\` vs \`404\` vs \`405\`:** El path existe pero el tipo o restricción (\`ge=1\`, \`Enum\`) falla $\\rightarrow$ \`422\`. Ningún patrón de ruta coincide $\\rightarrow$ \`404\`. El patrón coincide pero no el verbo HTTP $\\rightarrow$ \`405\`.
2. **Rutas con barras \`/\` embebidas:** Un parámetro normal \`{file_path}\` se detiene en el primer \`/\`; para capturar subdirectorios completos usa el convertidor Starlette \`{file_path:path}\`.
3. **Valores por defecto explícitos en \`Query\`:** Recuerda que \`limit: int = Query(default=10, ge=1, le=50)\` hace el parámetro opcional con default \`10\`, mientras \`Query(...)\` lo vuelve obligatorio.`,
  },
  {
    id: 'fastapi-pydantic-validation',
    slug: 'fastapi-pydantic-validation',
    arena: 'backend',
    order: 6,
    title: 'Pydantic v2 Schemas, Field Constraints & `422` Errors',
    subtitle: 'Motor pydantic-core en Rust, BaseModel, Field, @field_validator/@model_validator y anatomía de errores 422.',
    certTracks: ['python-basic', 'rest-api-intermediate', 'swe'],
    guideMarkdown: `# Módulo 06: Pydantic v2 Schemas, Field Constraints & \`422\` Errors

El principio de diseño **"Parse, don't validate"** garantiza que el código de negocio nunca opere sobre diccionarios crudos y no confiables. En FastAPI con **Pydantic v2**, la capa de deserialización compilada en Rust (\`pydantic-core\`) actúa como cortafuegos tipado entre el JSON entrante y tu dominio.

---

## 1. Fundamentos Teóricos de HTTP, REST y ASGI

### \`400 Bad Request\` vs \`422 Unprocessable Content\`
- **\`400 Bad Request\`:** El cuerpo HTTP ni siquiera es JSON sintácticamente válido (ej. coma colgante, bytes truncados). Starlette aborta antes de tocar Pydantic.
- **\`422 Unprocessable Content\` (RFC 9110):** El JSON es sintácticamente válido, pero viola el esquema del contrato (falta un campo requerido, tipo incompatible en modo estricto, longitud fuera de rango o invariante cruzado roto).

### Invariantes de Campo vs Invariantes de Modelo
- **Restricción de Campo (*Field-level*):** Propiedades unarias sobre un atributo aislado (\`price > 0\`, \`regex\`, normalización de email).
- **Restricción de Modelo (*Cross-field*):** Relaciones entre dos o más atributos del mismo payload (\`end_day > start_day\`, \`guests > 4 => vip_code is not None\`).

---

## 2. Modelos Mentales Visuales en Diagramas ASCII / Unicode

\`\`\`text
┌──────────────────────────────────────────────────────────────────────────────┐
│  ARQUITECTURA DE VALIDACIÓN EN PYDANTIC V2 (pydantic-core EN RUST)           │
├──────────────────────────────────────────────────────────────────────────────┤
│  JSON Body (bytes)                                                           │
│    │                                                                         │
│    ▼  [1] Parseo JSON inválido? ──► 400 Bad Request                          │
│    ▼  [2] pydantic-core SchemaValidator (Rust):                              │
│           ├── Field(min_length, gt, pattern) + ConfigDict(extra='forbid')    │
│           ├── @field_validator(..., mode='before' | 'after')                 │
│           └── @model_validator(mode='after')  [Invariantes multi-campo]      │
│                 │                                                            │
│                 ├── Error (ValueError / SchemaError) ──► 422 JSON estructurado│
│                 └── Éxito ──► Instancia inmutable/tipada BaseModel           │
└──────────────────────────────────────────────────────────────────────────────┘
\`\`\`

---

## 3. Comportamiento Interno de FastAPI, Starlette y Pydantic v2

- **Motor \`pydantic-core\` en Rust:** Pydantic v2 compila los esquemas en un grafo de validadores nativos escritos en **Rust** (vía PyO3), ejecutando la deserialización JSON -> objeto validado entre $5\\times$ y $50\\times$ más rápido que Pydantic v1 sin instanciar diccionarios intermedios con \`model_validate_json()\`.
- **Pydantic v2 vs Pydantic v1 (Cambios Críticos):**
  - \`@validator\` y \`class Config:\` de v1 están **deprecados**. En Pydantic v2 se usan \`@field_validator\` (decorado con \`@classmethod\`), \`@model_validator(mode="after")\`, y \`model_config = ConfigDict(...)\`.
  - Métodos de instancia: \`.dict()\` $\\rightarrow$ \`.model_dump()\`, \`.parse_obj()\` $\\rightarrow$ \`.model_validate()\`.
- **\`extra="forbid"\` y Modo Estricto:** Por defecto Pydantic ignora campos desconocidos (\`extra="ignore"\`) y coacciona tipos compatibles (\`"42"\` -> \`42\`). En APIs críticas, \`ConfigDict(extra="forbid")\` rechaza con \`422\` cualquier propiedad no declarada en el esquema, atrapando errores de escritura del cliente (\`"amout"\` en vez de \`"amount"\`), y \`StrictInt\`/\`strict=True\` evita coerciones implícitas peligrosas.
- **Estructura de \`RequestValidationError\`:** FastAPI captura \`ValidationError\` y devuelve \`{"detail": [{"type": "...", "loc": ["body", "campo"], "msg": "...", "input": ...}]}\` con estado \`422\`.

---

## 4. Patrones de Producción y Modismos Canónicos

\`\`\`python
from fastapi import FastAPI
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

app = FastAPI()

class BookingIn(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    room_id: str = Field(min_length=1, max_length=32)
    start_day: int = Field(ge=1, le=365)
    end_day: int = Field(ge=1, le=365)
    guests: int = Field(ge=1, le=10)
    vip_code: str | None = None

    @field_validator("room_id")
    @classmethod
    def uppercase_room(cls, value: str) -> str:
        return value.upper()

    @model_validator(mode="after")
    def check_dates_and_vip(self) -> "BookingIn":
        if self.end_day <= self.start_day:
            raise ValueError("end_day must be strictly greater than start_day")
        if self.guests > 4 and not (self.vip_code and self.vip_code.strip()):
            raise ValueError("vip_code is required when guests > 4")
        return self
\`\`\`

---

## 5. Antipatrones Reales de Producción y Escenarios de Falla

- **Antipatrón 1 — Lanzar \`HTTPException\` dentro de un \`@field_validator\`:** Rompe la agregación de errores de \`pydantic-core\` (si 3 campos fallan, solo se reporta el primero con un formato distinto al contrato OpenAPI \`422\`). **Fix:** Lanza siempre \`ValueError\` dentro de validadores Pydantic.
- **Antipatrón 2 — Usar \`model_dump()\` sin \`exclude_unset=True\` en \`PATCH\`:** En actualizaciones parciales, los campos omitidos toman valor \`None\` y sobrescriben columnas reales en la base de datos. **Fix:** Usa \`payload.model_dump(exclude_unset=True)\`.
- **Antipatrón 3 — Usar un único esquema para \`Create\`, \`Update\` y \`Response\`:** Obliga al cliente a enviar campos autogenerados (\`id\`, \`created_at\`) o expone campos internos.

---

## 6. Heurísticas Avanzadas para Entrevistas FAANG / HackerRank

1. **\`@classmethod\` obligatorio en \`@field_validator\`:** En Pydantic v2, \`@field_validator\` debe recibir \`cls, v\` (con \`@classmethod\` debajo del decorador), mientras \`@model_validator(mode="after")\` recibe \`self\`.
2. **Colecciones mutables seguras:** Usa \`Field(default_factory=list)\` para listas opcionales por defecto.
3. **Configuración estricta cuando el contrato lo exija:** \`ConfigDict(extra="forbid")\` bloquea payloads contaminados con \`422\`.`,
  },
  {
    id: 'fastapi-responses-errors',
    slug: 'fastapi-responses-errors',
    arena: 'backend',
    order: 7,
    title: '`response_model`, Status Codes & `HTTPException`',
    subtitle: 'Proyección y filtrado de secretos con response_model, semántica 201/204, HTTPException y exception handlers.',
    certTracks: ['rest-api-intermediate', 'swe'],
    guideMarkdown: `# Módulo 07: \`response_model\`, Status Codes & \`HTTPException\`

La vulnerabilidad **OWASP API3:2023 (Broken Object Property Level Authorization / Excessive Data Exposure)** ocurre cuando un endpoint retorna directamente un registro interno de base de datos exponiendo \`hashed_password\`, \`api_secret\` o tokens internos. FastAPI resuelve esto de raíz mediante \`response_model\`, semántica estricta de códigos HTTP y manejadores globales de excepciones.

---

## 1. Fundamentos Teóricos de HTTP, REST y ASGI

### Proyección Segura mediante DTOs (*Data Transfer Objects*)
Separar el modelo de almacenamiento (\`UserInDB\`) del modelo de salida (\`UserPublic\`) implementa el principio de **mínima exposición**. Independientemente de cuántas columnas tenga el diccionario devuelto por el repositorio, la capa de serialización proyecta únicamente la intersección permitida por el contrato público.

### Semántica Canónica de Códigos de Estado
- **\`200 OK\`:** Lectura exitosa o actualización con representación en el cuerpo.
- **\`201 Created\`:** Recurso creado exitosamente; buena práctica incluir cabecera \`Location: /resource/{id}\`.
- **\`204 No Content\`:** Operación exitosa (ej. \`DELETE\`) sin cuerpo de respuesta. Por RFC 9110, una respuesta \`204\` **NO debe contener body**.
- **\`404 Not Found\` / \`409 Conflict\`:** Recurso ausente vs colisión de unicidad/estado.

---

## 2. Modelos Mentales Visuales en Diagramas ASCII / Unicode

\`\`\`text
┌──────────────────────────────────────────────────────────────────────────────┐
│  FILTRADO DE SECRETOS EN response_model Y FLUJO DE EXCEPCIONES               │
├──────────────────────────────────────────────────────────────────────────────┤
│  Handler retorna dict DB:                                                    │
│  { "id": 1, "username": "ana", "hashed_password": "$2b$...", "secret": "x" } │
│         │                                                                    │
│         ▼  FastAPI response_field (pydantic-core UserPublic)                 │
│  Proyecta SOLO campos en UserPublic: { id, username, email, is_active }      │
│         │                                                                    │
│         ▼  JSONResponse al cliente ASGI:                                     │
│  { "id": 1, "username": "ana", "email": "...", "is_active": true }           │
│  (hashed_password y secret ELIMINADOS antes de tocar el socket)              │
│                                                                              │
│  Excepción en Handler:                                                       │
│  ├── HTTPException(404/409)       ──► Starlette http_exception_handler       │
│  └── DomainError (Insufficient...)──► @app.exception_handler(DomainError)    │
└──────────────────────────────────────────────────────────────────────────────┘
\`\`\`

---

## 3. Comportamiento Interno de FastAPI, Starlette y Pydantic v2

- **Serialización en Rust con \`response_model\`:** Cuando declaras \`@app.get("/users/{id}", response_model=UserPublic)\`, FastAPI construye un \`ModelField\` separado usando \`pydantic-core\`. Aunque tu handler devuelva un \`dict\` o modelo ORM con 20 claves sensibles, Pydantic valida, filtra y serializa directamente a bytes JSON en Rust únicamente los campos declarados en \`UserPublic\`. Si falta un campo obligatorio de \`UserPublic\`, FastAPI lanza \`ResponseValidationError\` (HTTP \`500\`), evitando filtrar respuestas corruptas.
- **Contratos de Error Transaccionales (RFC 9457 / Envelopes Deterministas):** Toda respuesta \`4xx\` debe preservar un contrato JSON uniforme (\`{"detail": ...}\` o \`{"error_code": ..., "detail": ...}\` estilo *Problem Details*), asegurando que tras un \`400\`/\`409\`/\`422\` no queden mutaciones parciales persistidas (*fail-closed atomicity*).
- **La Trampa de \`204 No Content\` en Starlette:** El protocolo ASGI / \`h11\` prohíbe cuerpo en \`204\`. Si un endpoint decorado con \`status_code=204\` retorna \`{"ok": True}\`, Starlette falla con \`RuntimeError: Response content longer than Content-Length\`. Debe retornar \`Response(status_code=204)\` o \`None\`.
- **\`ExceptionMiddleware\`:** Envuelve las rutas en Starlette; intercepta \`HTTPException\` (y subclases registradas con \`@app.exception_handler\`) antes de caer al manejador genérico \`500\`.

---

## 4. Patrones de Producción y Modismos Canónicos

\`\`\`python
from fastapi import FastAPI, HTTPException, Response, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel

app = FastAPI()

class DomainConflictError(Exception):
    def __init__(self, resource: str) -> None:
        self.resource = resource

@app.exception_handler(DomainConflictError)
def handle_conflict(_req, exc: DomainConflictError) -> JSONResponse:
    return JSONResponse(
        status_code=status.HTTP_409_CONFLICT,
        content={"error_code": "CONFLICT", "detail": f"{exc.resource} already exists"},
    )

class UserPublic(BaseModel):
    id: int
    username: str

DB = {1: {"id": 1, "username": "diego", "hashed_password": "secret"}}

@app.get("/users/{user_id}", response_model=UserPublic)
def read_user(user_id: int) -> dict[str, object]:
    user = DB.get(user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    return user

@app.delete("/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_user(user_id: int) -> Response:
    if user_id not in DB:
        raise HTTPException(status_code=404, detail="User not found")
    del DB[user_id]
    return Response(status_code=status.HTTP_204_NO_CONTENT)
\`\`\`

---

## 5. Antipatrones Reales de Producción y Escenarios de Falla

- **Antipatrón 1 — Omitir \`response_model\` y devolver el diccionario/ORM crudo:** Expone hashes de contraseñas, claves API o PII en el JSON de respuesta. **Fix:** Usa siempre \`response_model=PublicSchema\`.
- **Antipatrón 2 — Retornar un \`dict\` en un endpoint \`204 No Content\`:** Provoca crash \`500\` en tiempo de ejecución bajo Starlette/Uvicorn. **Fix:** Retorna \`Response(status_code=204)\`.
- **Antipatrón 3 — Devolver \`200 OK\` con \`{"error": "not found"}\`:** Engaña a proxies HTTP, cachés CDN y monitores de salud, obligando a cada cliente a inspeccionar texto libre en lugar del código de estado.

---

## 6. Heurísticas Avanzadas para Entrevistas FAANG / HackerRank

1. **\`response_model\` explícito incluso con dicts:** Aunque la función retorne \`dict\`, \`response_model=UserOut\` filtra todas las claves extra silenciosamente sin error.
2. **Cabecera \`Location\` en \`201 Created\`:** Usa \`response.headers["Location"] = f"/keys/{new_id}"\` o \`JSONResponse(..., status_code=201, headers={"Location": ...})\`.
3. **Excepciones de dominio desacopladas:** Traduce errores de negocio mediante \`@app.exception_handler(MyError)\` para mantener la lógica de dominio limpia de detalles HTTP.`,
  },
  {
    id: 'fastapi-deps-testing',
    slug: 'fastapi-deps-testing',
    arena: 'backend',
    order: 8,
    title: 'Dependency Injection (`Depends`), Pagination & Stateful CRUD',
    subtitle: 'Grafo DAG de Depends() con caché por request, yield cleanup, auth/paginación reutilizable y TestClient ASGI.',
    certTracks: ['rest-api-intermediate', 'swe'],
    guideMarkdown: `# Módulo 08: Dependency Injection (\`Depends\`), Pagination & Stateful CRUD

La inyección de dependencias declarativa mediante \`Depends()\` es una de las piezas más potentes de FastAPI. Permite modelar autenticación, autorización, paginación y sesiones transaccionales como un **Grafo Acíclico Dirigido (DAG)** componible, testeable en milisegundos vía \`TestClient\` sin levantar puertos TCP.

---

## 1. Fundamentos Teóricos de HTTP, REST y ASGI

### Inversión de Control (IoC) como DAG por Request
En lugar de que cada endpoint importe globales o repita validaciones de cabeceras y query params, el endpoint **declara lo que necesita** (\`user: str = Depends(verify_token)\`). El framework resuelve el árbol completo de dependencias antes de invocar al controlador:
- **Reutilización DRY:** Una dependencia de paginación o autenticación se escribe una sola vez y protege decenas de rutas.
- **Alcance por Request (*Request-scoped Cache*):** Si dos sub-dependencias en la misma petición solicitan \`Depends(get_db)\`, FastAPI la ejecuta **una sola vez** y reutiliza el resultado dentro de esa petición (\`use_cache=True\` por defecto).

### Ciclo Completo Stateful CRUD
- \`POST /todos\` $\\rightarrow$ \`201 Created\` (crea identidad).
- \`GET /todos/{id}\` $\\rightarrow$ \`200 OK\` o \`404 Not Found\`.
- \`PATCH /todos/{id}\` $\\rightarrow$ \`200 OK\` (actualización parcial conservando atributos no enviados).
- \`DELETE /todos/{id}\` $\\rightarrow$ \`204 No Content\` (eliminación y posterior \`404\`).

---

## 2. Modelos Mentales Visuales en Diagramas ASCII / Unicode

\`\`\`text
┌──────────────────────────────────────────────────────────────────────────────┐
│  GRAFO DAG DE Depends() CON CACHÉ Y LIFECYCLE YIELD                          │
├──────────────────────────────────────────────────────────────────────────────┤
│  HTTP Request (Header: X-API-Token, Query: ?page=2&per_page=5)               │
│        │                                                                     │
│        ├──► Depends(verify_api_token) ──► 401 si inválido, else "alice"      │
│        ├──► Depends(get_pagination)   ──► {"page": 2, "offset": 5, ...}      │
│        └──► Depends(get_session) [yield]                                     │
│                  │                                                           │
│                  ▼  (Solo si TODAS las deps pasan)                           │
│             Endpoint Handler(user, pagination, session)                      │
│                  │                                                           │
│                  ▼  (Bloque post-yield ejecuta SIEMPRE, incluso tras 4xx)    │
│             Cleanup / Commit / Rollback                                      │
└──────────────────────────────────────────────────────────────────────────────┘
\`\`\`

---

## 3. Comportamiento Interno de FastAPI, Starlette y Pydantic v2

- **\`solve_dependencies\` en FastAPI:** En cada request, FastAPI recorre el grafo \`Dependant\`, consulta \`dependency_cache[(call, scope)]\`, ejecuta dependencias síncronas en threadpool (o asíncronas en el event loop) e introduce las dependencias con \`yield\` en un \`AsyncExitStack\` por petición. Si el endpoint lanza \`HTTPException\`, FastAPI la inyecta de vuelta en el generador \`yield\` (permitiendo \`rollback\` transaccional en \`except\`, seguido de \`raise\`, y \`session.close()\` en \`finally\`). Nota clave de ciclo de vida: el bloque post-\`yield\` corre **después** de enviar el body de respuesta al cliente, por lo que nunca debes lanzar una \`HTTPException\` después del \`yield\`.
- **\`TestClient(app)\` sobre AnyIO:** \`starlette.testclient.TestClient\` ejecuta tu aplicación ASGI en memoria mediante un portal \`anyio\` y un cliente \`httpx\`, eliminando sockets reales y logrando pruebas deterministas de decenas de pasos CRUD en pocos milisegundos.
- **\`app.dependency_overrides\`:** Permite sustituir dependencias reales (ej. conexión a PostgreSQL o cliente OAuth externo) por stubs en memoria durante pruebas unitarias y de integración.

---

## 4. Patrones de Producción y Modismos Canónicos

\`\`\`python
from typing import Annotated
from fastapi import Depends, FastAPI, Header, HTTPException, Query, Response, status
from pydantic import BaseModel, Field

app = FastAPI()

TOKENS = {"token-alpha": "alice", "token-beta": "bob"}

def verify_api_token(
    x_api_token: Annotated[str | None, Header(alias="X-API-Token")] = None,
) -> str:
    if not x_api_token or x_api_token not in TOKENS:
        raise HTTPException(status_code=401, detail="Invalid or missing token")
    return TOKENS[x_api_token]

def get_pagination(
    page: Annotated[int, Query(ge=1)] = 1,
    per_page: Annotated[int, Query(ge=1, le=20)] = 5,
) -> dict[str, int]:
    return {"page": page, "per_page": per_page, "offset": (page - 1) * per_page}

class TodoPatch(BaseModel):
    title: str | None = Field(default=None, min_length=1)
    done: bool | None = None

@app.get("/me")
def who_am_i(user: Annotated[str, Depends(verify_api_token)]) -> dict[str, str]:
    return {"user": user}
\`\`\`

---

## 5. Antipatrones Reales de Producción y Escenarios de Falla

- **Antipatrón 1 — \`PATCH\` que sobrescribe con \`None\`:** Aplicar todos los campos de \`TodoPatch.model_dump()\` borra el \`title\` existente cuando el cliente solo envió \`{"done": true}\`. **Fix:** Usa \`payload.model_dump(exclude_unset=True)\`.
- **Antipatrón 2 — Tragar excepciones dentro de una dependencia \`yield\`:** Capturar \`except Exception:\` después de \`yield\` sin hacer \`raise\` oculta errores \`4xx\`/\`500\` y corrompe la respuesta ASGI.
- **Antipatrón 3 — Estado global compartido entre suites de test sin reinicio:** Si los tests reutilizan la misma instancia global de \`app\`, las mutaciones de \`POST\`/\`DELETE\` contaminan el siguiente caso de prueba. **Fix:** Instanciar estado fresco por caso de prueba.

---

## 6. Heurísticas Avanzadas para Entrevistas FAANG / HackerRank

1. **Dependencias como parámetros de ruta o \`dependencies=[...]\`:** Si el endpoint necesita el valor retornado (ej. \`user\` o \`pagination\`), inyéctalo como argumento; si solo valida permisos sin usar el valor, usa \`dependencies=[Depends(verify_api_token)]\`.
2. **Validación automática de parámetros dentro de \`Depends()\`:** Cualquier \`Query\`, \`Path\` o \`Header\` dentro de una función \`Depends\` aparece automáticamente en OpenAPI y dispara \`422\` si es inválido.
3. **Verificación stateful completa:** Siempre prueba el ciclo \`POST (201) -> GET (200) -> PATCH (200) -> DELETE (204) -> GET (404)\` en un mismo \`TestClient\`.`,
  },
];

const problems = [
  // =========================================================================
  // MODULE 1: rest-http-query-params (Pillar A: rest_client)
  // =========================================================================
  {
    id: 'be-rest-1',
    arena: 'backend',
    topicId: 'rest-http-query-params',
    title: '1. Query Active Users by Role',
    difficulty: 'Easy',
    certTracks: ['rest-api-intermediate', 'python-basic', 'swe'],
    executionMode: 'rest_client',
    functionName: 'get_active_user_emails',
    description: `Implement \`get_active_user_emails(base_url: str, role: str) -> list[str]\` to query the local REST API at \`{base_url}/users\`.

### API Contract
- **Endpoint:** \`GET /users\`
- **Query Params:** \`role=<role>\` and \`active=true\`
- **Response (\`200 OK\`):**
\`\`\`json
{
  "users": [
    { "id": 1, "name": "Ana", "email": "ana@corp.io", "role": "engineer", "active": true }
  ]
}
\`\`\`

### Requirements
1. Use \`requests\` or \`httpx\` with \`params={"role": role, "active": "true"}\` (do not build raw query strings manually).
2. Call \`raise_for_status()\` on the HTTP response.
3. Return a **sorted** \`list[str]\` of \`email\` addresses from the returned \`users\` list.`,
    starterCode: `import requests

def get_active_user_emails(base_url: str, role: str) -> list[str]:
    pass
`,
    referenceSolution: `import requests

def get_active_user_emails(base_url: str, role: str) -> list[str]:
    with requests.Session() as session:
        resp = session.get(
            f"{base_url.rstrip('/')}/users",
            params={"role": role, "active": "true"},
            timeout=5.0,
        )
        resp.raise_for_status()
        data = resp.json()
        return sorted(u["email"] for u in data.get("users", []))
`,
    hints: [
      'Normalize `base_url` with `base_url.rstrip("/")` so trailing slashes never produce `/users` double-slash URLs.',
      'Use `requests.Session()` (or `httpx.Client()`) and pass `params={"role": role, "active": "true"}` instead of string interpolation.',
      'Call `resp.raise_for_status()`, extract `data.get("users", [])`, and return `sorted(...)` over `"email"`.',
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    mockApiSpec: {
      baseUrl: 'http://mockapi.local',
      routes: [
        {
          path: '/users',
          method: 'GET',
          paginationType: 'none',
          envelopeKey: 'users',
          filterFields: ['role', 'active'],
          items: [
            { id: 1, name: 'Carlos', email: 'carlos@corp.io', role: 'engineer', active: true },
            { id: 2, name: 'Ana', email: 'ana@corp.io', role: 'engineer', active: true },
            { id: 3, name: 'Luis', email: 'luis@corp.io', role: 'engineer', active: false },
            { id: 4, name: 'Sofia', email: 'sofia@corp.io', role: 'analyst', active: true },
          ],
        },
      ],
    },
    visibleTestCases: [
      {
        id: 1,
        input: { base_url: 'http://mockapi.local', role: 'engineer' },
        expected: ['ana@corp.io', 'carlos@corp.io'],
      },
      {
        id: 2,
        input: { base_url: 'http://mockapi.local', role: 'analyst' },
        expected: ['sofia@corp.io'],
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: { base_url: 'http://mockapi.local', role: 'director' },
        expected: [],
      },
      {
        id: 102,
        input: { base_url: 'http://mockapi.local', role: 'data_eng' },
        mockApiSpec: {
          baseUrl: 'http://mockapi.local',
          routes: [
            {
              path: '/users',
              method: 'GET',
              paginationType: 'none',
              envelopeKey: 'users',
              filterFields: ['role', 'active'],
              items: [
                { id: 10, name: 'Zoe', email: 'zoe@corp.io', role: 'data_eng', active: true },
                { id: 11, name: 'Ben', email: 'ben@corp.io', role: 'data_eng', active: true },
                { id: 12, name: 'Max', email: 'max@corp.io', role: 'data_eng', active: false },
              ],
            },
          ],
        },
        expected: ['ben@corp.io', 'zoe@corp.io'],
      },
    ],
  },
  {
    id: 'be-rest-2',
    arena: 'backend',
    topicId: 'rest-http-query-params',
    title: '2. Safe Resource Lookup with 404 Handling',
    difficulty: 'Easy',
    certTracks: ['rest-api-intermediate', 'python-basic', 'swe'],
    executionMode: 'rest_client',
    functionName: 'fetch_product_price',
    description: `Implement \`fetch_product_price(base_url: str, product_id: int) -> float | None\` to look up a single product by ID.

### API Contract
- **Endpoint:** \`GET /products/{product_id}\`
- **Response (\`200 OK\`):** \`{"id": 10, "name": "Mechanical Keyboard", "price": 89.5}\`
- **Response (\`404 Not Found\`):** \`{"detail": "Product not found"}\`

### Requirements
1. Send \`Accept: application/json\` header.
2. If status code is \`404\`, return \`None\` without raising.
3. For any other non-2xx status, call \`resp.raise_for_status()\`.
4. Otherwise return \`float(payload["price"])\`.`,
    starterCode: `import requests

def fetch_product_price(base_url: str, product_id: int) -> float | None:
    pass
`,
    referenceSolution: `import requests

def fetch_product_price(base_url: str, product_id: int) -> float | None:
    with requests.Session() as session:
        resp = session.get(
            f"{base_url.rstrip('/')}/products/{product_id}",
            headers={"Accept": "application/json"},
            timeout=5.0,
        )
        if resp.status_code == 404:
            return None
        resp.raise_for_status()
        return float(resp.json()["price"])
`,
    hints: [
      'Why must you inspect `resp.status_code == 404` BEFORE calling `resp.raise_for_status()`?',
      'Send `headers={"Accept": "application/json"}` with a bounded `timeout` inside `requests.Session()`.',
      'Always cast the returned price with `float(...)` in case JSON encodes whole numbers like `50` as `int`.',
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    mockApiSpec: {
      baseUrl: 'http://mockapi.local',
      routes: [
        {
          path: '/products/{product_id}',
          singleObject: true,
          method: 'GET',
          paginationType: 'none',
          lookupField: 'id',
          items: [
            { id: 10, name: 'Mechanical Keyboard', price: 89.5 },
            { id: 20, name: 'USB-C Hub', price: 50 },
          ],
        },
      ],
    },
    visibleTestCases: [
      {
        id: 1,
        input: { base_url: 'http://mockapi.local', product_id: 10 },
        expected: 89.5,
      },
      {
        id: 2,
        input: { base_url: 'http://mockapi.local', product_id: 999 },
        expected: null,
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: { base_url: 'http://mockapi.local', product_id: 20 },
        expected: 50.0,
      },
      {
        id: 102,
        input: { base_url: 'http://mockapi.local', product_id: 0 },
        expected: null,
      },
    ],
  },
  {
    id: 'be-rest-3',
    arena: 'backend',
    topicId: 'rest-http-query-params',
    title: '3. Authenticated Header & Client Filtering',
    difficulty: 'Medium',
    certTracks: ['rest-api-intermediate', 'swe'],
    executionMode: 'rest_client',
    functionName: 'fetch_high_value_orders',
    description: `Implement \`fetch_high_value_orders(base_url: str, api_key: str, status: str, min_total: float) -> list[dict]\`.

### API Contract
- **Endpoint:** \`GET /orders?status=<status>\`
- **Required Header:** \`X-API-Key: <api_key>\` (server returns \`401 Unauthorized\` if missing or invalid).
- **Response (\`200 OK\`):** \`{"orders": [{"id": 1, "customer": "Ana", "status": "paid", "total": 120.5}, ...]}\`

### Requirements
1. Pass \`X-API-Key\` in request headers and \`status\` as a query parameter.
2. Call \`raise_for_status()\`.
3. Keep orders where \`total >= min_total\`, project each to \`{"id": o["id"], "total": float(o["total"])}\`, and return sorted by \`id\` ascending.`,
    starterCode: `import requests

def fetch_high_value_orders(base_url: str, api_key: str, status: str, min_total: float) -> list[dict]:
    pass
`,
    referenceSolution: `import requests

def fetch_high_value_orders(base_url: str, api_key: str, status: str, min_total: float) -> list[dict]:
    with requests.Session() as session:
        resp = session.get(
            f"{base_url.rstrip('/')}/orders",
            params={"status": status},
            headers={"X-API-Key": api_key},
            timeout=5.0,
        )
        resp.raise_for_status()
        orders = resp.json().get("orders", [])
        filtered = [
            {"id": o["id"], "total": float(o["total"])}
            for o in orders
            if float(o["total"]) >= min_total
        ]
        filtered.sort(key=lambda x: x["id"])
        return filtered
`,
    hints: [
      'Notice the endpoint requires both a query filter (`status`) and an auth header (`X-API-Key`)—missing headers yield `401`.',
      'Pass `headers={"X-API-Key": api_key}` and `params={"status": status}` to `session.get(...)`, then call `resp.raise_for_status()`.',
      'Filter inclusively (`float(o["total"]) >= min_total`), project to `{"id": ..., "total": ...}`, and sort ascending by `id`.',
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    mockApiSpec: {
      baseUrl: 'http://mockapi.local',
      routes: [
        {
          path: '/orders',
          method: 'GET',
          paginationType: 'none',
          envelopeKey: 'orders',
          filterFields: ['status'],
          requiredHeaders: { 'X-API-Key': 'secret-key-2026' },
          items: [
            { id: 3, customer: 'Leo', status: 'paid', total: 250.0 },
            { id: 1, customer: 'Ana', status: 'paid', total: 100.0 },
            { id: 2, customer: 'Bob', status: 'paid', total: 45.0 },
            { id: 4, customer: 'Mia', status: 'pending', total: 500.0 },
          ],
        },
      ],
    },
    visibleTestCases: [
      {
        id: 1,
        input: { base_url: 'http://mockapi.local', api_key: 'secret-key-2026', status: 'paid', min_total: 100.0 },
        expected: [
          { id: 1, total: 100.0 },
          { id: 3, total: 250.0 },
        ],
      },
      {
        id: 2,
        input: { base_url: 'http://mockapi.local', api_key: 'secret-key-2026', status: 'pending', min_total: 600.0 },
        expected: [],
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: { base_url: 'http://mockapi.local', api_key: 'secret-key-2026', status: 'pending', min_total: 500.0 },
        expected: [{ id: 4, total: 500.0 }],
      },
      {
        id: 102,
        input: { base_url: 'http://mockapi.local', api_key: 'secret-key-2026', status: 'refunded', min_total: 0.0 },
        expected: [],
      },
    ],
  },

  // =========================================================================
  // MODULE 2: rest-page-pagination (Pillar A: rest_client)
  // =========================================================================
  {
    id: 'be-page-1',
    arena: 'backend',
    topicId: 'rest-page-pagination',
    title: '4. Sum Total Revenue Across Paginated Invoices',
    difficulty: 'Easy',
    certTracks: ['rest-api-intermediate', 'swe'],
    executionMode: 'rest_client',
    functionName: 'sum_paginated_invoices',
    description: `Implement \`sum_paginated_invoices(base_url: str, status: str) -> float\` to aggregate all pages of matching invoices.

### API Contract
- **Endpoint:** \`GET /invoices?status=<status>&page=<n>\` (1-indexed)
- **Response (\`200 OK\`):**
\`\`\`json
{
  "page": 1,
  "per_page": 2,
  "total": 5,
  "total_pages": 3,
  "data": [
    { "id": 1, "status": "paid", "amount": 125.5 }
  ]
}
\`\`\`

### Requirements
1. Fetch \`page=1\` first to discover \`total_pages\`. If \`total_pages == 0\`, return \`0.0\`.
2. Iterate through all remaining pages \`2..total_pages\` and sum \`float(item["amount"])\`.
3. Return \`round(total, 2)\`.`,
    starterCode: `import requests

def sum_paginated_invoices(base_url: str, status: str) -> float:
    pass
`,
    referenceSolution: `import requests

def sum_paginated_invoices(base_url: str, status: str) -> float:
    total = 0.0
    url = f"{base_url.rstrip('/')}/invoices"
    with requests.Session() as session:
        resp = session.get(url, params={"status": status, "page": 1}, timeout=5.0)
        resp.raise_for_status()
        first = resp.json()
        total_pages = int(first.get("total_pages", 0) or 0)
        if total_pages <= 0:
            return 0.0
        total += sum(float(row["amount"]) for row in first.get("data", []))
        for page in range(2, total_pages + 1):
            r = session.get(url, params={"status": status, "page": page}, timeout=5.0)
            r.raise_for_status()
            total += sum(float(row["amount"]) for row in r.json().get("data", []))
    return round(total, 2)
`,
    hints: [
      'How do you avoid requesting page 2 when a filter matches zero items (`total_pages == 0`)?',
      'Fetch `page=1` first to read `total_pages` and accumulate its `data` rows, then loop `range(2, total_pages + 1)`.',
      'Cast each `amount` to `float` and return `round(total, 2)` to eliminate binary floating-point drift.',
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    mockApiSpec: {
      baseUrl: 'http://mockapi.local',
      routes: [
        {
          path: '/invoices',
          method: 'GET',
          paginationType: 'page',
          pageSize: 2,
          envelopeKey: 'data',
          filterFields: ['status'],
          items: [
            { id: 1, status: 'paid', amount: 100.1 },
            { id: 2, status: 'paid', amount: 200.2 },
            { id: 3, status: 'paid', amount: 50.05 },
            { id: 4, status: 'paid', amount: 19.65 },
            { id: 5, status: 'paid', amount: 30.0 },
            { id: 6, status: 'void', amount: 999.0 },
          ],
        },
      ],
    },
    visibleTestCases: [
      {
        id: 1,
        input: { base_url: 'http://mockapi.local', status: 'paid' },
        expected: 400.0,
      },
      {
        id: 2,
        input: { base_url: 'http://mockapi.local', status: 'void' },
        expected: 999.0,
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: { base_url: 'http://mockapi.local', status: 'overdue' },
        expected: 0.0,
      },
      {
        id: 102,
        input: { base_url: 'http://mockapi.local', status: 'paid' },
        mockApiSpec: {
          baseUrl: 'http://mockapi.local',
          routes: [
            {
              path: '/invoices',
              method: 'GET',
              paginationType: 'page',
              pageSize: 1,
              envelopeKey: 'data',
              filterFields: ['status'],
              items: [
                { id: 1, status: 'paid', amount: 0.1 },
                { id: 2, status: 'paid', amount: 0.2 },
                { id: 3, status: 'paid', amount: 0.33 },
              ],
            },
          ],
        },
        expected: 0.63,
      },
    ],
  },
  {
    id: 'be-page-2',
    arena: 'backend',
    topicId: 'rest-page-pagination',
    title: '5. Football Matches Total Goals (HackerRank Classic)',
    difficulty: 'Medium',
    certTracks: ['rest-api-intermediate', 'swe'],
    executionMode: 'rest_client',
    functionName: 'get_total_goals',
    description: `Solve the classic **HackerRank REST API Intermediate** challenge: compute total goals scored by \`team\` in \`year\` across both home (\`team1\`) and away (\`team2\`) matches.

### API Contract
- **Endpoint:** \`GET /football_matches?year=<year>&team1=<team>&page=<n>\` and \`GET /football_matches?year=<year>&team2=<team>&page=<n>\`
- **Response (\`200 OK\`):**
\`\`\`json
{
  "page": 1,
  "per_page": 2,
  "total": 3,
  "total_pages": 2,
  "data": [
    { "year": 2025, "team1": "Barcelona", "team2": "PSG", "team1goals": "3", "team2goals": "1" }
  ]
}
\`\`\`

### Requirements
1. Query all pages where \`team1 == team\` (summing \`int(match["team1goals"])\`).
2. Query all pages where \`team2 == team\` (summing \`int(match["team2goals"])\`).
3. Return the integer sum of both.`,
    starterCode: `import requests

def get_total_goals(base_url: str, team: str, year: int) -> int:
    pass
`,
    referenceSolution: `import requests

def get_total_goals(base_url: str, team: str, year: int) -> int:
    url = f"{base_url.rstrip('/')}/football_matches"
    total_goals = 0
    with requests.Session() as session:
        for side_param, goal_key in (("team1", "team1goals"), ("team2", "team2goals")):
            r1 = session.get(url, params={"year": year, side_param: team, "page": 1}, timeout=5.0)
            r1.raise_for_status()
            p1 = r1.json()
            total_pages = int(p1.get("total_pages", 0) or 0)
            if total_pages <= 0:
                continue
            total_goals += sum(int(m[goal_key]) for m in p1.get("data", []))
            for page in range(2, total_pages + 1):
                rp = session.get(url, params={"year": year, side_param: team, "page": page}, timeout=5.0)
                rp.raise_for_status()
                total_goals += sum(int(m[goal_key]) for m in rp.json().get("data", []))
    return total_goals
`,
    hints: [
      'Remember a team can score goals both as home (`team1`) and as away (`team2`)—two separate paginated queries are needed.',
      'When querying `team1=team`, sum `team1goals`; when querying `team2=team`, sum `team2goals` across all pages `1..total_pages`.',
      'Goal fields arrive as strings in the JSON payload (`"3"`), so cast each with `int(...)` and skip remaining pages if `total_pages == 0`.',
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    mockApiSpec: {
      baseUrl: 'http://mockapi.local',
      routes: [
        {
          path: '/football_matches',
          method: 'GET',
          paginationType: 'page',
          pageSize: 2,
          envelopeKey: 'data',
          filterFields: ['year', 'team1', 'team2', 'competition'],
          items: [
            { competition: 'UCL', year: 2025, team1: 'Barcelona', team2: 'PSG', team1goals: '3', team2goals: '1' },
            { competition: 'UCL', year: 2025, team1: 'Barcelona', team2: 'Bayern', team1goals: '4', team2goals: '1' },
            { competition: 'UCL', year: 2025, team1: 'Barcelona', team2: 'Inter', team1goals: '2', team2goals: '2' },
            { competition: 'UCL', year: 2025, team1: 'Arsenal', team2: 'Barcelona', team1goals: '0', team2goals: '2' },
            { competition: 'UCL', year: 2024, team1: 'Barcelona', team2: 'Napoli', team1goals: '5', team2goals: '0' },
          ],
        },
      ],
    },
    visibleTestCases: [
      {
        id: 1,
        input: { base_url: 'http://mockapi.local', team: 'Barcelona', year: 2025 },
        expected: 11,
      },
      {
        id: 2,
        input: { base_url: 'http://mockapi.local', team: 'PSG', year: 2025 },
        expected: 1,
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: { base_url: 'http://mockapi.local', team: 'Chelsea', year: 2025 },
        expected: 0,
      },
      {
        id: 102,
        input: { base_url: 'http://mockapi.local', team: 'Barcelona', year: 2024 },
        expected: 5,
      },
    ],
  },
  {
    id: 'be-page-3',
    arena: 'backend',
    topicId: 'rest-page-pagination',
    title: '6. Competition Winner Total Goals',
    difficulty: 'Medium',
    certTracks: ['rest-api-intermediate', 'swe'],
    executionMode: 'rest_client',
    functionName: 'get_winner_total_goals',
    description: `Implement \`get_winner_total_goals(base_url: str, competition: str, year: int) -> int\`.

### API Contract
1. \`GET /competitions?name=<competition>&year=<year>\` returns a paginated envelope whose \`data\` holds \`{"name": str, "year": int, "winner": str}\`. If \`data\` is empty, return \`0\`.
2. \`GET /football_matches?competition=<competition>&year=<year>&team1=<winner>&page=<n>\` (and \`team2=<winner>\`) returns paginated matches.

### Requirements
1. Fetch the winner of \`competition\` in \`year\`.
2. Sum all goals scored by that winner across every paginated home and away match **in that specific competition and year**.`,
    starterCode: `import requests

def get_winner_total_goals(base_url: str, competition: str, year: int) -> int:
    pass
`,
    referenceSolution: `import requests

def get_winner_total_goals(base_url: str, competition: str, year: int) -> int:
    base = base_url.rstrip("/")
    with requests.Session() as session:
        comp_resp = session.get(
            f"{base}/competitions",
            params={"name": competition, "year": year, "page": 1},
            timeout=5.0,
        )
        comp_resp.raise_for_status()
        comp_data = comp_resp.json().get("data", [])
        if not comp_data:
            return 0
        winner = comp_data[0]["winner"]

        total = 0
        for side_param, goal_key in (("team1", "team1goals"), ("team2", "team2goals")):
            r1 = session.get(
                f"{base}/football_matches",
                params={"competition": competition, "year": year, side_param: winner, "page": 1},
                timeout=5.0,
            )
            r1.raise_for_status()
            p1 = r1.json()
            total_pages = int(p1.get("total_pages", 0) or 0)
            if total_pages <= 0:
                continue
            total += sum(int(m[goal_key]) for m in p1.get("data", []))
            for page in range(2, total_pages + 1):
                rp = session.get(
                    f"{base}/football_matches",
                    params={"competition": competition, "year": year, side_param: winner, "page": page},
                    timeout=5.0,
                )
                rp.raise_for_status()
                total += sum(int(m[goal_key]) for m in rp.json().get("data", []))
        return total
`,
    hints: [
      'First resolve the competition `winner` from `GET /competitions?name=...&year=...`, returning `0` if `data` is empty.',
      'Always include `competition` alongside `year` when querying `/football_matches` so matches from other leagues are excluded.',
      'Sum `int(m["team1goals"])` across all `team1=winner` pages plus `int(m["team2goals"])` across all `team2=winner` pages.',
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    mockApiSpec: {
      baseUrl: 'http://mockapi.local',
      routes: [
        {
          path: '/competitions',
          method: 'GET',
          paginationType: 'page',
          pageSize: 10,
          envelopeKey: 'data',
          filterFields: ['name', 'year'],
          items: [
            { name: 'LaLiga', year: 2025, winner: 'Real Madrid' },
            { name: 'UCL', year: 2025, winner: 'Arsenal' },
          ],
        },
        {
          path: '/football_matches',
          method: 'GET',
          paginationType: 'page',
          pageSize: 2,
          envelopeKey: 'data',
          filterFields: ['competition', 'year', 'team1', 'team2'],
          items: [
            { competition: 'LaLiga', year: 2025, team1: 'Real Madrid', team2: 'Sevilla', team1goals: '3', team2goals: '0' },
            { competition: 'LaLiga', year: 2025, team1: 'Real Madrid', team2: 'Betis', team1goals: '2', team2goals: '1' },
            { competition: 'LaLiga', year: 2025, team1: 'Valencia', team2: 'Real Madrid', team1goals: '1', team2goals: '2' },
            { competition: 'UCL', year: 2025, team1: 'Real Madrid', team2: 'Milan', team1goals: '4', team2goals: '0' },
            { competition: 'UCL', year: 2025, team1: 'Arsenal', team2: 'Milan', team1goals: '2', team2goals: '0' },
          ],
        },
      ],
    },
    visibleTestCases: [
      {
        id: 1,
        input: { base_url: 'http://mockapi.local', competition: 'LaLiga', year: 2025 },
        expected: 7,
      },
      {
        id: 2,
        input: { base_url: 'http://mockapi.local', competition: 'UCL', year: 2025 },
        expected: 2,
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: { base_url: 'http://mockapi.local', competition: 'SerieA', year: 2025 },
        expected: 0,
      },
      {
        id: 102,
        input: { base_url: 'http://mockapi.local', competition: 'LaLiga', year: 2020 },
        expected: 0,
      },
    ],
  },

  // =========================================================================
  // MODULE 3: rest-cursor-filtering (Pillar A: rest_client)
  // =========================================================================
  {
    id: 'be-cur-1',
    arena: 'backend',
    topicId: 'rest-cursor-filtering',
    title: '7. Cursor-Paginated Event Stream Collector',
    difficulty: 'Medium',
    certTracks: ['rest-api-intermediate', 'problem-solving', 'swe'],
    executionMode: 'rest_client',
    functionName: 'collect_error_event_ids',
    description: `Implement \`collect_error_event_ids(base_url: str, service: str) -> list[str]\` to traverse a cursor-paginated event stream.

### API Contract
- **Endpoint:** \`GET /events?service=<service>&cursor=<token>\` (omit \`cursor\` on the first request)
- **Response (\`200 OK\`):**
\`\`\`json
{
  "items": [
    { "event_id": "evt-1", "service": "auth", "level": "ERROR" }
  ],
  "next_cursor": "cur_2"
}
\`\`\`

### Requirements
1. Traverse all pages until \`next_cursor\` is \`None\` or \`""\`.
2. Guard against duplicate cursors (\`seen_cursors\`) to prevent infinite loops.
3. Return a list of \`event_id\`s where \`level == "ERROR"\` in traversal order.`,
    starterCode: `import requests

def collect_error_event_ids(base_url: str, service: str) -> list[str]:
    pass
`,
    referenceSolution: `import requests

def collect_error_event_ids(base_url: str, service: str) -> list[str]:
    url = f"{base_url.rstrip('/')}/events"
    result: list[str] = []
    cursor: str | None = None
    seen: set[str] = set()
    with requests.Session() as session:
        while True:
            params = {"service": service}
            if cursor:
                params["cursor"] = cursor
            resp = session.get(url, params=params, timeout=5.0)
            resp.raise_for_status()
            payload = resp.json()
            for item in payload.get("items", []):
                if item.get("level") == "ERROR":
                    result.append(item["event_id"])
            nxt = payload.get("next_cursor")
            if not nxt or nxt in seen:
                break
            seen.add(nxt)
            cursor = nxt
    return result
`,
    hints: [
      'Unlike page-based pagination, cursor pagination gives no `total_pages`—what signals the end of the stream?',
      'Start with `cursor = None`, omit `"cursor"` from `params` on the initial request, and collect `event_id` where `level == "ERROR"`.',
      'Keep a `seen` set of cursors and break when `not next_cursor` or `next_cursor in seen` to prevent infinite loops.',
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    mockApiSpec: {
      baseUrl: 'http://mockapi.local',
      routes: [
        {
          path: '/events',
          method: 'GET',
          paginationType: 'cursor',
          pageSize: 2,
          envelopeKey: 'items',
          filterFields: ['service'],
          items: [
            { event_id: 'evt-1', service: 'auth', level: 'ERROR' },
            { event_id: 'evt-2', service: 'auth', level: 'INFO' },
            { event_id: 'evt-3', service: 'auth', level: 'ERROR' },
            { event_id: 'evt-4', service: 'auth', level: 'WARN' },
            { event_id: 'evt-5', service: 'auth', level: 'ERROR' },
            { event_id: 'evt-6', service: 'billing', level: 'INFO' },
          ],
        },
      ],
    },
    visibleTestCases: [
      {
        id: 1,
        input: { base_url: 'http://mockapi.local', service: 'auth' },
        expected: ['evt-1', 'evt-3', 'evt-5'],
      },
      {
        id: 2,
        input: { base_url: 'http://mockapi.local', service: 'billing' },
        expected: [],
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: { base_url: 'http://mockapi.local', service: 'search' },
        expected: [],
      },
      {
        id: 102,
        input: { base_url: 'http://mockapi.local', service: 'ingest' },
        mockApiSpec: {
          baseUrl: 'http://mockapi.local',
          routes: [
            {
              path: '/events',
              method: 'GET',
              paginationType: 'cursor',
              pageSize: 1,
              envelopeKey: 'items',
              filterFields: ['service'],
              items: [
                { event_id: 'e-10', service: 'ingest', level: 'ERROR' },
                { event_id: 'e-11', service: 'ingest', level: 'ERROR' },
              ],
            },
          ],
        },
        expected: ['e-10', 'e-11'],
      },
    ],
  },
  {
    id: 'be-cur-2',
    arena: 'backend',
    topicId: 'rest-cursor-filtering',
    title: '8. Top Articles by Comments (Deterministic Tie-Break)',
    difficulty: 'Medium',
    certTracks: ['rest-api-intermediate', 'problem-solving', 'swe'],
    executionMode: 'rest_client',
    functionName: 'top_articles',
    description: `Implement \`top_articles(base_url: str, limit: int) -> list[str]\` over a cursor-paginated articles feed.

### API Contract
- **Endpoint:** \`GET /articles?cursor=<token>\`
- **Response (\`200 OK\`):**
\`\`\`json
{
  "items": [
    { "title": "AsyncIO Internals", "story_title": null, "num_comments": 42 }
  ],
  "next_cursor": "c2"
}
\`\`\`

### Rules
1. Determine an article's name as \`title\` if non-null and non-empty; otherwise \`story_title\` if non-null and non-empty; otherwise **skip** the article.
2. Treat \`num_comments: null\` as \`0\`.
3. Sort articles by **descending \`num_comments\`**, breaking ties by **ascending alphabetical \`name\`**.
4. Return the top \`limit\` article names (\`[]\` if \`limit <= 0\`).`,
    starterCode: `import requests

def top_articles(base_url: str, limit: int) -> list[str]:
    pass
`,
    referenceSolution: `import requests

def top_articles(base_url: str, limit: int) -> list[str]:
    if limit <= 0:
        return []
    url = f"{base_url.rstrip('/')}/articles"
    articles: list[tuple[int, str]] = []
    cursor: str | None = None
    seen: set[str] = set()
    with requests.Session() as session:
        while True:
            params = {"cursor": cursor} if cursor else {}
            resp = session.get(url, params=params, timeout=5.0)
            resp.raise_for_status()
            payload = resp.json()
            for item in payload.get("items", []):
                name = item.get("title") or item.get("story_title")
                if not name:
                    continue
                comments = int(item.get("num_comments") or 0)
                articles.append((comments, name))
            nxt = payload.get("next_cursor")
            if not nxt or nxt in seen:
                break
            seen.add(nxt)
            cursor = nxt
    articles.sort(key=lambda x: (-x[0], x[1]))
    return [name for _, name in articles[:limit]]
`,
    hints: [
      'Check how an article title is resolved: `title` takes priority, falling back to `story_title`, and skipping if both are null/empty.',
      'Traverse all cursor pages (using `seen` for cycle safety) and coerce `num_comments` with `int(item.get("num_comments") or 0)`.',
      'Return `[]` if `limit <= 0`, and sort with `key=lambda x: (-x[0], x[1])` so comment ties break alphabetically A-to-Z.',
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    mockApiSpec: {
      baseUrl: 'http://mockapi.local',
      routes: [
        {
          path: '/articles',
          method: 'GET',
          paginationType: 'cursor',
          pageSize: 2,
          envelopeKey: 'items',
          items: [
            { title: 'Zeta', story_title: null, num_comments: 50 },
            { title: null, story_title: 'Alpha', num_comments: 50 },
            { title: null, story_title: null, num_comments: 999 },
            { title: 'Beta', story_title: null, num_comments: 80 },
            { title: '', story_title: 'Gamma', num_comments: null },
          ],
        },
      ],
    },
    visibleTestCases: [
      {
        id: 1,
        input: { base_url: 'http://mockapi.local', limit: 3 },
        expected: ['Beta', 'Alpha', 'Zeta'],
      },
      {
        id: 2,
        input: { base_url: 'http://mockapi.local', limit: 0 },
        expected: [],
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: { base_url: 'http://mockapi.local', limit: 10 },
        expected: ['Beta', 'Alpha', 'Zeta', 'Gamma'],
      },
      {
        id: 102,
        input: { base_url: 'http://mockapi.local', limit: 2 },
        mockApiSpec: {
          baseUrl: 'http://mockapi.local',
          routes: [
            {
              path: '/articles',
              method: 'GET',
              paginationType: 'cursor',
              pageSize: 3,
              envelopeKey: 'items',
              items: [
                { title: null, story_title: '', num_comments: 10 },
                { title: 'Delta', story_title: null, num_comments: 10 },
                { title: 'Echo', story_title: null, num_comments: 10 },
              ],
            },
          ],
        },
        expected: ['Delta', 'Echo'],
      },
    ],
  },
  {
    id: 'be-cur-3',
    arena: 'backend',
    topicId: 'rest-cursor-filtering',
    title: '9. Cursor Aggregation & Top-N Spenders',
    difficulty: 'Hard',
    certTracks: ['rest-api-intermediate', 'problem-solving', 'swe'],
    executionMode: 'rest_client',
    functionName: 'top_spenders_by_category',
    description: `Implement \`top_spenders_by_category(base_url: str, category: str, top_n: int) -> list[dict]\`.

### API Contract
- **Endpoint:** \`GET /transactions?cursor=<token>\`
- **Item Shape:** \`{"tx_id": str, "user_id": str, "category": str, "amount": float, "status": str}\`

### Requirements
1. Consume all cursor pages of \`/transactions\`.
2. Keep only transactions with \`status == "completed"\` and matching \`category\`.
3. Aggregate per \`user_id\`: \`total_spent\` (rounded to 2 decimals) and \`tx_count\`.
4. Sort by \`(-total_spent, user_id)\` and return the top \`top_n\` records as \`[{"user_id": ..., "total_spent": ..., "tx_count": ...}]\`.`,
    starterCode: `import requests

def top_spenders_by_category(base_url: str, category: str, top_n: int) -> list[dict]:
    pass
`,
    referenceSolution: `from collections import defaultdict
import requests

def top_spenders_by_category(base_url: str, category: str, top_n: int) -> list[dict]:
    if top_n <= 0:
        return []
    url = f"{base_url.rstrip('/')}/transactions"
    totals: defaultdict[str, float] = defaultdict(float)
    counts: defaultdict[str, int] = defaultdict(int)
    cursor: str | None = None
    seen: set[str] = set()
    with requests.Session() as session:
        while True:
            params = {"cursor": cursor} if cursor else {}
            resp = session.get(url, params=params, timeout=5.0)
            resp.raise_for_status()
            payload = resp.json()
            for tx in payload.get("items", []):
                if tx.get("status") == "completed" and tx.get("category") == category:
                    uid = tx["user_id"]
                    totals[uid] += float(tx["amount"])
                    counts[uid] += 1
            nxt = payload.get("next_cursor")
            if not nxt or nxt in seen:
                break
            seen.add(nxt)
            cursor = nxt
    rows = [
        {"user_id": uid, "total_spent": round(total, 2), "tx_count": counts[uid]}
        for uid, total in totals.items()
    ]
    rows.sort(key=lambda r: (-r["total_spent"], r["user_id"]))
    return rows[:top_n]
`,
    hints: [
      'What happens if `top_n <= 0` or if a user only has `"refunded"` transactions in the target category?',
      'Stream all cursor pages (with a `seen` cursor guard), filtering strictly on `status == "completed"` and `category == category`.',
      'Accumulate `totals[uid]` and `counts[uid]`, round `total_spent` to 2 decimals, sort by `(-r["total_spent"], r["user_id"])`, and slice `[:top_n]`.',
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    mockApiSpec: {
      baseUrl: 'http://mockapi.local',
      routes: [
        {
          path: '/transactions',
          method: 'GET',
          paginationType: 'cursor',
          pageSize: 2,
          envelopeKey: 'items',
          items: [
            { tx_id: 't1', user_id: 'u2', category: 'cloud', amount: 50.0, status: 'completed' },
            { tx_id: 't2', user_id: 'u1', category: 'cloud', amount: 30.0, status: 'completed' },
            { tx_id: 't3', user_id: 'u1', category: 'cloud', amount: 20.0, status: 'completed' },
            { tx_id: 't4', user_id: 'u3', category: 'cloud', amount: 90.0, status: 'refunded' },
            { tx_id: 't5', user_id: 'u4', category: 'cloud', amount: 75.25, status: 'completed' },
            { tx_id: 't6', user_id: 'u4', category: 'hardware', amount: 200.0, status: 'completed' },
          ],
        },
      ],
    },
    visibleTestCases: [
      {
        id: 1,
        input: { base_url: 'http://mockapi.local', category: 'cloud', top_n: 3 },
        expected: [
          { user_id: 'u4', total_spent: 75.25, tx_count: 1 },
          { user_id: 'u1', total_spent: 50.0, tx_count: 2 },
          { user_id: 'u2', total_spent: 50.0, tx_count: 1 },
        ],
      },
      {
        id: 2,
        input: { base_url: 'http://mockapi.local', category: 'cloud', top_n: 0 },
        expected: [],
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: { base_url: 'http://mockapi.local', category: 'travel', top_n: 5 },
        expected: [],
      },
      {
        id: 102,
        input: { base_url: 'http://mockapi.local', category: 'hardware', top_n: 1 },
        expected: [{ user_id: 'u4', total_spent: 200.0, tx_count: 1 }],
      },
    ],
  },

  // =========================================================================
  // MODULE 4: rest-resilient-etl (Pillar A: rest_client)
  // =========================================================================
  {
    id: 'be-etl-1',
    arena: 'backend',
    topicId: 'rest-resilient-etl',
    title: '10. Multi-Endpoint Users + Orders Left Join',
    difficulty: 'Medium',
    certTracks: ['rest-api-intermediate', 'swe'],
    executionMode: 'rest_client',
    functionName: 'build_customer_spend_report',
    description: `Implement \`build_customer_spend_report(base_url: str) -> list[dict]\` by joining two paginated REST endpoints in memory (no \`N+1\` calls).

### API Contract
1. \`GET /users?page=<n>\` (page-paginated \`data[]\`): \`{"id": int, "name": str, "tier": str}\`
2. \`GET /orders?cursor=<token>\` (cursor-paginated \`items[]\`): \`{"order_id": int, "user_id": int|null, "amount": float, "paid": bool}\`

### Requirements
1. Fetch all pages of \`/users\` and all cursor pages of \`/orders\`.
2. Perform a **Left Join** anchored on \`/users\`: include users with \`0\` paid orders (\`order_count: 0, total_paid: 0.0\`).
3. Only count orders where \`paid is True\` and \`user_id\` matches an existing user (ignore orphan/null \`user_id\`s).
4. Return records sorted by \`user_id\` ascending:
   \`{"user_id": int, "name": str, "tier": str, "order_count": int, "total_paid": float}\` (\`total_paid\` rounded to 2 decimals).`,
    starterCode: `import requests

def build_customer_spend_report(base_url: str) -> list[dict]:
    pass
`,
    referenceSolution: `from collections import defaultdict
import requests

def build_customer_spend_report(base_url: str) -> list[dict]:
    base = base_url.rstrip("/")
    users: dict[int, dict] = {}
    counts: defaultdict[int, int] = defaultdict(int)
    totals: defaultdict[int, float] = defaultdict(float)

    with requests.Session() as session:
        r1 = session.get(f"{base}/users", params={"page": 1}, timeout=5.0)
        r1.raise_for_status()
        p1 = r1.json()
        total_pages = int(p1.get("total_pages", 0) or 0)
        if total_pages > 0:
            for u in p1.get("data", []):
                users[u["id"]] = u
            for page in range(2, total_pages + 1):
                rp = session.get(f"{base}/users", params={"page": page}, timeout=5.0)
                rp.raise_for_status()
                for u in rp.json().get("data", []):
                    users[u["id"]] = u

        cursor: str | None = None
        seen: set[str] = set()
        while True:
            params = {"cursor": cursor} if cursor else {}
            ro = session.get(f"{base}/orders", params=params, timeout=5.0)
            ro.raise_for_status()
            po = ro.json()
            for order in po.get("items", []):
                uid = order.get("user_id")
                if order.get("paid") is True and uid in users:
                    counts[uid] += 1
                    totals[uid] += float(order["amount"])
            nxt = po.get("next_cursor")
            if not nxt or nxt in seen:
                break
            seen.add(nxt)
            cursor = nxt

    return [
        {
            "user_id": uid,
            "name": u["name"],
            "tier": u["tier"],
            "order_count": counts[uid],
            "total_paid": round(totals[uid], 2),
        }
        for uid, u in sorted(users.items(), key=lambda kv: kv[0])
    ]
`,
    hints: [
      'Why should you load all `/users` into a hash map first rather than calling `/users/{id}` inside the `/orders` loop?',
      'Fetch all pages of `/users` into `users_by_id = {u["id"]: u ...}`, then traverse all cursor pages of `/orders`.',
      'Check both `order.get("paid") is True` and `uid in users_by_id` to ignore unpaid and orphan orders, then emit every user sorted by `user_id`.',
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    mockApiSpec: {
      baseUrl: 'http://mockapi.local',
      routes: [
        {
          path: '/users',
          method: 'GET',
          paginationType: 'page',
          pageSize: 2,
          envelopeKey: 'data',
          items: [
            { id: 2, name: 'Bob', tier: 'pro' },
            { id: 1, name: 'Ana', tier: 'free' },
            { id: 3, name: 'Eva', tier: 'pro' },
          ],
        },
        {
          path: '/orders',
          method: 'GET',
          paginationType: 'cursor',
          pageSize: 2,
          envelopeKey: 'items',
          items: [
            { order_id: 101, user_id: 1, amount: 25.5, paid: true },
            { order_id: 102, user_id: 1, amount: 14.5, paid: true },
            { order_id: 103, user_id: 2, amount: 99.0, paid: false },
            { order_id: 104, user_id: null, amount: 50.0, paid: true },
            { order_id: 105, user_id: 999, amount: 75.0, paid: true },
          ],
        },
      ],
    },
    visibleTestCases: [
      {
        id: 1,
        input: { base_url: 'http://mockapi.local' },
        expected: [
          { user_id: 1, name: 'Ana', tier: 'free', order_count: 2, total_paid: 40.0 },
          { user_id: 2, name: 'Bob', tier: 'pro', order_count: 0, total_paid: 0.0 },
          { user_id: 3, name: 'Eva', tier: 'pro', order_count: 0, total_paid: 0.0 },
        ],
      },
      {
        id: 2,
        input: { base_url: 'http://mockapi.local' },
        mockApiSpec: {
          baseUrl: 'http://mockapi.local',
          routes: [
            { path: '/users', method: 'GET', paginationType: 'page', pageSize: 2, envelopeKey: 'data', items: [{ id: 10, name: 'Mia', tier: 'enterprise' }] },
            { path: '/orders', method: 'GET', paginationType: 'cursor', pageSize: 2, envelopeKey: 'items', items: [] },
          ],
        },
        expected: [
          { user_id: 10, name: 'Mia', tier: 'enterprise', order_count: 0, total_paid: 0.0 },
        ],
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: { base_url: 'http://mockapi.local' },
        mockApiSpec: {
          baseUrl: 'http://mockapi.local',
          routes: [
            { path: '/users', method: 'GET', paginationType: 'page', pageSize: 2, envelopeKey: 'data', items: [] },
            { path: '/orders', method: 'GET', paginationType: 'cursor', pageSize: 2, envelopeKey: 'items', items: [{ order_id: 1, user_id: 1, amount: 10.0, paid: true }] },
          ],
        },
        expected: [],
      },
      {
        id: 102,
        input: { base_url: 'http://mockapi.local' },
        mockApiSpec: {
          baseUrl: 'http://mockapi.local',
          routes: [
            { path: '/users', method: 'GET', paginationType: 'page', pageSize: 1, envelopeKey: 'data', items: [{ id: 5, name: 'Leo', tier: 'free' }, { id: 2, name: 'Zoe', tier: 'pro' }] },
            { path: '/orders', method: 'GET', paginationType: 'cursor', pageSize: 1, envelopeKey: 'items', items: [{ order_id: 1, user_id: 5, amount: 0.1, paid: true }, { order_id: 2, user_id: 5, amount: 0.2, paid: true }] },
          ],
        },
        expected: [
          { user_id: 2, name: 'Zoe', tier: 'pro', order_count: 0, total_paid: 0.0 },
          { user_id: 5, name: 'Leo', tier: 'free', order_count: 2, total_paid: 0.3 },
        ],
      },
    ],
  },
  {
    id: 'be-etl-2',
    arena: 'backend',
    topicId: 'rest-resilient-etl',
    title: '11. Resilient Client with 429 Retry-After & 503 Backoff',
    difficulty: 'Medium',
    certTracks: ['rest-api-intermediate', 'swe'],
    executionMode: 'rest_client',
    functionName: 'fetch_metrics_with_retry',
    description: `Implement \`fetch_metrics_with_retry(base_url: str, max_retries: int) -> list[dict]\` against an unreliable paginated endpoint.

### API Contract
- **Endpoint:** \`GET /metrics?page=<n>\` (page-paginated \`data[]\`)
- May respond with \`429 Too Many Requests\` (with \`Retry-After\` header) or \`503 Service Unavailable\` before succeeding with \`200 OK\`.

### Requirements
1. Retry transient statuses \`{429, 500, 502, 503, 504}\` up to \`max_retries\` times per request.
2. On \`429\`, respect the \`Retry-After\` header if present (convert to \`float\` seconds).
3. Fail fast on non-retryable \`4xx\` errors via \`raise_for_status()\`.
4. Return all \`data\` items across all pages sorted by \`metric_id\` ascending.`,
    starterCode: `import time
import requests

def fetch_metrics_with_retry(base_url: str, max_retries: int) -> list[dict]:
    pass
`,
    referenceSolution: `import time
import requests

RETRYABLE = {429, 500, 502, 503, 504}

def _get_with_retry(session: requests.Session, url: str, params: dict, max_retries: int) -> dict:
    for attempt in range(max_retries + 1):
        resp = session.get(url, params=params, timeout=5.0)
        if resp.status_code == 200:
            return resp.json()
        if resp.status_code not in RETRYABLE:
            resp.raise_for_status()
        if attempt == max_retries:
            raise RuntimeError(f"Exhausted retries with status {resp.status_code}")
        retry_after = resp.headers.get("Retry-After")
        delay = float(retry_after) if retry_after is not None else 0.005 * (2 ** attempt)
        if delay > 0:
            time.sleep(min(delay, 0.05))
    raise RuntimeError("Unreachable")

def fetch_metrics_with_retry(base_url: str, max_retries: int) -> list[dict]:
    url = f"{base_url.rstrip('/')}/metrics"
    items: list[dict] = []
    with requests.Session() as session:
        first = _get_with_retry(session, url, {"page": 1}, max_retries)
        total_pages = int(first.get("total_pages", 0) or 0)
        if total_pages <= 0:
            return []
        items.extend(first.get("data", []))
        for page in range(2, total_pages + 1):
            payload = _get_with_retry(session, url, {"page": page}, max_retries)
            items.extend(payload.get("data", []))
    items.sort(key=lambda m: m["metric_id"])
    return items
`,
    hints: [
      'Which HTTP status codes are transient (`429`, `500`, `502`, `503`, `504`) vs non-retryable client errors (`400`, `401`, `404`)?',
      'Encapsulate retry logic in a helper `_get_with_retry(session, url, params, max_retries)` executing `range(max_retries + 1)` total attempts.',
      'Check `resp.headers.get("Retry-After")` on `429`/`503`, sleep if positive, fail fast via `raise_for_status()` on `4xx`, and sort final items by `metric_id`.',
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    mockApiSpec: {
      baseUrl: 'http://mockapi.local',
      routes: [
        {
          path: '/metrics',
          method: 'GET',
          paginationType: 'page',
          pageSize: 2,
          envelopeKey: 'data',
          statusSequence: [429, 503, 200],
          retryAfter: 0,
          items: [
            { metric_id: 3, name: 'p99_ms', value: 42 },
            { metric_id: 1, name: 'rps', value: 1200 },
            { metric_id: 2, name: 'err_pct', value: 0.1 },
          ],
        },
      ],
    },
    visibleTestCases: [
      {
        id: 1,
        input: { base_url: 'http://mockapi.local', max_retries: 3 },
        expected: [
          { metric_id: 1, name: 'rps', value: 1200 },
          { metric_id: 2, name: 'err_pct', value: 0.1 },
          { metric_id: 3, name: 'p99_ms', value: 42 },
        ],
      },
      {
        id: 2,
        input: { base_url: 'http://mockapi.local', max_retries: 1 },
        mockApiSpec: {
          baseUrl: 'http://mockapi.local',
          routes: [
            {
              path: '/metrics',
              method: 'GET',
              paginationType: 'page',
              pageSize: 5,
              envelopeKey: 'data',
              statusSequence: [503, 200],
              items: [{ metric_id: 7, name: 'uptime_pct', value: 99.99 }],
            },
          ],
        },
        expected: [
          { metric_id: 7, name: 'uptime_pct', value: 99.99 },
        ],
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: { base_url: 'http://mockapi.local', max_retries: 2 },
        mockApiSpec: {
          baseUrl: 'http://mockapi.local',
          routes: [
            {
              path: '/metrics',
              method: 'GET',
              paginationType: 'page',
              pageSize: 1,
              envelopeKey: 'data',
              statusSequence: [429, 200, 503, 200],
              retryAfter: 0,
              items: [
                { metric_id: 20, name: 'mem_mb', value: 128 },
                { metric_id: 10, name: 'cpu_pct', value: 35 },
              ],
            },
          ],
        },
        expected: [
          { metric_id: 10, name: 'cpu_pct', value: 35 },
          { metric_id: 20, name: 'mem_mb', value: 128 },
        ],
      },
      {
        id: 102,
        input: { base_url: 'http://mockapi.local', max_retries: 2 },
        mockApiSpec: {
          baseUrl: 'http://mockapi.local',
          routes: [
            {
              path: '/metrics',
              method: 'GET',
              paginationType: 'page',
              pageSize: 2,
              envelopeKey: 'data',
              statusSequence: [200],
              items: [],
            },
          ],
        },
        expected: [],
      },
    ],
  },
  {
    id: 'be-etl-3',
    arena: 'backend',
    topicId: 'rest-resilient-etl',
    title: '12. Nested JSON Flattening & Resilient Multi-Resource ETL',
    difficulty: 'Hard',
    certTracks: ['rest-api-intermediate', 'swe'],
    executionMode: 'rest_client',
    functionName: 'etl_shipments_summary',
    description: `Implement \`etl_shipments_summary(base_url: str, region: str) -> list[dict]\` combining resilient retries, multi-endpoint join, and nested JSON flattening.

### API Contract
1. \`GET /warehouses\` (may emit \`503\` transiently) returns \`{"warehouses": [{"id": "w1", "region": "us-east", "location": {"city": "NYC"}}]}\`
2. \`GET /shipments?cursor=<token>\` (may emit \`429\` transiently) returns cursor-paginated \`items[]\`:
   \`{"shipment_id": "s1", "warehouse_id": "w1", "payload": {"weight_kg": 12.5, "items": [{"sku": "A", "qty": 3}]}}\`

### Requirements
1. Retry \`429\` / \`503\` responses up to 3 times per request.
2. Keep only shipments belonging to warehouses in \`region\`.
3. Safely flatten \`city = (wh.get("location") or {}).get("city", "")\` and compute \`total_units = sum(int(i.get("qty", 0)) for i in (payload.get("items") or []))\`.
4. Return records sorted by \`shipment_id\` ascending:
   \`{"shipment_id": str, "city": str, "weight_kg": float, "total_units": int}\`.`,
    starterCode: `import time
import requests

def etl_shipments_summary(base_url: str, region: str) -> list[dict]:
    pass
`,
    referenceSolution: `import time
import requests

RETRYABLE = {429, 500, 502, 503, 504}

def _resilient_get(session: requests.Session, url: str, params: dict | None = None, max_retries: int = 3) -> dict:
    for attempt in range(max_retries + 1):
        resp = session.get(url, params=params, timeout=5.0)
        if resp.status_code == 200:
            return resp.json()
        if resp.status_code not in RETRYABLE or attempt == max_retries:
            resp.raise_for_status()
        retry_after = resp.headers.get("Retry-After")
        delay = float(retry_after) if retry_after is not None else 0.0
        if delay > 0:
            time.sleep(min(delay, 0.05))
    raise RuntimeError("Unreachable")

def etl_shipments_summary(base_url: str, region: str) -> list[dict]:
    base = base_url.rstrip("/")
    with requests.Session() as session:
        wh_payload = _resilient_get(session, f"{base}/warehouses")
        wh_by_id = {
            w["id"]: w
            for w in wh_payload.get("warehouses", [])
            if w.get("region") == region
        }
        out: list[dict] = []
        cursor: str | None = None
        seen: set[str] = set()
        while True:
            params = {"cursor": cursor} if cursor else {}
            sh_payload = _resilient_get(session, f"{base}/shipments", params=params)
            for s in sh_payload.get("items", []):
                wh = wh_by_id.get(s.get("warehouse_id"))
                if not wh:
                    continue
                city = (wh.get("location") or {}).get("city", "")
                p = s.get("payload") or {}
                items = p.get("items") or []
                total_units = sum(int(item.get("qty", 0)) for item in items)
                out.append({
                    "shipment_id": s["shipment_id"],
                    "city": city,
                    "weight_kg": float(p.get("weight_kg", 0.0)),
                    "total_units": total_units,
                })
            nxt = sh_payload.get("next_cursor")
            if not nxt or nxt in seen:
                break
            seen.add(nxt)
            cursor = nxt
    out.sort(key=lambda r: r["shipment_id"])
    return out
`,
    hints: [
      'Why does `wh.get("location", {}).get("city")` fail if JSON explicitly sets `"location": null`?',
      'Index filtered warehouses (`w.get("region") == region`) by `id` using a resilient GET helper (`429`/`503` retries) before streaming `/shipments`.',
      'Use `(wh.get("location") or {}).get("city", "")` and `(p.get("items") or [])`, then sort output records by `shipment_id`.',
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    mockApiSpec: {
      baseUrl: 'http://mockapi.local',
      routes: [
        {
          path: '/warehouses',
          method: 'GET',
          paginationType: 'none',
          envelopeKey: 'warehouses',
          statusSequence: [503, 200],
          items: [
            { id: 'w1', region: 'us-east', location: { city: 'NYC' } },
            { id: 'w2', region: 'us-east', location: null },
            { id: 'w3', region: 'eu-west', location: { city: 'Dublin' } },
          ],
        },
        {
          path: '/shipments',
          method: 'GET',
          paginationType: 'cursor',
          pageSize: 2,
          envelopeKey: 'items',
          statusSequence: [429, 200],
          retryAfter: 0,
          items: [
            { shipment_id: 's2', warehouse_id: 'w1', payload: { weight_kg: 10.5, items: [{ sku: 'A', qty: 2 }, { sku: 'B', qty: 3 }] } },
            { shipment_id: 's1', warehouse_id: 'w2', payload: { weight_kg: 4.0, items: [] } },
            { shipment_id: 's3', warehouse_id: 'w3', payload: { weight_kg: 9.0, items: [{ sku: 'C', qty: 1 }] } },
          ],
        },
      ],
    },
    visibleTestCases: [
      {
        id: 1,
        input: { base_url: 'http://mockapi.local', region: 'us-east' },
        expected: [
          { shipment_id: 's1', city: '', weight_kg: 4.0, total_units: 0 },
          { shipment_id: 's2', city: 'NYC', weight_kg: 10.5, total_units: 5 },
        ],
      },
      {
        id: 2,
        input: { base_url: 'http://mockapi.local', region: 'eu-west' },
        expected: [
          { shipment_id: 's3', city: 'Dublin', weight_kg: 9.0, total_units: 1 },
        ],
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: { base_url: 'http://mockapi.local', region: 'eu-west' },
        expected: [{ shipment_id: 's3', city: 'Dublin', weight_kg: 9.0, total_units: 1 }],
      },
      {
        id: 102,
        input: { base_url: 'http://mockapi.local', region: 'ap-south' },
        expected: [],
      },
    ],
  },

  // =========================================================================
  // MODULE 5: fastapi-routing-params (Pillar B: fastapi_app)
  // =========================================================================
  {
    id: 'be-rt-1',
    arena: 'backend',
    topicId: 'fastapi-routing-params',
    title: '13. Static vs Dynamic Route Precedence',
    difficulty: 'Easy',
    certTracks: ['rest-api-intermediate', 'swe'],
    executionMode: 'fastapi_app',
    functionName: 'app',
    description: `Build a FastAPI \`app\` with proper static-before-dynamic route precedence and path validation:

1. \`GET /users/me\` returns \`200 OK\` with \`{"user_id": "me", "role": "current"}\`.
2. \`GET /users/{user_id}\` accepts \`user_id: int = Path(..., ge=1)\` and returns \`200 OK\` with \`{"user_id": user_id, "role": "member"}\`.
3. Non-integer or \`< 1\` values for \`user_id\` must automatically return \`422\`.`,
    starterCode: `from fastapi import FastAPI, Path

app = FastAPI()

# Define GET /users/me before GET /users/{user_id}
`,
    referenceSolution: `from fastapi import FastAPI, Path

app = FastAPI()

@app.get("/users/me")
def get_me() -> dict[str, str]:
    return {"user_id": "me", "role": "current"}

@app.get("/users/{user_id}")
def get_user(user_id: int = Path(..., ge=1)) -> dict[str, int | str]:
    return {"user_id": user_id, "role": "member"}
`,
    hints: [
      'Remember Starlette evaluates registered routes top-to-bottom—what happens if `/users/{user_id}` is declared before `/users/me`?',
      'Register `@app.get("/users/me")` FIRST, followed by `@app.get("/users/{user_id}")`.',
      'Annotate `user_id: int = Path(..., ge=1)` so `/users/0` and `/users/abc` automatically emit `422` with `detail`.',
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        steps: [
          { method: 'GET', path: '/users/me', expectedStatus: 200, expectedJson: { user_id: 'me', role: 'current' } },
          { method: 'GET', path: '/users/42', expectedStatus: 200, expectedJson: { user_id: 42, role: 'member' } },
        ],
      },
      {
        id: 2,
        steps: [
          { method: 'GET', path: '/users/0', expectedStatus: 422, expectedKeys: ['detail'] },
        ],
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        steps: [
          { method: 'GET', path: '/users/abc', expectedStatus: 422, expectedKeys: ['detail'] },
          { method: 'GET', path: '/users/1', expectedStatus: 200, expectedJson: { user_id: 1, role: 'member' } },
        ],
      },
      {
        id: 102,
        steps: [
          { method: 'GET', path: '/users/-5', expectedStatus: 422, expectedKeys: ['detail'] },
          { method: 'GET', path: '/users/999', expectedStatus: 200, expectedJson: { user_id: 999, role: 'member' } },
        ],
      },
    ],
  },
  {
    id: 'be-rt-2',
    arena: 'backend',
    topicId: 'fastapi-routing-params',
    title: '14. Query Constraints & Optional Filtering',
    difficulty: 'Easy',
    certTracks: ['rest-api-intermediate', 'swe'],
    executionMode: 'fastapi_app',
    functionName: 'app',
    description: `Given the \`ITEMS\` catalog in starter code, implement \`GET /items\` with validated query parameters:

- \`category: str | None = Query(default=None)\`
- \`min_price: float = Query(default=0.0, ge=0.0)\`
- \`limit: int = Query(default=10, ge=1, le=50)\`

Filter items matching \`category\` (when provided) and \`price >= min_price\`, slice to \`[:limit]\`, and return \`{"count": len(result), "items": result}\`.`,
    starterCode: `from fastapi import FastAPI, Query

app = FastAPI()

ITEMS = [
    {"id": 1, "name": "Laptop", "category": "tech", "price": 1200.0},
    {"id": 2, "name": "Mouse", "category": "tech", "price": 35.0},
    {"id": 3, "name": "Desk", "category": "office", "price": 450.0},
    {"id": 4, "name": "Monitor", "category": "tech", "price": 300.0},
]

# Implement GET /items
`,
    referenceSolution: `from fastapi import FastAPI, Query

app = FastAPI()

ITEMS = [
    {"id": 1, "name": "Laptop", "category": "tech", "price": 1200.0},
    {"id": 2, "name": "Mouse", "category": "tech", "price": 35.0},
    {"id": 3, "name": "Desk", "category": "office", "price": 450.0},
    {"id": 4, "name": "Monitor", "category": "tech", "price": 300.0},
]

@app.get("/items")
def list_items(
    category: str | None = Query(default=None),
    min_price: float = Query(default=0.0, ge=0.0),
    limit: int = Query(default=10, ge=1, le=50),
) -> dict[str, object]:
    filtered = [
        item for item in ITEMS
        if (category is None or item["category"] == category)
        and item["price"] >= min_price
    ]
    sliced = filtered[:limit]
    return {"count": len(sliced), "items": sliced}
`,
    hints: [
      'How do you declare optional vs bounded query parameters so out-of-range values return `422` automatically?',
      'Use `Query(default=..., ge=..., le=...)` on `category`, `min_price`, and `limit` so FastAPI validates bounds.',
      'Filter `ITEMS` by `category` (when not `None`) and `price >= min_price` BEFORE slicing `[:limit]`, then return `count` and `items`.',
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        steps: [
          {
            method: 'GET',
            path: '/items',
            params: { category: 'tech', min_price: 100 },
            expectedStatus: 200,
            expectedJson: {
              count: 2,
              items: [
                { id: 1, name: 'Laptop', category: 'tech', price: 1200.0 },
                { id: 4, name: 'Monitor', category: 'tech', price: 300.0 },
              ],
            },
          },
        ],
      },
      {
        id: 2,
        steps: [
          { method: 'GET', path: '/items', params: { limit: 100 }, expectedStatus: 422, expectedKeys: ['detail'] },
        ],
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        steps: [
          { method: 'GET', path: '/items', params: { min_price: -5 }, expectedStatus: 422, expectedKeys: ['detail'] },
          {
            method: 'GET',
            path: '/items',
            params: { limit: 1 },
            expectedStatus: 200,
            expectedJson: { count: 1, items: [{ id: 1, name: 'Laptop', category: 'tech', price: 1200.0 }] },
          },
        ],
      },
      {
        id: 102,
        steps: [
          { method: 'GET', path: '/items', params: { limit: 0 }, expectedStatus: 422, expectedKeys: ['detail'] },
          {
            method: 'GET',
            path: '/items',
            params: { category: 'office' },
            expectedStatus: 200,
            expectedJson: { count: 1, items: [{ id: 3, name: 'Desk', category: 'office', price: 450.0 }] },
          },
        ],
      },
    ],
  },
  {
    id: 'be-rt-3',
    arena: 'backend',
    topicId: 'fastapi-routing-params',
    title: '15. Enum Constraints & Multi-Segment Path Converters',
    difficulty: 'Medium',
    certTracks: ['rest-api-intermediate', 'swe'],
    executionMode: 'fastapi_app',
    functionName: 'app',
    description: `Implement two routes in \`app\`:

1. \`GET /deployments/{env}/services\`:
   - \`env: EnvEnum\` where \`EnvEnum\` allows \`"dev"\`, \`"staging"\`, \`"prod"\` (invalid \`env\` yields \`422\`).
   - Optional \`active: bool | None = Query(default=None)\`.
   - Filter \`SERVICES\` by \`env.value\` (and \`active\` if not \`None\`), returning \`{"env": env.value, "services": [s["name"] for s in matches]}\`.
2. \`GET /files/{file_path:path}\`:
   - Captures nested paths like \`a/b/c.txt\` and returns \`{"path": file_path, "depth": <number of non-empty segments>}\`.`,
    starterCode: `from enum import Enum
from fastapi import FastAPI, Query

app = FastAPI()

SERVICES = [
    {"name": "auth-api", "env": "prod", "active": True},
    {"name": "ml-worker", "env": "prod", "active": False},
    {"name": "etl-sync", "env": "staging", "active": True},
]

# Define EnvEnum and both routes
`,
    referenceSolution: `from enum import Enum
from fastapi import FastAPI, Query

app = FastAPI()

SERVICES = [
    {"name": "auth-api", "env": "prod", "active": True},
    {"name": "ml-worker", "env": "prod", "active": False},
    {"name": "etl-sync", "env": "staging", "active": True},
]

class EnvEnum(str, Enum):
    DEV = "dev"
    STAGING = "staging"
    PROD = "prod"

@app.get("/deployments/{env}/services")
def get_deployments(env: EnvEnum, active: bool | None = Query(default=None)) -> dict[str, object]:
    matches = [
        s["name"]
        for s in SERVICES
        if s["env"] == env.value and (active is None or s["active"] is active)
    ]
    return {"env": env.value, "services": matches}

@app.get("/files/{file_path:path}")
def inspect_file(file_path: str) -> dict[str, object]:
    segments = [seg for seg in file_path.split("/") if seg]
    return {"path": file_path, "depth": len(segments)}
`,
    hints: [
      'How do you constrain a path segment to an allowlist of strings (`dev`, `staging`, `prod`) using FastAPI + Pydantic?',
      'Inherit `class EnvEnum(str, Enum)` so invalid environments return `422` and valid ones expose `.value`.',
      'Use Starlette\'s `:path` converter (`{file_path:path}`) so nested slashes do not 404, and filter empty segments before counting depth.',
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        steps: [
          {
            method: 'GET',
            path: '/deployments/prod/services',
            params: { active: 'true' },
            expectedStatus: 200,
            expectedJson: { env: 'prod', services: ['auth-api'] },
          },
          {
            method: 'GET',
            path: '/files/data/bronze/events.parquet',
            expectedStatus: 200,
            expectedJson: { path: 'data/bronze/events.parquet', depth: 3 },
          },
        ],
      },
      {
        id: 2,
        steps: [
          { method: 'GET', path: '/deployments/qa/services', expectedStatus: 422, expectedKeys: ['detail'] },
          {
            method: 'GET',
            path: '/deployments/staging/services',
            expectedStatus: 200,
            expectedJson: { env: 'staging', services: ['etl-sync'] },
          },
        ],
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        steps: [
          { method: 'GET', path: '/deployments/sandbox/services', expectedStatus: 422, expectedKeys: ['detail'] },
          {
            method: 'GET',
            path: '/deployments/dev/services',
            expectedStatus: 200,
            expectedJson: { env: 'dev', services: [] },
          },
        ],
      },
      {
        id: 102,
        steps: [
          {
            method: 'GET',
            path: '/deployments/prod/services',
            params: { active: 'false' },
            expectedStatus: 200,
            expectedJson: { env: 'prod', services: ['ml-worker'] },
          },
          {
            method: 'GET',
            path: '/files/single.csv',
            expectedStatus: 200,
            expectedJson: { path: 'single.csv', depth: 1 },
          },
        ],
      },
    ],
  },

  // =========================================================================
  // MODULE 6: fastapi-pydantic-validation (Pillar B: fastapi_app)
  // =========================================================================
  {
    id: 'be-pyd-1',
    arena: 'backend',
    topicId: 'fastapi-pydantic-validation',
    title: '16. Pydantic v2 BaseModel & Strict Field Constraints',
    difficulty: 'Easy',
    certTracks: ['python-basic', 'rest-api-intermediate', 'swe'],
    executionMode: 'fastapi_app',
    functionName: 'app',
    description: `Build \`POST /products\` returning \`201 Created\` using a Pydantic v2 \`ProductIn\` schema:

- Configure \`model_config = ConfigDict(extra="forbid")\` so unknown fields return \`422\`.
- \`sku: str = Field(min_length=3, max_length=20, pattern=r"^[A-Z0-9-]+$")\`
- \`price: float = Field(gt=0)\`
- \`stock: int = Field(default=0, ge=0)\`

Return \`{"sku": product.sku, "price": product.price, "stock": product.stock, "in_stock": product.stock > 0}\`.`,
    starterCode: `from fastapi import FastAPI, status
from pydantic import BaseModel, ConfigDict, Field

app = FastAPI()

# Define ProductIn and POST /products
`,
    referenceSolution: `from fastapi import FastAPI, status
from pydantic import BaseModel, ConfigDict, Field

app = FastAPI()

class ProductIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    sku: str = Field(min_length=3, max_length=20, pattern=r"^[A-Z0-9-]+$")
    price: float = Field(gt=0)
    stock: int = Field(default=0, ge=0)

@app.post("/products", status_code=status.HTTP_201_CREATED)
def create_product(product: ProductIn) -> dict[str, object]:
    return {
        "sku": product.sku,
        "price": product.price,
        "stock": product.stock,
        "in_stock": product.stock > 0,
    }
`,
    hints: [
      'By default Pydantic ignores extra JSON keys—how do you reject unknown fields with `422` in Pydantic v2?',
      'Set `model_config = ConfigDict(extra="forbid")` on `ProductIn` and apply `Field(...)` bounds (`min_length`, `max_length`, `pattern`, `gt`, `ge`).',
      'Pass `status_code=201` on `@app.post("/products", ...)` and compute `"in_stock": product.stock > 0`.',
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        steps: [
          {
            method: 'POST',
            path: '/products',
            json: { sku: 'SKU-101', price: 29.99, stock: 5 },
            expectedStatus: 201,
            expectedJson: { sku: 'SKU-101', price: 29.99, stock: 5, in_stock: true },
          },
          {
            method: 'POST',
            path: '/products',
            json: { sku: 'ab', price: 10 },
            expectedStatus: 422,
            expectedKeys: ['detail'],
          },
        ],
      },
      {
        id: 2,
        steps: [
          {
            method: 'POST',
            path: '/products',
            json: { sku: 'SKU-103', price: 15.0 },
            expectedStatus: 201,
            expectedJson: { sku: 'SKU-103', price: 15.0, stock: 0, in_stock: false },
          },
          {
            method: 'POST',
            path: '/products',
            json: { sku: 'bad_sku!', price: 15.0 },
            expectedStatus: 422,
            expectedKeys: ['detail'],
          },
        ],
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        steps: [
          { method: 'POST', path: '/products', json: { sku: 'SKU-102', price: 0 }, expectedStatus: 422, expectedKeys: ['detail'] },
          { method: 'POST', path: '/products', json: { sku: 'SKU-102', price: 10, extra_field: 1 }, expectedStatus: 422, expectedKeys: ['detail'] },
        ],
      },
      {
        id: 102,
        steps: [
          { method: 'POST', path: '/products', json: { sku: 'SKU-104', price: 12.5, stock: -1 }, expectedStatus: 422, expectedKeys: ['detail'] },
          {
            method: 'POST',
            path: '/products',
            json: { sku: 'ABC-999', price: 0.01, stock: 1 },
            expectedStatus: 201,
            expectedJson: { sku: 'ABC-999', price: 0.01, stock: 1, in_stock: true },
          },
        ],
      },
    ],
  },
  {
    id: 'be-pyd-2',
    arena: 'backend',
    topicId: 'fastapi-pydantic-validation',
    title: '17. Nested Schemas & @field_validator Normalization',
    difficulty: 'Medium',
    certTracks: ['python-basic', 'rest-api-intermediate', 'swe'],
    executionMode: 'fastapi_app',
    functionName: 'app',
    description: `Implement \`POST /customers\` returning \`201 Created\` with nested Pydantic v2 models:

1. \`Address\`: \`city: str = Field(min_length=1)\`, \`postal_code: str = Field(min_length=3)\`.
2. \`CustomerIn\`:
   - \`name: str = Field(min_length=1)\`
   - \`email: str\` — \`@field_validator("email")\` must strip whitespace, lowercase, and raise \`ValueError\` if \`"@"\` is missing or domain lacks \`"."\`.
   - \`tags: list[str] = Field(default_factory=list)\` — \`@field_validator("tags")\` must strip each tag, drop empty strings, and deduplicate while preserving order.
   - \`address: Address\`

Return \`customer.model_dump()\`.`,
    starterCode: `from fastapi import FastAPI, status
from pydantic import BaseModel, Field, field_validator

app = FastAPI()

# Define Address, CustomerIn, and POST /customers
`,
    referenceSolution: `from fastapi import FastAPI, status
from pydantic import BaseModel, Field, field_validator

app = FastAPI()

class Address(BaseModel):
    city: str = Field(min_length=1)
    postal_code: str = Field(min_length=3)

class CustomerIn(BaseModel):
    name: str = Field(min_length=1)
    email: str
    tags: list[str] = Field(default_factory=list)
    address: Address

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if "@" not in cleaned:
            raise ValueError("Invalid email")
        _, domain = cleaned.split("@", 1)
        if "." not in domain or not cleaned.split("@", 1)[0]:
            raise ValueError("Invalid email domain")
        return cleaned

    @field_validator("tags")
    @classmethod
    def clean_tags(cls, values: list[str]) -> list[str]:
        seen: set[str] = set()
        out: list[str] = []
        for tag in values:
            t = tag.strip()
            if t and t not in seen:
                seen.add(t)
                out.append(t)
        return out

@app.post("/customers", status_code=status.HTTP_201_CREATED)
def create_customer(customer: CustomerIn) -> dict[str, object]:
    return customer.model_dump()
`,
    hints: [
      'Why should `tags` use `Field(default_factory=list)` rather than a mutable `= []` default?',
      'In Pydantic v2, stack `@field_validator(...)` above `@classmethod` and raise `ValueError` on invalid emails so FastAPI emits `422`.',
      'Strip each tag, drop empty strings, deduplicate while preserving order, and return `customer.model_dump()` with `status_code=201`.',
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        steps: [
          {
            method: 'POST',
            path: '/customers',
            json: {
              name: 'Alice',
              email: '  Alice@Example.COM  ',
              tags: [' vip ', '', 'vip', 'data'],
              address: { city: 'San Salvador', postal_code: '1101' },
            },
            expectedStatus: 201,
            expectedJson: {
              name: 'Alice',
              email: 'alice@example.com',
              tags: ['vip', 'data'],
              address: { city: 'San Salvador', postal_code: '1101' },
            },
          },
        ],
      },
      {
        id: 2,
        steps: [
          {
            method: 'POST',
            path: '/customers',
            json: {
              name: 'Carlos',
              email: 'carlos@data.io',
              address: { city: 'Santa Tecla', postal_code: '1501' },
            },
            expectedStatus: 201,
            expectedJson: {
              name: 'Carlos',
              email: 'carlos@data.io',
              tags: [],
              address: { city: 'Santa Tecla', postal_code: '1501' },
            },
          },
        ],
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        steps: [
          {
            method: 'POST',
            path: '/customers',
            json: { name: 'Bob', email: 'bad-email', address: { city: 'NYC', postal_code: '10001' } },
            expectedStatus: 422,
            expectedKeys: ['detail'],
          },
          {
            method: 'POST',
            path: '/customers',
            json: { name: 'Bob', email: 'bob@co.io', address: { city: '', postal_code: '10001' } },
            expectedStatus: 422,
            expectedKeys: ['detail'],
          },
        ],
      },
      {
        id: 102,
        steps: [
          {
            method: 'POST',
            path: '/customers',
            json: { name: 'Bob', email: '@nodomain.com', address: { city: 'NYC', postal_code: '10001' } },
            expectedStatus: 422,
            expectedKeys: ['detail'],
          },
          {
            method: 'POST',
            path: '/customers',
            json: { name: 'Bob', email: 'bob@nodot', address: { city: 'NYC', postal_code: '10001' } },
            expectedStatus: 422,
            expectedKeys: ['detail'],
          },
        ],
      },
    ],
  },
  {
    id: 'be-pyd-3',
    arena: 'backend',
    topicId: 'fastapi-pydantic-validation',
    title: '18. Cross-Field @model_validator Invariants',
    difficulty: 'Medium',
    certTracks: ['python-basic', 'rest-api-intermediate', 'swe'],
    executionMode: 'fastapi_app',
    functionName: 'app',
    description: `Build \`POST /bookings\` returning \`201 Created\` with cross-field invariants via \`@model_validator(mode="after")\`:

- \`room_id: str = Field(min_length=1)\`
- \`start_day: int = Field(ge=1, le=365)\`
- \`end_day: int = Field(ge=1, le=365)\`
- \`guests: int = Field(ge=1, le=10)\`
- \`vip_code: str | None = None\`

### Cross-Field Rules
1. \`end_day\` MUST be strictly greater than \`start_day\`.
2. If \`guests > 4\`, \`vip_code\` MUST be a non-empty string after stripping whitespace.

Return \`{"room_id": b.room_id, "nights": b.end_day - b.start_day, "guests": b.guests, "vip": bool(b.vip_code and b.vip_code.strip())}\`.`,
    starterCode: `from fastapi import FastAPI, status
from pydantic import BaseModel, Field, model_validator

app = FastAPI()

# Define BookingIn and POST /bookings
`,
    referenceSolution: `from fastapi import FastAPI, status
from pydantic import BaseModel, Field, model_validator

app = FastAPI()

class BookingIn(BaseModel):
    room_id: str = Field(min_length=1)
    start_day: int = Field(ge=1, le=365)
    end_day: int = Field(ge=1, le=365)
    guests: int = Field(ge=1, le=10)
    vip_code: str | None = None

    @model_validator(mode="after")
    def validate_booking(self) -> "BookingIn":
        if self.end_day <= self.start_day:
            raise ValueError("end_day must be > start_day")
        if self.guests > 4 and not (self.vip_code and self.vip_code.strip()):
            raise ValueError("vip_code required for > 4 guests")
        return self

@app.post("/bookings", status_code=status.HTTP_201_CREATED)
def create_booking(booking: BookingIn) -> dict[str, object]:
    return {
        "room_id": booking.room_id,
        "nights": booking.end_day - booking.start_day,
        "guests": booking.guests,
        "vip": bool(booking.vip_code and booking.vip_code.strip()),
    }
`,
    hints: [
      'Why cannot `@field_validator` alone verify `end_day > start_day` or `guests > 4` requiring `vip_code` reliably?',
      'Define `@model_validator(mode="after")` as an instance method taking `self` and returning `self` after checking cross-field invariants.',
      'Raise `ValueError(...)` when `end_day <= start_day` or when `guests > 4` with blank/missing `vip_code`, and return `nights = end_day - start_day`.',
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        steps: [
          {
            method: 'POST',
            path: '/bookings',
            json: { room_id: 'R-10', start_day: 10, end_day: 14, guests: 2 },
            expectedStatus: 201,
            expectedJson: { room_id: 'R-10', nights: 4, guests: 2, vip: false },
          },
          {
            method: 'POST',
            path: '/bookings',
            json: { room_id: 'R-10', start_day: 15, end_day: 15, guests: 2 },
            expectedStatus: 422,
            expectedKeys: ['detail'],
          },
        ],
      },
      {
        id: 2,
        steps: [
          {
            method: 'POST',
            path: '/bookings',
            json: { room_id: 'R-20', start_day: 1, end_day: 3, guests: 6, vip_code: 'VIP-99' },
            expectedStatus: 201,
            expectedJson: { room_id: 'R-20', nights: 2, guests: 6, vip: true },
          },
        ],
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        steps: [
          {
            method: 'POST',
            path: '/bookings',
            json: { room_id: 'R-20', start_day: 1, end_day: 3, guests: 6 },
            expectedStatus: 422,
            expectedKeys: ['detail'],
          },
          {
            method: 'POST',
            path: '/bookings',
            json: { room_id: 'R-20', start_day: 1, end_day: 3, guests: 6, vip_code: '   ' },
            expectedStatus: 422,
            expectedKeys: ['detail'],
          },
        ],
      },
      {
        id: 102,
        steps: [
          {
            method: 'POST',
            path: '/bookings',
            json: { room_id: 'R-30', start_day: 20, end_day: 10, guests: 1 },
            expectedStatus: 422,
            expectedKeys: ['detail'],
          },
          {
            method: 'POST',
            path: '/bookings',
            json: { room_id: 'R-30', start_day: 10, end_day: 11, guests: 4 },
            expectedStatus: 201,
            expectedJson: { room_id: 'R-30', nights: 1, guests: 4, vip: false },
          },
        ],
      },
    ],
  },

  // =========================================================================
  // MODULE 7: fastapi-responses-errors (Pillar B: fastapi_app)
  // =========================================================================
  {
    id: 'be-err-1',
    arena: 'backend',
    topicId: 'fastapi-responses-errors',
    title: '19. Stripping Secrets with response_model',
    difficulty: 'Easy',
    certTracks: ['rest-api-intermediate', 'swe'],
    executionMode: 'fastapi_app',
    functionName: 'app',
    description: `Given \`USERS_DB\` containing sensitive internal fields (\`hashed_password\`, \`api_secret\`), define a \`UserPublic\` Pydantic model exposing ONLY \`id: int\`, \`username: str\`, \`email: str\`, \`is_active: bool\`.

1. \`GET /users\` with \`response_model=list[UserPublic]\` returns all users sorted by \`id\` ascending, with all secret fields stripped.
2. \`GET /users/{user_id}\` with \`response_model=UserPublic\` returns the public user or raises \`HTTPException(status_code=404, detail="User not found")\`.`,
    starterCode: `from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

app = FastAPI()

USERS_DB = {
    1: {"id": 1, "username": "diego", "email": "diego@coe.dev", "is_active": True, "hashed_password": "pbkdf2$123", "api_secret": "sk_live_abc"},
    2: {"id": 2, "username": "ana", "email": "ana@coe.dev", "is_active": False, "hashed_password": "pbkdf2$456", "api_secret": "sk_live_xyz"},
}

# Define UserPublic and routes with response_model
`,
    referenceSolution: `from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

app = FastAPI()

USERS_DB = {
    1: {"id": 1, "username": "diego", "email": "diego@coe.dev", "is_active": True, "hashed_password": "pbkdf2$123", "api_secret": "sk_live_abc"},
    2: {"id": 2, "username": "ana", "email": "ana@coe.dev", "is_active": False, "hashed_password": "pbkdf2$456", "api_secret": "sk_live_xyz"},
}

class UserPublic(BaseModel):
    id: int
    username: str
    email: str
    is_active: bool

@app.get("/users", response_model=list[UserPublic])
def list_users() -> list[dict[str, object]]:
    return [USERS_DB[k] for k in sorted(USERS_DB)]

@app.get("/users/{user_id}", response_model=UserPublic)
def get_user(user_id: int) -> dict[str, object]:
    user = USERS_DB.get(user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    return user
`,
    hints: [
      'Why does returning raw dicts from `USERS_DB` risk OWASP Excessive Data Exposure (`hashed_password`, `api_secret`)?',
      'Declare `class UserPublic(BaseModel)` with only the 4 safe fields and attach `response_model=UserPublic` / `list[UserPublic]` on the decorators.',
      'Sort `USERS_DB` keys in `/users`, and raise `HTTPException(status_code=404, detail="User not found")` when `user_id` is absent.',
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        steps: [
          {
            method: 'GET',
            path: '/users/1',
            expectedStatus: 200,
            expectedJson: { id: 1, username: 'diego', email: 'diego@coe.dev', is_active: true },
            forbiddenKeys: ['hashed_password', 'api_secret'],
          },
          {
            method: 'GET',
            path: '/users/999',
            expectedStatus: 404,
            expectedSubset: { detail: 'User not found' },
          },
        ],
      },
      {
        id: 2,
        steps: [
          {
            method: 'GET',
            path: '/users',
            expectedStatus: 200,
            expectedJson: [
              { id: 1, username: 'diego', email: 'diego@coe.dev', is_active: true },
              { id: 2, username: 'ana', email: 'ana@coe.dev', is_active: false },
            ],
            forbiddenKeys: ['hashed_password', 'api_secret'],
          },
        ],
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        steps: [
          {
            method: 'GET',
            path: '/users/2',
            expectedStatus: 200,
            expectedJson: { id: 2, username: 'ana', email: 'ana@coe.dev', is_active: false },
            forbiddenKeys: ['hashed_password', 'api_secret'],
          },
        ],
      },
      {
        id: 102,
        steps: [
          {
            method: 'GET',
            path: '/users/0',
            expectedStatus: 404,
            expectedSubset: { detail: 'User not found' },
          },
          {
            method: 'GET',
            path: '/users/1',
            expectedStatus: 200,
            expectedKeys: ['id', 'username', 'email', 'is_active'],
            forbiddenKeys: ['hashed_password', 'api_secret'],
          },
        ],
      },
    ],
  },
  {
    id: 'be-err-2',
    arena: 'backend',
    topicId: 'fastapi-responses-errors',
    title: '20. 201 Created, 204 No Content & 409 Conflict',
    difficulty: 'Medium',
    certTracks: ['rest-api-intermediate', 'swe'],
    executionMode: 'fastapi_app',
    functionName: 'app',
    description: `Build a stateful API key registry in \`app\`:

1. \`POST /keys\` accepting \`KeyIn(name: str = Field(min_length=1))\`:
   - If \`name\` already exists in registry, raise \`HTTPException(status_code=409, detail="Key already exists")\`.
   - Otherwise assign sequential integer \`id\` starting at \`1\`, store it, set response header \`Location: /keys/{id}\`, and return \`201 Created\` with \`{"id": id, "name": name}\`.
2. \`DELETE /keys/{key_id}\`:
   - If \`key_id\` does not exist, raise \`404\`.
   - Otherwise delete it and return \`204 No Content\` with an **empty body** (\`Response(status_code=204)\`).`,
    starterCode: `from fastapi import FastAPI, HTTPException, Response, status
from pydantic import BaseModel, Field

app = FastAPI()

# Implement POST /keys and DELETE /keys/{key_id}
`,
    referenceSolution: `from fastapi import FastAPI, HTTPException, Response, status
from pydantic import BaseModel, Field

app = FastAPI()

class KeyIn(BaseModel):
    name: str = Field(min_length=1)

KEYS_DB: dict[int, str] = {}
NEXT_ID = 1

@app.post("/keys", status_code=status.HTTP_201_CREATED)
def create_key(payload: KeyIn, response: Response) -> dict[str, object]:
    global NEXT_ID
    if payload.name in KEYS_DB.values():
        raise HTTPException(status_code=409, detail="Key already exists")
    key_id = NEXT_ID
    NEXT_ID += 1
    KEYS_DB[key_id] = payload.name
    response.headers["Location"] = f"/keys/{key_id}"
    return {"id": key_id, "name": payload.name}

@app.delete("/keys/{key_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_key(key_id: int) -> Response:
    if key_id not in KEYS_DB:
        raise HTTPException(status_code=404, detail="Key not found")
    del KEYS_DB[key_id]
    return Response(status_code=status.HTTP_204_NO_CONTENT)
`,
    hints: [
      'Check HTTP status semantics: duplicate key names conflict (`409`), missing keys on delete are not found (`404`), and successful deletes return `204` with NO body.',
      'Inject `response: Response` in `POST /keys` to set `response.headers["Location"] = f"/keys/{key_id}"` and return `201`.',
      'Return `Response(status_code=204)` from `DELETE /keys/{key_id}`—returning a dict on a `204` route crashes Starlette.',
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        steps: [
          {
            method: 'POST',
            path: '/keys',
            json: { name: 'ci-runner' },
            expectedStatus: 201,
            expectedJson: { id: 1, name: 'ci-runner' },
            expectedHeaders: { location: '/keys/1' },
          },
          {
            method: 'POST',
            path: '/keys',
            json: { name: 'ci-runner' },
            expectedStatus: 409,
            expectedSubset: { detail: 'Key already exists' },
          },
          {
            method: 'DELETE',
            path: '/keys/1',
            expectedStatus: 204,
          },
          {
            method: 'DELETE',
            path: '/keys/1',
            expectedStatus: 404,
            expectedKeys: ['detail'],
          },
        ],
      },
      {
        id: 2,
        steps: [
          { method: 'DELETE', path: '/keys/999', expectedStatus: 404, expectedKeys: ['detail'] },
          { method: 'POST', path: '/keys', json: { name: '' }, expectedStatus: 422, expectedKeys: ['detail'] },
        ],
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        steps: [
          { method: 'POST', path: '/keys', json: { name: 'prod' }, expectedStatus: 201, expectedJson: { id: 1, name: 'prod' }, expectedHeaders: { location: '/keys/1' } },
          { method: 'DELETE', path: '/keys/1', expectedStatus: 204 },
          { method: 'POST', path: '/keys', json: { name: 'prod' }, expectedStatus: 201, expectedJson: { id: 2, name: 'prod' }, expectedHeaders: { location: '/keys/2' } },
        ],
      },
      {
        id: 102,
        steps: [
          { method: 'POST', path: '/keys', json: { name: 'staging' }, expectedStatus: 201, expectedJson: { id: 1, name: 'staging' }, expectedHeaders: { location: '/keys/1' } },
          { method: 'POST', path: '/keys', json: { name: 'staging' }, expectedStatus: 409, expectedSubset: { detail: 'Key already exists' } },
        ],
      },
    ],
  },
  {
    id: 'be-err-3',
    arena: 'backend',
    topicId: 'fastapi-responses-errors',
    title: '21. Custom Exception Handler & Uniform Error Envelope',
    difficulty: 'Hard',
    certTracks: ['rest-api-intermediate', 'swe'],
    executionMode: 'fastapi_app',
    functionName: 'app',
    description: `Implement domain exception handling in \`app\`:

1. Define \`class InsufficientFundsError(Exception)\` storing \`account_id\`, \`balance\`, \`requested\`.
2. Register \`@app.exception_handler(InsufficientFundsError)\` returning HTTP \`400\` with JSON:
   \`{"error_code": "INSUFFICIENT_FUNDS", "account_id": exc.account_id, "detail": "Insufficient balance"}\`.
3. Implement \`POST /accounts/{account_id}/withdraw\` accepting \`WithdrawIn(amount: float = Field(gt=0))\`:
   - If \`account_id\` not in \`ACCOUNTS\`, raise \`HTTPException(status_code=404, detail="Account not found")\`.
   - If \`payload.amount > ACCOUNTS[account_id]\`, raise \`InsufficientFundsError(...)\`.
   - Otherwise subtract \`payload.amount\` and return \`200\` with \`{"account_id": account_id, "balance": round(ACCOUNTS[account_id], 2)}\`.`,
    starterCode: `from fastapi import FastAPI, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

app = FastAPI()

ACCOUNTS = {"acc-1": 100.0, "acc-2": 25.0}

# Define InsufficientFundsError, exception handler, and withdraw route
`,
    referenceSolution: `from fastapi import FastAPI, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

app = FastAPI()

ACCOUNTS = {"acc-1": 100.0, "acc-2": 25.0}

class InsufficientFundsError(Exception):
    def __init__(self, account_id: str, balance: float, requested: float) -> None:
        self.account_id = account_id
        self.balance = balance
        self.requested = requested

@app.exception_handler(InsufficientFundsError)
def insufficient_funds_handler(_request, exc: InsufficientFundsError) -> JSONResponse:
    return JSONResponse(
        status_code=400,
        content={
            "error_code": "INSUFFICIENT_FUNDS",
            "account_id": exc.account_id,
            "detail": "Insufficient balance",
        },
    )

class WithdrawIn(BaseModel):
    amount: float = Field(gt=0)

@app.post("/accounts/{account_id}/withdraw")
def withdraw(account_id: str, payload: WithdrawIn) -> dict[str, object]:
    if account_id not in ACCOUNTS:
        raise HTTPException(status_code=404, detail="Account not found")
    bal = ACCOUNTS[account_id]
    if payload.amount > bal:
        raise InsufficientFundsError(account_id, bal, payload.amount)
    ACCOUNTS[account_id] = round(bal - payload.amount, 2)
    return {"account_id": account_id, "balance": ACCOUNTS[account_id]}
`,
    hints: [
      'Why separate domain exceptions (`InsufficientFundsError`) from HTTP transport mapping using `@app.exception_handler`?',
      'Register `@app.exception_handler(InsufficientFundsError)` returning `JSONResponse(status_code=400, content={...})` with the exact envelope.',
      'Validate `account_id in ACCOUNTS` (`404` via `HTTPException`) and `payload.amount > bal` (raise `InsufficientFundsError`) before mutating `ACCOUNTS`.',
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        steps: [
          {
            method: 'POST',
            path: '/accounts/acc-1/withdraw',
            json: { amount: 40.0 },
            expectedStatus: 200,
            expectedJson: { account_id: 'acc-1', balance: 60.0 },
          },
          {
            method: 'POST',
            path: '/accounts/acc-1/withdraw',
            json: { amount: 80.0 },
            expectedStatus: 400,
            expectedJson: { error_code: 'INSUFFICIENT_FUNDS', account_id: 'acc-1', detail: 'Insufficient balance' },
          },
        ],
      },
      {
        id: 2,
        steps: [
          {
            method: 'POST',
            path: '/accounts/missing/withdraw',
            json: { amount: 10.0 },
            expectedStatus: 404,
            expectedSubset: { detail: 'Account not found' },
          },
        ],
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        steps: [
          { method: 'POST', path: '/accounts/acc-2/withdraw', json: { amount: -5.0 }, expectedStatus: 422, expectedKeys: ['detail'] },
          { method: 'POST', path: '/accounts/acc-2/withdraw', json: { amount: 25.0 }, expectedStatus: 200, expectedJson: { account_id: 'acc-2', balance: 0.0 } },
        ],
      },
      {
        id: 102,
        steps: [
          {
            method: 'POST',
            path: '/accounts/acc-2/withdraw',
            json: { amount: 30.0 },
            expectedStatus: 400,
            expectedJson: { error_code: 'INSUFFICIENT_FUNDS', account_id: 'acc-2', detail: 'Insufficient balance' },
          },
          {
            method: 'POST',
            path: '/accounts/acc-2/withdraw',
            json: { amount: 10.0 },
            expectedStatus: 200,
            expectedJson: { account_id: 'acc-2', balance: 15.0 },
          },
        ],
      },
    ],
  },

  // =========================================================================
  // MODULE 8: fastapi-deps-testing (Pillar B: fastapi_app)
  // =========================================================================
  {
    id: 'be-dep-1',
    arena: 'backend',
    topicId: 'fastapi-deps-testing',
    title: '22. Reusable Auth Dependency with Depends()',
    difficulty: 'Medium',
    certTracks: ['rest-api-intermediate', 'swe'],
    executionMode: 'fastapi_app',
    functionName: 'app',
    description: `Implement a reusable authentication dependency \`verify_api_token\` using \`Depends()\`:

- Valid tokens map: \`TOKENS = {"token-alpha": "alice", "token-beta": "bob"}\`
- Read header \`X-API-Token\` (\`Header(default=None, alias="X-API-Token")\`).
- If missing or invalid, raise \`HTTPException(status_code=401, detail="Invalid or missing token")\`.
- Otherwise return the username (\`"alice"\` or \`"bob"\`).

Protect both:
- \`GET /me\` -> \`{"user": user}\`
- \`GET /projects\` -> \`{"owner": user, "projects": ["ferrostats", "sql-arena"]}\``,
    starterCode: `from fastapi import Depends, FastAPI, Header, HTTPException

app = FastAPI()

TOKENS = {"token-alpha": "alice", "token-beta": "bob"}

# Implement verify_api_token and protected routes /me and /projects
`,
    referenceSolution: `from fastapi import Depends, FastAPI, Header, HTTPException

app = FastAPI()

TOKENS = {"token-alpha": "alice", "token-beta": "bob"}

def verify_api_token(x_api_token: str | None = Header(default=None, alias="X-API-Token")) -> str:
    if not x_api_token or x_api_token not in TOKENS:
        raise HTTPException(status_code=401, detail="Invalid or missing token")
    return TOKENS[x_api_token]

@app.get("/me")
def get_me(user: str = Depends(verify_api_token)) -> dict[str, str]:
    return {"user": user}

@app.get("/projects")
def get_projects(user: str = Depends(verify_api_token)) -> dict[str, object]:
    return {"owner": user, "projects": ["ferrostats", "sql-arena"]}
`,
    hints: [
      'What HTTP status does FastAPI emit for a missing required header if you omit `default=None` (`422` vs `401`)?',
      'Declare `x_api_token: str | None = Header(default=None, alias="X-API-Token")` and raise `HTTPException(status_code=401, detail="Invalid or missing token")` if invalid.',
      'Inject `user: str = Depends(verify_api_token)` into both `/me` and `/projects` so the DI graph enforces auth identically.',
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        steps: [
          { method: 'GET', path: '/me', expectedStatus: 401, expectedSubset: { detail: 'Invalid or missing token' } },
          {
            method: 'GET',
            path: '/me',
            headers: { 'X-API-Token': 'token-alpha' },
            expectedStatus: 200,
            expectedJson: { user: 'alice' },
          },
        ],
      },
      {
        id: 2,
        steps: [
          { method: 'GET', path: '/projects', expectedStatus: 401, expectedKeys: ['detail'] },
          {
            method: 'GET',
            path: '/projects',
            headers: { 'X-API-Token': 'token-alpha' },
            expectedStatus: 200,
            expectedJson: { owner: 'alice', projects: ['ferrostats', 'sql-arena'] },
          },
        ],
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        steps: [
          { method: 'GET', path: '/projects', headers: { 'X-API-Token': 'wrong' }, expectedStatus: 401, expectedSubset: { detail: 'Invalid or missing token' } },
          {
            method: 'GET',
            path: '/projects',
            headers: { 'X-API-Token': 'token-beta' },
            expectedStatus: 200,
            expectedJson: { owner: 'bob', projects: ['ferrostats', 'sql-arena'] },
          },
        ],
      },
      {
        id: 102,
        steps: [
          { method: 'GET', path: '/me', headers: { 'X-API-Token': '' }, expectedStatus: 401, expectedKeys: ['detail'] },
          {
            method: 'GET',
            path: '/me',
            headers: { 'X-API-Token': 'token-beta' },
            expectedStatus: 200,
            expectedJson: { user: 'bob' },
          },
        ],
      },
    ],
  },
  {
    id: 'be-dep-2',
    arena: 'backend',
    topicId: 'fastapi-deps-testing',
    title: '23. Composable Pagination Dependency',
    difficulty: 'Medium',
    certTracks: ['rest-api-intermediate', 'swe'],
    executionMode: 'fastapi_app',
    functionName: 'app',
    description: `Implement a reusable \`get_pagination\` dependency and wire it to \`GET /tasks\`:

1. \`get_pagination(page: int = Query(default=1, ge=1), per_page: int = Query(default=5, ge=1, le=20))\` returns \`{"page": page, "per_page": per_page, "offset": (page - 1) * per_page}\`.
2. \`GET /tasks\` uses \`p: dict[str, int] = Depends(get_pagination)\` over \`TASKS\` (12 items with \`id: 1..12\`), returning:
   \`{"page": p["page"], "per_page": p["per_page"], "total": len(TASKS), "total_pages": math.ceil(len(TASKS) / p["per_page"]), "data": slice}\`.`,
    starterCode: `import math
from fastapi import Depends, FastAPI, Query

app = FastAPI()

TASKS = [{"id": i, "title": f"Task {i}"} for i in range(1, 13)]

# Implement get_pagination dependency and GET /tasks
`,
    referenceSolution: `import math
from fastapi import Depends, FastAPI, Query

app = FastAPI()

TASKS = [{"id": i, "title": f"Task {i}"} for i in range(1, 13)]

def get_pagination(
    page: int = Query(default=1, ge=1),
    per_page: int = Query(default=5, ge=1, le=20),
) -> dict[str, int]:
    return {"page": page, "per_page": per_page, "offset": (page - 1) * per_page}

@app.get("/tasks")
def list_tasks(p: dict[str, int] = Depends(get_pagination)) -> dict[str, object]:
    offset = p["offset"]
    per_page = p["per_page"]
    total = len(TASKS)
    total_pages = math.ceil(total / per_page) if total else 0
    return {
        "page": p["page"],
        "per_page": per_page,
        "total": total,
        "total_pages": total_pages,
        "data": TASKS[offset : offset + per_page],
    }
`,
    hints: [
      'Does FastAPI inspect `Query(...)` bounds declared inside a `Depends()` function just like route parameters?',
      'Define `get_pagination(page: int = Query(default=1, ge=1), per_page: int = Query(default=5, ge=1, le=20))` returning `page`, `per_page`, and `offset`.',
      'Slice `TASKS[offset : offset + per_page]` and compute `total_pages = math.ceil(len(TASKS) / per_page)`.',
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        steps: [
          {
            method: 'GET',
            path: '/tasks',
            params: { page: 3, per_page: 5 },
            expectedStatus: 200,
            expectedJson: {
              page: 3,
              per_page: 5,
              total: 12,
              total_pages: 3,
              data: [
                { id: 11, title: 'Task 11' },
                { id: 12, title: 'Task 12' },
              ],
            },
          },
        ],
      },
      {
        id: 2,
        steps: [
          {
            method: 'GET',
            path: '/tasks',
            expectedStatus: 200,
            expectedJson: {
              page: 1,
              per_page: 5,
              total: 12,
              total_pages: 3,
              data: [
                { id: 1, title: 'Task 1' },
                { id: 2, title: 'Task 2' },
                { id: 3, title: 'Task 3' },
                { id: 4, title: 'Task 4' },
                { id: 5, title: 'Task 5' },
              ],
            },
          },
        ],
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        steps: [
          { method: 'GET', path: '/tasks', params: { page: 0 }, expectedStatus: 422, expectedKeys: ['detail'] },
          { method: 'GET', path: '/tasks', params: { per_page: 25 }, expectedStatus: 422, expectedKeys: ['detail'] },
          {
            method: 'GET',
            path: '/tasks',
            params: { page: 2, per_page: 5 },
            expectedStatus: 200,
            expectedSubset: { page: 2, per_page: 5, total: 12, total_pages: 3 },
          },
        ],
      },
      {
        id: 102,
        steps: [
          {
            method: 'GET',
            path: '/tasks',
            params: { page: 4, per_page: 5 },
            expectedStatus: 200,
            expectedJson: { page: 4, per_page: 5, total: 12, total_pages: 3, data: [] },
          },
        ],
      },
    ],
  },
  {
    id: 'be-dep-3',
    arena: 'backend',
    topicId: 'fastapi-deps-testing',
    title: '24. Full Stateful CRUD Workflow with Partial PATCH',
    difficulty: 'Hard',
    certTracks: ['rest-api-intermediate', 'swe'],
    executionMode: 'fastapi_app',
    functionName: 'app',
    description: `Implement a complete stateful \`/todos\` API on \`app\`:

1. \`POST /todos\` (\`TodoCreate(title: str = Field(min_length=1), priority: int = Field(default=1, ge=1, le=5))\`)
   - Assigns sequential \`id\` starting at \`1\`, sets \`done = False\`, returns \`201 Created\` with \`{"id": ..., "title": ..., "priority": ..., "done": False}\`.
2. \`GET /todos/{todo_id}\` -> returns \`200\` with the todo or \`404\`.
3. \`PATCH /todos/{todo_id}\` (\`TodoPatch(title: str | None = Field(default=None, min_length=1), priority: int | None = Field(default=None, ge=1, le=5), done: bool | None = None)\`)
   - Updates **only fields present in the request body** (\`model_dump(exclude_unset=True)\`)! Returns \`200\` updated object or \`404\`.
4. \`DELETE /todos/{todo_id}\` -> deletes todo and returns \`204 No Content\` (empty body) or \`404\`.`,
    starterCode: `from fastapi import FastAPI, HTTPException, Response, status
from pydantic import BaseModel, Field

app = FastAPI()

# Implement TodoCreate, TodoPatch, and POST / GET / PATCH / DELETE /todos
`,
    referenceSolution: `from fastapi import FastAPI, HTTPException, Response, status
from pydantic import BaseModel, Field

app = FastAPI()

class TodoCreate(BaseModel):
    title: str = Field(min_length=1)
    priority: int = Field(default=1, ge=1, le=5)

class TodoPatch(BaseModel):
    title: str | None = Field(default=None, min_length=1)
    priority: int | None = Field(default=None, ge=1, le=5)
    done: bool | None = None

TODOS: dict[int, dict[str, object]] = {}
NEXT_TODO_ID = 1

@app.post("/todos", status_code=status.HTTP_201_CREATED)
def create_todo(payload: TodoCreate) -> dict[str, object]:
    global NEXT_TODO_ID
    tid = NEXT_TODO_ID
    NEXT_TODO_ID += 1
    todo = {"id": tid, "title": payload.title, "priority": payload.priority, "done": False}
    TODOS[tid] = todo
    return todo

@app.get("/todos/{todo_id}")
def get_todo(todo_id: int) -> dict[str, object]:
    if todo_id not in TODOS:
        raise HTTPException(status_code=404, detail="Todo not found")
    return TODOS[todo_id]

@app.patch("/todos/{todo_id}")
def patch_todo(todo_id: int, payload: TodoPatch) -> dict[str, object]:
    if todo_id not in TODOS:
        raise HTTPException(status_code=404, detail="Todo not found")
    updates = payload.model_dump(exclude_unset=True)
    TODOS[todo_id].update(updates)
    return TODOS[todo_id]

@app.delete("/todos/{todo_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_todo(todo_id: int) -> Response:
    if todo_id not in TODOS:
        raise HTTPException(status_code=404, detail="Todo not found")
    del TODOS[todo_id]
    return Response(status_code=status.HTTP_204_NO_CONTENT)
`,
    hints: [
      'In `PATCH /todos/{todo_id}`, what happens if a client sends `{"done": true}` and you apply `payload.model_dump()` without `exclude_unset=True`?',
      'Use `payload.model_dump(exclude_unset=True)` so omitted fields do not overwrite `title` or `priority` with `None`.',
      'Return `201` on `POST`, raise `HTTPException(status_code=404, detail=...)` when `todo_id` is missing, and return `Response(status_code=204)` on `DELETE`.',
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        steps: [
          {
            method: 'POST',
            path: '/todos',
            json: { title: 'Write ASGI guide', priority: 4 },
            expectedStatus: 201,
            expectedJson: { id: 1, title: 'Write ASGI guide', priority: 4, done: false },
          },
          {
            method: 'PATCH',
            path: '/todos/1',
            json: { done: true },
            expectedStatus: 200,
            expectedJson: { id: 1, title: 'Write ASGI guide', priority: 4, done: true },
          },
          {
            method: 'GET',
            path: '/todos/1',
            expectedStatus: 200,
            expectedJson: { id: 1, title: 'Write ASGI guide', priority: 4, done: true },
          },
          {
            method: 'DELETE',
            path: '/todos/1',
            expectedStatus: 204,
          },
          {
            method: 'GET',
            path: '/todos/1',
            expectedStatus: 404,
            expectedKeys: ['detail'],
          },
        ],
      },
      {
        id: 2,
        steps: [
          { method: 'GET', path: '/todos/99', expectedStatus: 404, expectedKeys: ['detail'] },
          { method: 'POST', path: '/todos', json: { title: 'Default prio' }, expectedStatus: 201, expectedJson: { id: 1, title: 'Default prio', priority: 1, done: false } },
        ],
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        steps: [
          { method: 'PATCH', path: '/todos/99', json: { done: true }, expectedStatus: 404, expectedKeys: ['detail'] },
          { method: 'DELETE', path: '/todos/99', expectedStatus: 404, expectedKeys: ['detail'] },
          { method: 'POST', path: '/todos', json: { title: '', priority: 3 }, expectedStatus: 422, expectedKeys: ['detail'] },
          { method: 'POST', path: '/todos', json: { title: 'Test isolation' }, expectedStatus: 201, expectedJson: { id: 1, title: 'Test isolation', priority: 1, done: false } },
        ],
      },
      {
        id: 102,
        steps: [
          { method: 'POST', path: '/todos', json: { title: 'T1', priority: 2 }, expectedStatus: 201, expectedJson: { id: 1, title: 'T1', priority: 2, done: false } },
          { method: 'PATCH', path: '/todos/1', json: { title: 'T1-v2' }, expectedStatus: 200, expectedJson: { id: 1, title: 'T1-v2', priority: 2, done: false } },
          { method: 'POST', path: '/todos', json: { title: 'T2', priority: 6 }, expectedStatus: 422, expectedKeys: ['detail'] },
        ],
      },
    ],
  },
];

function validateBuild() {
  if (topics.length !== 8) {
    throw new Error(`Expected 8 backend topics, got ${topics.length}`);
  }
  if (problems.length !== 24) {
    throw new Error(`Expected 24 backend problems, got ${problems.length}`);
  }
  const topicIds = new Set(topics.map((t) => t.id));
  for (let i = 0; i < topics.length; i++) {
    if (topics[i].order !== i + 1) {
      throw new Error(`Backend topic ${topics[i].id} expected order ${i + 1}, got ${topics[i].order}`);
    }
    if ((topics[i].guideMarkdown || '').length < 5500) {
      throw new Error(`Backend topic ${topics[i].id} guideMarkdown too short`);
    }
  }
  for (const p of problems) {
    if (!topicIds.has(p.topicId)) {
      throw new Error(`Problem ${p.id} references unknown topicId ${p.topicId}`);
    }
    if (!Array.isArray(p.hints) || p.hints.length < 3) {
      throw new Error(`Problem ${p.id} needs >=3 progressive Socratic hints`);
    }
    if ((p.visibleTestCases || []).length < 2 || (p.hiddenTestCases || []).length < 2) {
      throw new Error(`Problem ${p.id} needs >=2 visible and >=2 hidden test cases`);
    }
    if (p.executionMode === 'fastapi_app') {
      for (const tc of [...p.visibleTestCases, ...p.hiddenTestCases]) {
        for (const step of tc.steps || []) {
          const st = step.expectedStatus;
          if (typeof st === 'number' && st >= 400 && st < 500) {
            if (!step.expectedKeys && !step.expectedSubset && !step.expectedJson) {
              throw new Error(`Problem ${p.id} tc ${tc.id} 4xx step ${step.method} ${step.path} must assert body (expectedKeys/expectedSubset/expectedJson)`);
            }
          }
        }
      }
    }
  }
}

validateBuild();

fs.writeFileSync(
  path.join(__dirname, 'backend_topics.json'),
  JSON.stringify(topics, null, 2),
  'utf8'
);

fs.writeFileSync(
  path.join(__dirname, 'backend_problems.json'),
  JSON.stringify(problems, null, 2),
  'utf8'
);

console.log(`Generated ${topics.length} topics and ${problems.length} problems.`);
