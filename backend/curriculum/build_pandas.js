/**
 * Builder & validator for Pandas Arena curriculum:
 * - backend/curriculum/pandas_topics.json (8 Staff Data Engineer guides)
 * - backend/curriculum/pandas_problems.json (24 vectorized exercises)
 *
 * Run: node backend/curriculum/build_pandas.js
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const REQUIRED_HEADINGS = [
  "## 1. Fundamentos Teóricos y Equivalencia Relacional-Vectorizada",
  "## 2. Modelos Mentales Visuales en Diagramas ASCII / Unicode",
  "## 3. Comportamiento Interno en CPython, NumPy y PyArrow",
  "## 4. Patrones de Producción y Modismos Canónicos",
  "## 5. Antipatrones Reales de Producción y Escenarios de Falla",
  "## 6. Heurísticas Avanzadas para Entrevistas FAANG / HackerRank",
];

const TOPICS = [
  {
    id: "pandas-sql-mental-map",
    slug: "pandas-sql-mental-map",
    arena: "pandas",
    order: 1,
    title: "SQL-to-Pandas Pipeline & Arrow Dtypes",
    subtitle:
      "Mapeo de SELECT, WHERE, ORDER BY y LIMIT a proyección columnar, máscaras booleanas, sorting determinista y buffers PyArrow en Pandas 3.0.",
    certTracks: ["python-basic", "swe"],
    guideMarkdown: `# Módulo 01: SQL-to-Pandas Pipeline & Arrow Dtypes

Si dominas SQL en producción, ya conoces el **álgebra relacional** que gobierna cualquier transformación tabular. El error más común al retomar Pandas después de meses escribiendo SQL o PySpark es intentar pensar "fila por fila" como en Python imperativo. Un **Staff Data Engineer** traduce mentalmente cada cláusula declarativa del pipeline lógico SQL hacia operaciones **columnar-vectorizadas** ejecutadas en C/C++ sobre buffers contiguos de NumPy y PyArrow.

---

## 1. Fundamentos Teóricos y Equivalencia Relacional-Vectorizada

### Del Pipeline Lógico SQL a la Ejecución Eager en Pandas
En SQL (declarativo), el optimizador reordena el plan físico respetando el orden lógico:
\`FROM ➔ WHERE ➔ GROUP BY ➔ HAVING ➔ WINDOW ➔ SELECT ➔ DISTINCT ➔ ORDER BY ➔ LIMIT\`.

En Pandas (imperativo y *eager*), cada método materializa inmediatamente un nuevo resultado (o una vista Copy-on-Write en Pandas 3.0), por lo que **el orden en que encadenas tus métodos define tu complejidad en memoria y CPU**:

| Cláusula SQL | Equivalente Canónico en Pandas | Complejidad Típica |
| :--- | :--- | :--- |
| \`FROM t\` | \`df: pd.DataFrame\` | $O(1)$ referencia |
| \`WHERE cond\` | \`df.loc[mask]\` (evaluación booleana SIMD) | $O(N)$ |
| \`SELECT a, b AS x\` | \`df[["a", "b"]].rename(columns={"b": "x"})\` o \`.assign()\` | $O(1)$ CoW metadata |
| \`SELECT DISTINCT\` | \`df[cols].drop_duplicates()\` | $O(N)$ tabla hash |
| \`ORDER BY a DESC, b ASC\` | \`df.sort_values(["a", "b"], ascending=[False, True])\` | $O(N \\log N)$ Timsort/Quicksort |
| \`LIMIT k\` | \`.head(k)\` o \`.iloc[:k]\` | $O(1)$ slice |

### Lógica Trivalente (3VL), Arrow Memory Buffers y el Tipo \`str\` en Pandas 3.0
En SQL, \`NULL\` produce \`UNKNOWN\` en comparaciones (\`col = TRUE\` descarta \`NULL\` en \`WHERE\`). En Pandas coexisten dos modelos físicos de nulidad:
- **NumPy clásico (\`float64\`):** Usa el centinela IEEE-754 \`np.nan\`, donde \`np.nan == 10\` es \`False\`, pero obliga a convertir columnas \`int64\` con un solo nulo a \`float64\` (perdiendo exactitud en enteros $> 2^{53}$).
- **Nullable / Apache Arrow (\`Int64\`, \`boolean\`, \`Float64\`, \`int64[pyarrow]\`):** Almacenan los datos en un **buffer de valores contiguo** separado de un **validity bitmap** (1 bit por fila: \`1=válido, 0=nulo\`). Las operaciones booleanas siguen **lógica trivalente de Kleene (3VL)**: \`pd.NA & False == False\`, \`pd.NA | True == True\`, pero \`pd.NA == True\` produce **\`pd.NA\`** (\`UNKNOWN\`). Pasar una máscara con \`pd.NA\` a \`df.loc[mask]\` lanza \`ValueError: Cannot mask with non-boolean array containing NA / NaN values\`.
- **Regla de acero:** Convierte máscaras anulables a booleano estricto mediante \`.fillna(False)\` antes de indexar.

---

## 2. Modelos Mentales Visuales en Diagramas ASCII / Unicode

\`\`\`text
┌─────────────────────────────────────────────────────────────────────────────┐
│  TRADUCCIÓN DE PIPELINE: SQL DECLARATIVO  ──►  PANDAS METHOD CHAINING       │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│  SQL (Lógico):                         Pandas 3.0 (Eager + CoW):            │
│  ┌──────────────────────────┐          ┌──────────────────────────────────┐ │
│  │ FROM Customers           │   ───►   │ customers                        │ │
│  │ WHERE active = TRUE      │   ───►   │   .loc[lambda d: mask(d), cols]  │ │
│  │ SELECT id, name, ltv     │   ───►   │   (proyección antes de sort)     │ │
│  │ ORDER BY ltv DESC, id    │   ───►   │   .sort_values(["ltv","id"],...) │ │
│  │ LIMIT 5                  │   ───►   │   .head(5).reset_index(drop=True)│ │
│  └──────────────────────────┘          └──────────────────────────────────┘ │
│                                                                             │
│  DISPOSICIÓN EN MEMORIA (Columnar vs Row-Oriented):                         │
│  Row-Oriented (OLTP/Python list[dict]): [id1,name1,ltv1] [id2,name2,ltv2]   │
│  Columnar (Pandas / Arrow / Parquet):                                       │
│    col "id"  ──► [ int64 | int64 | int64 | ... ]  (bloque contiguo L1/L2)   │
│    col "ltv" ──► [ float64 | float64 | ... ]      (vectorización SIMD AVX2) │
└─────────────────────────────────────────────────────────────────────────────┘
\`\`\`

---

## 3. Comportamiento Interno en CPython, NumPy y PyArrow

1. **Alineación por Índice, Desempaquetado de Loops y SIMD:** Cuando ejecutas \`df["ltv"] >= 1000\`, CPython solo ejecuta un despacho de operador (\`__ge__\`). El bucle real sobre los $N$ elementos corre en C dentro de \`numpy\` o \`pyarrow\`, aprovechando **instrucciones vectoriales SIMD** (AVX2 procesa 4 \`float64\` de 64 bits por ciclo en registros YMM de 256 bits) y *hardware prefetching* sobre memoria contigua sin crear $N$ objetos \`PyFloatObject\` en el heap.
2. **Layout Físico Arrow vs NumPy:** En NumPy, los arrays son bloques planos con *strides* fijos (\`dtype=float64\` o \`int64\`). En **PyArrow (\`dtype_backend="pyarrow"\`)**, cada columna consta de buffers inmutables (validity bitmap + offsets buffer + data buffer) compatibles **zero-copy** con DuckDB, Polars y Parquet/IPC.
3. **Copy-on-Write (CoW) Obligatorio en Pandas 3.0:** A diferencia de Pandas 1.x/2.x, en **Pandas 3.0** CoW está siempre activo. Proyectar columnas (\`df[["a", "b"]]\`), hacer slicing o incluso llamar \`.copy()\` no duplica los buffers subyacentes; solo incrementa el conteo de referencias sobre los bloques del \`BlockManager\` en $O(1)$. Únicamente cuando mutas una columna derivada se copia perezosamente ese bloque específico (*lazy copy-on-write*).
4. **El Nuevo \`StringDtype\` en Pandas 3.0:** Las columnas de texto ya no usan \`object\` (punteros dispersos \`PyUnicodeObject*\`), sino el dtype nativo \`str\` respaldado por buffers contiguos (PyArrow cuando está disponible), reduciendo el uso de RAM entre un 50% y 75% y acelerando \`.str.strip()\` / \`.str.upper()\`.

---

## 4. Patrones de Producción y Modismos Canónicos

\`\`\`python
import pandas as pd

def select_top_active_customers(customers: pd.DataFrame, limit: int = 5) -> pd.DataFrame:
    cols = ["customer_id", "name", "ltv"]
    if customers.empty or limit <= 0:
        return pd.DataFrame(columns=cols)

    # 1. Filtrar primero para reducir cardinalidad antes del sort O(N log N)
    # 2. .eq(True).fillna(False) blinda contra booleanos anulables (3VL)
    active_mask = customers["is_active"].eq(True).fillna(False) & (customers["ltv"] >= 1000.0)

    return (
        customers.loc[active_mask, cols]
        .sort_values(by=["ltv", "customer_id"], ascending=[False, True], kind="mergesort")
        .head(limit)
        .reset_index(drop=True)
    )
\`\`\`

---

## 5. Antipatrones Reales de Producción y Escenarios de Falla

- **Antipatrón 1 — \`ORDER BY\` antes de \`WHERE\` / proyección:** Ordenar todo el DataFrame con 50 columnas antes de filtrar cuesta $O(N \\log N)$ sobre todos los datos en lugar de $O(K \\log K)$ sobre el subconjunto filtrado ($K \\ll N$).
- **Antipatrón 2 — \`inplace=True\` bajo CoW en Pandas 3.0:** En Pandas 3.0, \`df["col"].fillna(0, inplace=True)\` sobre una vista encadenada lanza \`ChainedAssignmentError\` o no muta el DataFrame padre. **Fix:** Reasignación explícita \`df["col"] = df["col"].fillna(0)\` o \`.assign()\`.
- **Antipatrón 3 — Olvidar \`reset_index(drop=True)\` tras filtrar/ordenar:** Conserva el índice original fragmentado, provocando alineaciones inesperadas o \`NaN\` al asignar series posteriormente.

---

## 6. Heurísticas Avanzadas para Entrevistas FAANG / HackerRank

1. **Orden de Desempate Determinista:** Todo \`sort_values\` tras una agregación o ranking debe incluir una clave primaria única como desempate (\`by=["revenue", "product_id"], ascending=[False, True]\`) para garantizar determinismo idéntico a \`ORDER BY\` estable.
2. **Guarda de DataFrame Vacío:** Al inicio de toda función de entrevista, valida \`if df.empty:\` y retorna \`pd.DataFrame(columns=expected_cols)\`. Muchas operaciones encadenadas pierden nombres de columnas o fallan en inferencia de tipos con 0 filas.
3. **Alineación \`na_position="last"\`:** Recuerda que en \`sort_values()\`, Pandas coloca \`NaN\` al final por defecto (a diferencia de MySQL \`ASC\`, que los coloca al inicio).`,
  },
  {
    id: "pandas-vectorized-filtering",
    slug: "pandas-vectorized-filtering",
    arena: "pandas",
    order: 2,
    title: "Vectorized Filtering, .loc[], .query() & np.select",
    subtitle:
      "Predicados compuestos bit-a-bit (&, |, ~), .isin(), .between() y reemplazo idiomático de CASE WHEN mediante np.where y np.select.",
    certTracks: ["python-basic", "swe"],
    guideMarkdown: `# Módulo 02: Vectorized Filtering, .loc[], .query() & np.select

En SQL escribes \`WHERE status IN ('A', 'B') AND amount BETWEEN 100 AND 500\` y \`CASE WHEN ... THEN ... ELSE ... END\` con naturalidad. En Pandas, un error sintáctico mínimo—como usar \`and\` en lugar de \`&\` u omitir paréntesis por precedencia de operadores en Python—rompe el pipeline entero con \`ValueError: The truth value of a Series is ambiguous\`.

---

## 1. Fundamentos Teóricos y Equivalencia Relacional-Vectorizada

### Operadores Lógicos de Python vs Operadores Bitwise Vectorizados
En Python, \`and\`, \`or\` y \`not\` invocan \`__bool__()\`, obligando a reducir una colección completa a un único escalar booleano. Las \`pd.Series\` prohíben esta ambigüedad y sobrecargan los operadores **bit-a-bit** (\`&\`, \`|\`, \`~\`) para ejecutar álgebra booleana **elemento a elemento**:

1. **Precedencia de Operadores en Python (Trampa Crítica):** \`&\` tiene **mayor precedencia** que \`==\`, \`<\` o \`>=\`. Por eso \`df["a"] > 1 & df["b"] < 5\` se parsea como \`df["a"] > (1 & df["b"]) < 5\`. **Regla absoluta:** envuelve siempre cada predicado individual entre paréntesis \`(cond1) & (cond2)\`.
2. **Equivalencia de \`CASE WHEN\`:**
   - Binario (\`IF(cond, a, b)\`): \`np.where(cond, a, b)\`.
   - Múltiples ramas evaluadas en orden de prioridad (\`CASE WHEN c1 THEN v1 WHEN c2 THEN v2 ELSE d END\`): \`np.select([c1, c2], [v1, v2], default=d)\`.

---

## 2. Modelos Mentales Visuales en Diagramas ASCII / Unicode

\`\`\`text
┌─────────────────────────────────────────────────────────────────────────────┐
│  ARQUITECTURA DE EVALUACIÓN: np.select (SQL CASE WHEN VECTORIZADO)          │
├─────────────────────────────────────────────────────────────────────────────┤
│  Vector Entrada (N filas):  [ cb: 4, util: 0.9 ] [ cb: 0, util: 0.9, bal: 2k]│
│                                     │                       │               │
│  cond[0]: cb>=3 | blocked   ──►   [True,                  False]            │
│  cond[1]: util>=0.85 & bal>1k ─►  [True,                  True ]            │
│  cond[2]: util>=0.50        ──►   [True,                  True ]            │
│                                     ▼                       ▼               │
│  Prioridad First-Match:         "CRITICAL"               "HIGH"             │
│  (np.select asigna la PRIMERA condición True; si ninguna ──► default="LOW") │
└─────────────────────────────────────────────────────────────────────────────┘
\`\`\`

---

## 3. Comportamiento Interno en CPython, NumPy y PyArrow

- **Máscaras Booleanas (\`bool_\`) y SIMD:** Una máscara NumPy ocupa exactamente **1 byte por fila** (1M filas = ~1 MB) y carece de nulos; evaluar \`(s >= 100) & (s <= 5000)\` crea dos arrays temporales de 1 MB y ejecuta un \`AND\` bit-a-bit en C a velocidades de memoria L3 (>20 GB/s). En contraste, una máscara PyArrow \`bool[pyarrow]\` empaca **8 booleanos por byte** (bit-packing) más su bitmap de validez.
- **Motor \`numexpr\` bajo \`.query()\`:** Para DataFrames grandes ($>10^5$ filas) con múltiples condiciones aritméticas, \`df.query("amount >= 100 and status in ['PENDING', 'PROCESSING']")\` evita asignar arrays booleanos intermedios compilando la expresión a bloques de ~4096 elementos que caben en caché L1/L2 de CPU (si \`numexpr\` está instalado).
- **Trampa de \`np.select\` con Strings y Nulos:** En NumPy 2.x + Pandas 3.0, mezclar strings y \`np.nan\` en \`np.select\` falla por incompatibilidad de dtype a menos que uses \`default=None\` o \`dtype=object\`, mientras que si todas las ramas son strings puros (\`"CRITICAL"\`, \`"LOW"\`), NumPy infiere \`<U8\` contiguo ultrarrápido sin punteros en heap.
- **Costo de \`apply(axis=1)\` vs Cython/Vectorizado:** \`.apply(..., axis=1)\` construye un objeto \`pd.Series\` nuevo por cada fila y entra al intérprete de CPython en cada iteración; reemplazarlo por \`np.select\` o expresiones \`.str\` elimina 100% del overhead de despacho por fila.

---

## 4. Patrones de Producción y Modismos Canónicos

\`\`\`python
import numpy as np
import pandas as pd

def classify_and_filter_orders(orders: pd.DataFrame) -> pd.DataFrame:
    if orders.empty:
        return pd.DataFrame(columns=["order_id", "tier"])

    # Máscaras legibles y blindadas contra NaN/pd.NA
    valid_mask = (
        orders["status"].isin(["PENDING", "PROCESSING"])
        & orders["amount"].between(100.0, 5000.0, inclusive="both")
        & orders["country"].notna()
        & ~orders["country"].isin(["TEST", "INTERNAL"])
    )
    filtered = orders.loc[valid_mask].copy()

    conditions = [
        filtered["amount"] >= 3000.0,
        filtered["amount"] >= 1000.0,
    ]
    choices = ["PLATINUM", "GOLD"]
    filtered["tier"] = np.select(conditions, choices, default="STANDARD")

    return filtered[["order_id", "tier"]].sort_values("order_id").reset_index(drop=True)
\`\`\`

---

## 5. Antipatrones Reales de Producción y Escenarios de Falla

- **Antipatrón 1 — \`df.apply(lambda r: ..., axis=1)\` para simular \`CASE WHEN\`:** En 500,000 filas, \`.apply(..., axis=1)\` instancia 500,000 \`pd.Series\` en Python puro, tardando ~12 segundos frente a ~8 milisegundos de \`np.select\` (**1,500x más lento**).
- **Antipatrón 2 — \`~df["country"].isin(["TEST"])\` con valores \`NaN\`:** En Pandas, \`np.nan in ["TEST"]\` es \`False\`, por lo que \`~False\` se vuelve \`True\` y **deja pasar silenciosamente los nulos**. Si quieres excluir nulos explícitamente (como en SQL \`country NOT IN ('TEST')\`), combina \`df["country"].notna() & ~df["country"].isin(["TEST"])\`.
- **Antipatrón 3 — \`df[cond]["col"] = val\` (Chained Indexing):** Falla bajo Copy-on-Write en Pandas 3.0. Usa siempre \`df.loc[cond, "col"] = val\`.

---

## 6. Heurísticas Avanzadas para Entrevistas FAANG / HackerRank

1. **Regex Vectorizado Seguro:** Nunca apliques \`re.search\` dentro de un loop; usa \`s.str.contains(pattern, na=False, regex=True)\` o \`s.str.endswith(("a", "b"), na=False)\` (soporta tuplas nativamente sin regex).
2. **Evaluación Corta de \`np.select\`:** Ordena las condiciones de \`np.select\` de la **más restrictiva/crítica a la más general**, exactamente igual que las cláusulas \`WHEN\` en SQL.
3. **Verificación de \`inclusive\`:** En \`.between(low, high, inclusive="both")\`, confirma si los límites de la especificación son cerrados (\`[a, b]\`) o abiertos (\`(a, b)\`).`,
  },
  {
    id: "pandas-groupby-agg",
    slug: "pandas-groupby-agg",
    arena: "pandas",
    order: 3,
    title: "Split-Apply-Combine & Named Aggregations",
    subtitle:
      "groupby(as_index=False, dropna=False), agregaciones nombradas, conteos condicionales vectorizados y prevención de sesgos por nulos.",
    certTracks: ["python-basic", "swe"],
    guideMarkdown: `# Módulo 03: Split-Apply-Combine & Named Aggregations

La cláusula \`GROUP BY\` + \`HAVING\` es el corazón de la analítica OLAP. En Pandas, el patrón **Split-Apply-Combine** con \`.groupby().agg()\` ofrece el mismo poder expresivo, pero esconde tres trampas silenciosas que difieren del estándar SQL: **descarte por defecto de grupos \`NaN\`**, **índices jerárquicos (MultiIndex)** y **semántica de \`count\` vs \`size\`**.

---

## 1. Fundamentos Teóricos y Equivalencia Relacional-Vectorizada

### Divergencias Críticas entre SQL \`GROUP BY\` y Pandas \`groupby()\`

| Aspecto | Estándar SQL | Pandas \`groupby()\` por Defecto | Fix Canónico Staff |
| :--- | :--- | :--- | :--- |
| Grupos con clave \`NULL\` | **Preservados** en un único grupo | **Descartados** (\`dropna=True\`) | Pasar \`dropna=False\` |
| Clave de agrupación en salida | Columna regular del resultado | Se vuelve **Index** / MultiIndex | Pasar \`as_index=False\` |
| \`COUNT(*)\` vs \`COUNT(col)\` | \`COUNT(*)\` cuenta filas; \`COUNT(col)\` ignora \`NULL\` | \`"size"\` cuenta filas; \`"count"\` ignora \`NaN\` | Elegir explícitamente |
| Grupo con todos valores \`NaN\` | \`SUM(col)\` retorna \`NULL\` | \`"sum"\` retorna \`0.0\`, \`"mean"\` retorna \`NaN\` | Aplicar \`.fillna(0.0)\` |

### Agregación Condicional Vectorizada (\`COUNT(CASE WHEN ...)\`)
En SQL escribes \`SUM(CASE WHEN status = 'SETTLED' THEN amount ELSE 0 END)\`. En Pandas, en lugar de pasar una función \`lambda\` lenta dentro de \`.agg()\` (que ejecuta Python por cada grupo), **pre-calculas una columna booleana o numérica vectorizada antes del \`groupby\`** y luego sumas en Cython en $O(N)$ puro.

---

## 2. Modelos Mentales Visuales en Diagramas ASCII / Unicode

\`\`\`text
┌─────────────────────────────────────────────────────────────────────────────┐
│  ARQUITECTURA SPLIT-APPLY-COMBINE (CYTHON HASH-TABLE GROUPER)               │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│  Tabla Entrada           SPLIT (Hash Map -> Group IDs)    APPLY & COMBINE   │
│  ┌───────┬─────┐         ┌─────────────────────────┐     ┌───────┬────────┐ │
│  │ ch    │ amt │         │ "web" -> idx [0, 2]     │     │ ch    │ total  │ │
│  ├───────┼─────┤   ───►  │ "app" -> idx [1]        │ ──► ├───────┼────────┤ │
│  │ "web" │ 100 │         │  NaN  -> idx [3]        │     │ "web" │ 250.0  │ │
│  │ "app" │  50 │         │ (solo si dropna=False!) │     │ "app" │  50.0  │ │
│  │ "web" │ 150 │         └─────────────────────────┘     │  NaN  │  20.0  │ │
│  │  NaN  │  20 │                                         └───────┴────────┘ │
│  └───────┴─────┘                                                            │
└─────────────────────────────────────────────────────────────────────────────┘
\`\`\`

---

## 3. Comportamiento Interno en CPython, NumPy y PyArrow

1. **Cython Hash Table Groupers:** \`groupby()\` **no ordena** todo el DataFrame para agrupar si usas \`sort=False\` (aunque por defecto \`sort=True\` ordena las claves resultantes). Construye un arreglo de códigos enteros \`codes\` (\`intp\`) en $O(N)$ mediante tablas hash open-addressing en Cython (\`kh_int64\`, \`kh_str\`, etc.) y ejecuta reducciones (\`sum\`, \`mean\`, \`count\`, \`nunique\`) en pasadas contiguas sobre el buffer sin llamar a Python ni asignar objetos intermedios.
2. **El Costo Oculto de \`lambda\` dentro de \`.agg()\`:** Si pasas \`.agg(custom=("col", lambda s: (s > 0).sum()))\`, Pandas cae fuera de la ruta rápida de Cython e invoca el bytecode de Python **una vez por cada grupo**. Si tienes 100,000 \`user_id\` distintos, pagas 100,000 veces el overhead de construir un objeto \`pd.Series\`. Pre-computar la columna booleana fuera del \`groupby\` es entre **20x y 100x más rápido**.
3. **CoW y Grupos PyArrow:** Con columnas respaldadas por PyArrow, \`groupby()\` aprovecha los bitmaps de validez directamente sin convertir \`pd.NA\` a centinelas \`float64\`, y \`as_index=False\` evita construir un \`MultiIndex\` costoso.
4. **\`observed=False\` vs \`observed=True\` en \`category\`:** Al agrupar por columnas \`category\`, Pandas exige explicitar \`observed=True\` (solo combinaciones presentes) o \`observed=False\` (producto cartesiano de categorías) para evitar explosiones combinatorias accidentales.

---

## 4. Patrones de Producción y Modismos Canónicos

\`\`\`python
import numpy as np
import pandas as pd

def merchant_funnel_having(txns: pd.DataFrame) -> pd.DataFrame:
    cols = ["merchant_id", "unique_buyers", "settled_volume"]
    if txns.empty:
        return pd.DataFrame(columns=cols)

    # Pre-cálculo 100% vectorizado: evita lambdas por grupo en Cython
    enriched = txns.assign(
        settled_amt=np.where(txns["status"] == "SETTLED", txns["amount"].fillna(0.0), 0.0)
    )

    # Named Aggregations + as_index=False produce esquema plano sin MultiIndex
    agg = enriched.groupby("merchant_id", as_index=False).agg(
        unique_buyers=("user_id", "nunique"),
        settled_volume=("settled_amt", "sum"),
    )

    # Equivalente exacto de HAVING
    having_mask = (agg["unique_buyers"] >= 2) & (agg["settled_volume"] >= 500.0)
    res = agg.loc[having_mask].copy()
    res["settled_volume"] = res["settled_volume"].round(2)

    return res.sort_values(["settled_volume", "merchant_id"], ascending=[False, True]).reset_index(drop=True)
\`\`\`

---

## 5. Antipatrones Reales de Producción y Escenarios de Falla

- **Antipatrón 1 — \`dropna=True\` silencioso en reportes financieros:** Si un \`channel\` o \`region\` llega como \`NULL\` en un pipeline de ingesta, \`groupby("channel")\` descarta silenciosamente ese dinero del reporte de ingresos totales, descuadrando el cierre contable. **Fix:** Usa \`dropna=False\` o normaliza explícitamente con \`.fillna("UNKNOWN")\`.
- **Antipatrón 2 — \`groupby("k").agg({"amt": ["sum", "mean"]})\` generando MultiIndex:** Produce columnas tupla \`("amt", "sum")\` que rompen serializadores JSON y merges posteriores. **Fix:** Usa **Named Aggregations** \`agg(total_amt=("amt", "sum"), avg_amt=("amt", "mean"))\`.
- **Antipatrón 3 — Usar \`"count"\` creyendo que es \`COUNT(*)\`:** \`("col", "count")\` ignora los \`NaN\` de \`col\`. Si quieres contar filas físicas del grupo (como \`COUNT(*)\`), usa \`"size"\` o cuenta una columna PK no nula.

---

## 6. Heurísticas Avanzadas para Entrevistas FAANG / HackerRank

1. **Regla Cero-Lambda en \`.agg()\`:** Cada vez que necesites \`COUNT(CASE WHEN ...)\` o \`SUM(CASE WHEN ...)\`, crea una columna booleana/numérica con \`.assign()\` antes del \`groupby\` y agrega con \`"sum"\`.
2. **División Segura Post-Agregación:** Tras calcular numerador y denominador con \`.agg()\`, envuelve el cociente en \`np.where(denom > 0, (100.0 * num / denom).round(2), 0.0)\` (equivalente a \`COALESCE(100.0 * num / NULLIF(denom, 0), 0.0)\`).
3. **\`nunique\` y Nulos:** Por defecto, \`nunique(dropna=True)\` imita exactamente a \`COUNT(DISTINCT col)\` en SQL ignorando valores nulos.`,
  },
  {
    id: "pandas-joins-antijoins",
    slug: "pandas-joins-antijoins",
    arena: "pandas",
    order: 4,
    title: "Relational Joins, Anti-Joins & merge_asof",
    subtitle:
      "pd.merge con validación de cardinalidad (1:1, 1:m), anti-joins deterministas con indicator=True, prevención de fan-out y joins temporales con merge_asof.",
    certTracks: ["swe"],
    guideMarkdown: `# Módulo 04: Relational Joins, Anti-Joins & merge_asof

En SQL, un \`JOIN\` mal planteado provoca el temido **fan-out cartesiano** (duplicación silenciosa de métricas financieras) o el colapso por \`NULL\` en \`NOT IN\`. En Pandas, \`pd.merge()\` implementa un Hash Join en Cython extremadamente veloz, pero añade sus propios riesgos: **explosión por claves \`NaN == NaN\`**, **sufijos \`_x\` / \`_y\`** y **requisitos estrictos de dtype en \`merge_asof()\` en Pandas 3.0**.

---

## 1. Fundamentos Teóricos y Equivalencia Relacional-Vectorizada

### Equivalencia de Joins Relacionales en Pandas

| Operación Relacional SQL | Implementación Canónica en Pandas | Trampa Clásica |
| :--- | :--- | :--- |
| \`INNER JOIN\` | \`pd.merge(a, b, on="k", how="inner")\` | En Pandas \`NaN == NaN\` **SÍ hace match** |
| \`LEFT JOIN\` | \`pd.merge(a, b, on="k", how="left", validate="1:m")\` | Doble fan-out sin pre-agregar |
| \`LEFT ANTI-JOIN (NOT EXISTS)\` | \`pd.merge(a, b_keys, on="k", how="left", indicator=True)\` + \`_merge == "left_only"\` | Usar \`~a["k"].isin(b["k"])\` falla si hay duplicados/nulos |
| \`ASOF / SCD2 Point-in-Time\` | \`pd.merge_asof(left, right, on="ts", by="cur", direction="backward")\` | Exige **orden global** por \`ts\` y mismo \`dtype\` exacto |

### La Divergencia Más Peligrosa: \`NaN\` en Claves de Join
En SQL, \`NULL = NULL\` evalúa a \`UNKNOWN\`: dos registros con \`customer_id IS NULL\` **jamás hacen join**. En \`pd.merge()\`, por defecto **los \`NaN\` / \`None\` sí coinciden entre sí**, pudiendo generar un producto cartesiano $M \\times K$ de filas huérfanas. Siempre limpia o filtra claves nulas en tablas hijas antes de unir (\`dropna(subset=["customer_id"])\`).

---

## 2. Modelos Mentales Visuales en Diagramas ASCII / Unicode

\`\`\`text
┌─────────────────────────────────────────────────────────────────────────────┐
│  ANTI-JOIN SEGURO CON indicator=True Y PREVENCIÓN DE DOBLE FAN-OUT          │
├─────────────────────────────────────────────────────────────────────────────┤
│  1. Anti-Join (Clientes sin órdenes válidas):                               │
│     customers ──┐                                                           │
│                 ├─► merge(how="left", indicator=True)                       │
│     orders    ──┘     ├── _merge == "both"      ──► descartar               │
│     (dropna key)      └── _merge == "left_only" ──► CLIENTES HUÉRFANOS      │
│                                                                             │
│  2. Doble Fan-Out (1:N órdenes AND 1:N tickets):                            │
│     ❌ customers.merge(orders).merge(tickets)  ──► N_ord * N_tkt FILAS!     │
│     ✅ orders.groupby(cid) ──┐                                              │
│        tickets.groupby(cid) ─┼─► customers.merge(..., validate="1:1")       │
│                                                                             │
│  3. merge_asof (Point-in-Time FX Lookup):                                   │
│     fx_rates:  [9:00 AM -> 1.08]           [11:00 AM -> 1.12]               │
│     trade_ts:             [10:15 AM] ──(backward)──► toma 1.08 (rate<=ts)   │
└─────────────────────────────────────────────────────────────────────────────┘
\`\`\`

---

## 3. Comportamiento Interno en CPython, NumPy y PyArrow

1. **Hash Join Factorizado en Cython:** \`pd.merge()\` convierte las claves de unión de ambos DataFrames en códigos enteros compartidos usando una \`Factorizer\` hash table en Cython, y construye arreglos de índices \`left_indexer\` y \`right_indexer\` (\`intp[]\`). Luego ejecuta un \`take\` vectorizado sobre cada columna sin copiar datos innecesariamente (bajo CoW, las columnas no clave mantienen sus buffers compartidos hasta que se mutan).
2. **El Contrato \`validate=\` en Producción:** Pasar \`validate="one_to_one"\` (\`"1:1"\`), \`"one_to_many"\` (\`"1:m"\`) o \`"many_to_one"\` (\`"m:1"\`) solo cuesta un chequeo $O(N)$ de unicidad sobre el índice hash, pero **aborta inmediatamente con \`MergeError\`** si una tabla dimensional trae duplicados corruptos antes de que inflen los KPIs financieros.
3. **Resolución de Datetimes en \`merge_asof\` (Pandas 3.0):** En Pandas 3.0, \`pd.to_datetime()\` infiere resoluciones variables (\`datetime64[s]\`, \`datetime64[us]\`, \`datetime64[ns]\`) según el string de entrada. \`pd.merge_asof()\` exige que \`left_on\` y \`right_on\` tengan **exactamente la misma resolución**; de lo contrario lanza \`MergeError: incompatible merge keys\`. Normaliza ambos lados con \`.astype("datetime64[ns]")\`.
4. **\`join_coalesce\` / Arrow Buffers:** Al unir DataFrames con \`ArrowDtype\`, las filas sin match en \`LEFT JOIN\` rellenan únicamente el *validity bitmap* con ceros sin asignar centinelas \`float64\`, preservando enteros exactos de 64 bits (\`int64[pyarrow]\`).

---

## 4. Patrones de Producción y Modismos Canónicos

\`\`\`python
import pandas as pd

def customer_health_summary(
    customers: pd.DataFrame, orders: pd.DataFrame, tickets: pd.DataFrame
) -> pd.DataFrame:
    cols = ["customer_id", "name", "order_count", "total_spent", "ticket_count"]
    if customers.empty:
        return pd.DataFrame(columns=cols)

    # Pre-agregar cada rama 1:N por separado para eliminar el doble fan-out
    order_agg = (
        orders.dropna(subset=["customer_id"])
        .groupby("customer_id", as_index=False)
        .agg(order_count=("order_id", "count"), total_spent=("amount", "sum"))
    )
    ticket_agg = (
        tickets.dropna(subset=["customer_id"])
        .groupby("customer_id", as_index=False)
        .agg(ticket_count=("ticket_id", "count"))
    )

    res = (
        customers[["customer_id", "name"]]
        .merge(order_agg, on="customer_id", how="left", validate="one_to_one")
        .merge(ticket_agg, on="customer_id", how="left", validate="one_to_one")
        .fillna({"order_count": 0, "total_spent": 0.0, "ticket_count": 0})
    )
    res["order_count"] = res["order_count"].astype("int64")
    res["ticket_count"] = res["ticket_count"].astype("int64")
    res["total_spent"] = res["total_spent"].round(2)
    return res[cols].sort_values("customer_id").reset_index(drop=True)
\`\`\`

---

## 5. Antipatrones Reales de Producción y Escenarios de Falla

- **Antipatrón 1 — \`merge_asof\` ordenado por \`[by, on]\` en lugar de \`on\` global:** \`merge_asof\` exige que el DataFrame esté ordenado **primero por la clave temporal \`on\`** (no por \`by\`). Ordenar por \`["currency", "rate_ts"]\` lanza \`ValueError: right keys must be sorted\`.
- **Antipatrón 2 — Anti-join con \`~customers["id"].isin(orders["customer_id"])\` sin validar tipos/nulos:** Aunque rápido para una sola columna, en claves compuestas o si \`customers\` tiene múltiples atributos, \`merge(..., indicator=True)\` con \`orders[["customer_id"]].dropna().drop_duplicates()\` es más limpio y generalizable a claves multi-columna.
- **Antipatrón 3 — \`pd.merge()\` sin proyectar columnas previamente:** Arrastra 40 columnas innecesarias de \`orders\` generando sufijos \`created_at_x\`, \`created_at_y\` y multiplicando el uso de RAM.

---

## 6. Heurísticas Avanzadas para Entrevistas FAANG / HackerRank

1. **Pre-agrega antes de unir:** Siempre que detectes dos tablas de hechos (\`orders\` y \`tickets\`, o \`clicks\` e \`impressions\`) ligadas a una misma dimensión, reduce ambas a grano \`1:1\` con la dimensión antes de hacer \`merge\`.
2. **Guarda de Tabla Derecha Vacía en \`merge_asof\`:** Si \`fx_rates\` está vacío (0 filas), maneja el caso explícitamente devolviendo \`NaN\` en las columnas derivadas tras convertir tipos, evitando errores de \`merge_asof\` sobre límites vacíos.
3. **Sufijos Explícitos:** Si necesitas columnas homónimas tras un self-join, pasa siempre \`suffixes=("_emp", "_mgr")\` en lugar de dejar \`_x\` / \`_y\`.`,
  },
  {
    id: "pandas-window-transform",
    slug: "pandas-window-transform",
    arena: "pandas",
    order: 5,
    title: "Vectorized Window Functions (transform, rank, shift, cumsum)",
    subtitle:
      "Equivalencia exacta de OVER (PARTITION BY ... ORDER BY ...) mediante groupby().transform(), dense_rank, lag/lead y acumulados sin colapsar filas.",
    certTracks: ["problem-solving", "swe"],
    guideMarkdown: `# Módulo 05: Vectorized Window Functions (transform, rank, shift, cumsum)

La diferencia fundamental entre \`GROUP BY\` y una **Window Function (\`OVER (...)\`)** en SQL es la **preservación de cardinalidad**: \`GROUP BY\` colapsa $N$ filas a $G$ grupos, mientras que \`OVER (PARTITION BY ... ORDER BY ...)\` conserva las $N$ filas originales inyectando una métrica de partición o secuencia. En Pandas, esa preservación de longitud se logra con \`.groupby().transform()\`, \`.rank()\`, \`.shift()\` y \`.cumsum()\`.

---

## 1. Fundamentos Teóricos y Equivalencia Relacional-Vectorizada

### Diccionario Canónico SQL Window ➔ Pandas

| Window Function SQL | Equivalente Vectorizado en Pandas | Pre-requisito Crítico |
| :--- | :--- | :--- |
| \`SUM(x) OVER (PARTITION BY p)\` | \`df.groupby("p")["x"].transform("sum")\` | Ninguno |
| \`ROW_NUMBER() OVER (PARTITION BY p ORDER BY o)\` | \`df.sort_values(["p", "o"]).groupby("p").cumcount() + 1\` | **Orden previo obligatorio** |
| \`DENSE_RANK() OVER (PARTITION BY p ORDER BY x DESC)\` | \`df.groupby("p")["x"].rank(method="dense", ascending=False)\` | Manejar empates y nulos |
| \`RANK() OVER (PARTITION BY p ORDER BY x DESC)\` | \`df.groupby("p")["x"].rank(method="min", ascending=False)\` | \`method="min"\` deja huecos |
| \`LAG(x, 1) OVER (PARTITION BY p ORDER BY t)\` | \`df.sort_values(["p", "t"]).groupby("p")["x"].shift(1)\` | **Orden previo obligatorio** |
| \`LEAD(x, 1) OVER (PARTITION BY p ORDER BY t)\` | \`df.sort_values(["p", "t"]).groupby("p")["x"].shift(-1)\` | Desplazamiento negativo |
| \`SUM(x) OVER (PARTITION BY p ORDER BY t)\` | \`df.sort_values(["p", "t"]).groupby("p")["x"].cumsum()\` | \`ROWS UNBOUNDED PRECEDING\` |

---

## 2. Modelos Mentales Visuales en Diagramas ASCII / Unicode

\`\`\`text
┌─────────────────────────────────────────────────────────────────────────────┐
│  ARQUITECTURA DE TRANSFORMACIÓN: groupby().agg() vs groupby().transform()   │
├─────────────────────────────────────────────────────────────────────────────┤
│  Entrada (4 filas):                                                         │
│  [Eng, Ana, 90k], [Eng, Bob, 90k], [Eng, Mia, 70k], [Sales, Leo, 80k]       │
│                                                                             │
│  groupby("dept").agg()            groupby("dept")["salary"].transform("sum")│
│  ┌───────┬─────────┐              ┌───────┬────────┬──────────┐             │
│  │ dept  │ sum_sal │  (Colapsa    │ dept  │ salary │ dept_sum │ (Broadcast  │
│  ├───────┼─────────┤   a 2 filas) ├───────┼────────┼──────────┤  alineado   │
│  │ Eng   │ 250k    │              │ Eng   │  90k   │   250k   │  al índice  │
│  │ Sales │  80k    │              │ Eng   │  90k   │   250k   │  de las 4   │
│  └───────┴─────────┘              │ Eng   │  70k   │   250k   │  filas!)    │
│                                   │ Sales │  80k   │    80k   │             │
│                                   └───────┴────────┴──────────┘             │
│                                                                             │
│  DENSE_RANK (method="dense", ascending=False):                              │
│  90k -> 1, 90k -> 1, 70k -> 2  (Sin huecos: ideal para "Top-3 Salaries")    │
└─────────────────────────────────────────────────────────────────────────────┘
\`\`\`

---

## 3. Comportamiento Interno en CPython, NumPy y PyArrow

1. **Alineación Automática por Índice en \`.transform()\`:** \`groupby().transform("sum")\` calcula el agregado en Cython (igual que \`agg\`) y luego realiza una **indexación inversa (\`take\`)** sobre los códigos de grupo \`codes\` para proyectar un \`np.ndarray\` de longitud exactamente igual a \`len(df)\` con el mismo \`df.index\`. Nunca necesitas hacer \`merge\` manual de vuelta para traer totales de partición.
2. **Por qué \`shift()\` y \`cumsum()\` exigen \`sort_values()\` previo:** A diferencia de SQL donde \`ORDER BY\` vive dentro de \`OVER (...)\`, Pandas aplica \`shift(1)\` y \`cumsum()\` sobre el **orden físico actual de las filas** dentro de cada partición. Si el DataFrame llega desordenado por fecha o secuencia, \`shift(1)\` leerá un registro futuro o aleatorio.
3. **Semántica de \`rank(method=...)\` y Nulos:** En Pandas el default es \`method="average"\` (promedia posiciones en empates, ej. \`1.5, 1.5\`), lo cual **no existe en SQL**. Para SQL \`RANK()\` usa \`method="min"\`; para SQL \`DENSE_RANK()\` usa \`method="dense"\`; para \`ROW_NUMBER()\` con desempate usa \`method="first"\` o \`.cumcount() + 1\` tras ordenar. Bajo tipos anulables (\`Float64\`/\`ArrowDtype\`), \`rank()\` devuelve \`Float64\` con \`pd.NA\` en nulos; usa siempre \`.le(3).fillna(False)\`.

---

## 4. Patrones de Producción y Modismos Canónicos

\`\`\`python
import numpy as np
import pandas as pd

def department_top_three_salaries(employees: pd.DataFrame) -> pd.DataFrame:
    cols = ["dept", "name", "salary"]
    if employees.empty:
        return pd.DataFrame(columns=cols)

    # DENSE_RANK() OVER (PARTITION BY dept ORDER BY salary DESC)
    salary_rank = employees.groupby("dept")["salary"].rank(method="dense", ascending=False)
    top_mask = salary_rank.le(3).fillna(False)

    return (
        employees.loc[top_mask, cols]
        .sort_values(by=["dept", "salary", "name"], ascending=[True, False, True])
        .reset_index(drop=True)
    )
\`\`\`

---

## 5. Antipatrones Reales de Producción y Escenarios de Falla

- **Antipatrón 1 — \`df.groupby("acct")["rev"].pct_change()\` sin ordenar primero:** En series temporales recibidas de Kafka o CDC desordenado, calcular \`shift(1)\` o \`pct_change()\` sin \`sort_values(["acct", "month"])\` corrompe silenciosamente el cálculo MoM/YoY.
- **Antipatrón 2 — \`groupby().agg()\` + \`merge()\` innecesario:** Hacer \`df.merge(df.groupby("dept", as_index=False)["salary"].sum(), on="dept")\` duplica memoria y ejecuta un join hash costoso cuando \`df.groupby("dept")["salary"].transform("sum")\` lo resuelve en un único paso $O(N)$ de indexación directa.
- **Antipatrón 3 — Olvidar el valor por defecto de \`rank(na_option="keep")\`:** Los salarios \`NaN\` reciben rango \`NaN\`. Si filtras \`rank <= 3\`, asegúrate de usar \`.le(3).fillna(False)\` para no arrastrar errores de máscara.

---

## 6. Heurísticas Avanzadas para Entrevistas FAANG / HackerRank

1. **Top-N por Grupo (LeetCode 185 / HackerRank):** Si admite empates por valor distinto ("Top 3 salaries"), usa \`rank(method="dense", ascending=False) <= 3\`. Si exige exactamente $K$ filas por grupo, ordena con columna de desempate y usa \`groupby("dept").cumcount() < K\`.
2. **Porcentaje sobre Total de Partición:** Combina \`total = df.groupby("p")["amt"].transform("sum")\` con \`np.where(total != 0, (100.0 * df["amt"] / total).round(2), 0.0)\` para inmunizarte contra grupos de suma cero.
3. **Diferencias y Acumulados con Nulos:** \`cumsum()\` por defecto salta los \`NaN\` (\`skipna=True\`) dejando \`NaN\` en esa fila. Si un ledger contable requiere arrastrar el saldo anterior sobre un registro con \`amount = NaN\`, rellena primero con \`.fillna(0.0)\`.`,
  },
  {
    id: "pandas-reshaping-pivots",
    slug: "pandas-reshaping-pivots",
    arena: "pandas",
    order: 6,
    title: "Reshaping, pivot_table(), melt() & explode()",
    subtitle:
      "Transformaciones Long-to-Wide y Wide-to-Long, aplanamiento de MultiIndex, manejo de duplicados en pivot y expansión vectorizada de listas con explode().",
    certTracks: ["python-basic", "swe"],
    guideMarkdown: `# Módulo 06: Reshaping, pivot_table(), melt() & explode()

En SQL de Data Warehousing, rotar filas a columnas requiere decenas de líneas repetitivas con \`SUM(CASE WHEN quarter = 'Q1' THEN rev END) AS Q1\`, y desnormalizar arreglos JSON requiere \`UNNEST()\` o \`JSON_TABLE()\`. En Pandas, el álgebra de remodelado se reduce a cuatro primitivas vectorizadas: **\`pivot()\`**, **\`pivot_table()\`**, **\`melt()\`** y **\`explode()\`**.

---

## 1. Fundamentos Teóricos y Equivalencia Relacional-Vectorizada

### Taxonomía de Remodelado Matricial

| Dirección | Operación Pandas | Equivalente SQL | Manejo de Duplicados |
| :--- | :--- | :--- | :--- |
| Long ➔ Wide (sin duplicados) | \`df.pivot(index, columns, values)\` | \`CASE WHEN\` sobre PK única | Lanza \`ValueError\` si hay duplicados |
| Long ➔ Wide (con agregación) | \`pd.pivot_table(df, ..., aggfunc="sum")\` | \`GROUP BY\` + \`SUM(CASE WHEN)\` | Agrega duplicados en Cython |
| Wide ➔ Long (Unpivot) | \`df.melt(id_vars, value_vars, ...)\` | \`CROSS JOIN LATERAL / UNNEST\` | Preserva todas las celdas |
| Array/Lista ➔ Filas (1NF) | \`df.explode("col")\` | \`CROSS JOIN UNNEST(arr)\` | Replica atributos escalares |

---

## 2. Modelos Mentales Visuales en Diagramas ASCII / Unicode

\`\`\`text
┌─────────────────────────────────────────────────────────────────────────────┐
│  SIMETRÍA LONG ◄──► WIDE Y EXPANSIÓN 1NF (explode)                          │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│  LONG (Tidy Data)                     WIDE (Reporting Matrix)               │
│  ┌────────┬─────┬─────┐               ┌────────┬───────┬───────┐            │
│  │ region │ qtr │ rev │  pivot_table  │ region │  Q1   │  Q2   │            │
│  ├────────┼─────┼─────┤  ──────────►  ├────────┼───────┼───────┤            │
│  │ NA     │ Q1  │ 100 │  ◄──────────  │ NA     │ 100.0 │ 200.0 │            │
│  │ NA     │ Q2  │ 200 │     melt()    └────────┴───────┴───────┘            │
│  └────────┴─────┴─────┘                                                     │
│                                                                             │
│  EXPLODE (String CSV -> Lista -> 1NF):                                      │
│  [art=1, tags="sql,pandas"] ──► .str.split(",") ──► [art=1, "sql"]          │
│                                                     [art=1, "pandas"]       │
└─────────────────────────────────────────────────────────────────────────────┘
\`\`\`

---

## 3. Comportamiento Interno en CPython, NumPy y PyArrow

1. **\`pivot()\` vs \`pivot_table()\`:** \`pivot()\` reindexa directamente los valores sobre un producto cartesiano de índices únicos ($O(N)$ sin agregación) y falla rápido con \`ValueError: Index contains duplicate entries\` si existen colisiones. \`pivot_table()\` ejecuta primero un \`groupby(observed=False)\` seguido de \`unstack()\`, rellenando huecos con \`fill_value\`.
2. **El Problema de las Columnas Faltantes en \`pivot_table()\`:** Si en un trimestre de prueba nadie vendió en \`"Q3"\`, \`pivot_table()\` **no creará la columna \`"Q3"\`**. En producción debes encadenar \`.reindex(columns=["Q1", "Q2", "Q3", "Q4"], fill_value=0.0)\` para garantizar un esquema estable hacia Looker Studio o BigQuery.
3. **Mecánica de \`explode()\` y Arrow \`list\`:** Desempaqueta listas/tuplas por fila calculando un arreglo de repetición \`np.repeat(df.index, lengths)\` en C/NumPy y concatenando las sublistas en un bloque plano, evitando bucles de expansión en Python. Con columnas \`ArrowDtype(pa.list_(pa.string()))\`, los strings ya viven en un buffer plano contiguo con offsets, evitando miles de \`PyListObject\` dispersos en el heap de CPython.

---

## 4. Patrones de Producción y Modismos Canónicos

\`\`\`python
import pandas as pd

def pivot_quarterly_with_fixed_schema(sales: pd.DataFrame) -> pd.DataFrame:
    expected_quarters = ["Q1", "Q2", "Q3", "Q4"]
    cols = ["region", *expected_quarters]
    if sales.empty:
        return pd.DataFrame(columns=cols)

    pivoted = pd.pivot_table(
        sales,
        index="region",
        columns="quarter",
        values="revenue",
        aggfunc="sum",
        fill_value=0.0,
    )
    # Garantiza todas las columnas aunque un trimestre falte en el batch
    pivoted = pivoted.reindex(columns=expected_quarters, fill_value=0.0).round(2).reset_index()
    pivoted.columns.name = None  # Elimina el nombre 'quarter' del eje de columnas
    return pivoted[cols].sort_values("region").reset_index(drop=True)
\`\`\`

---

## 5. Antipatrones Reales de Producción y Escenarios de Falla

- **Antipatrón 1 — \`pivoted.columns.name\` residual + MultiIndex:** Si pasas múltiples \`values=["rev", "qty"]\` a \`pivot_table\`, las columnas se convierten en un \`MultiIndex\` de tuplas. Aplánalo siempre con \`[f"{a}_{b}" for a, b in df.columns]\` y limpia \`df.columns.name = None\`.
- **Antipatrón 2 — \`explode()\` sobre cadenas con espacios o vacíos sin limpiar:** \`"sql, , pandas".split(",")\` genera \`" "\` y \`" pandas"\`. Limpia siempre con \`.str.strip()\` y filtra \`tag != ""\` **después** de \`explode()\`, evitando list comprehensions fila a fila.
- **Antipatrón 3 — \`melt()\` sin \`dropna()\` cuando las celdas \`NaN\` representan ausencia:** \`melt()\` emite una fila por cada celda de \`value_vars\`, multiplicando $R \\times C$ filas aunque el 80% sean \`NaN\`.

---

## 6. Heurísticas Avanzadas para Entrevistas FAANG / HackerRank

1. **Esquema Garantizado Post-Pivot:** Nunca asumas que todos los valores de la columna pivoteada aparecen en cada caso de prueba; usa siempre \`.reindex(columns=expected_cols, fill_value=0.0)\`.
2. **Conteo tras \`explode()\`:** Si un artículo repite el mismo tag dos veces (\`"sql,sql"\`), \`groupby("tag")["article_id"].nunique()\` cuenta artículos únicos, mientras que \`value_counts()\` cuenta apariciones brutas. Lee con precisión el enunciado.`,
  },
  {
    id: "pandas-timeseries-rolling",
    slug: "pandas-timeseries-rolling",
    arena: "pandas",
    order: 7,
    title: "Datetime Vectorization, resample() & rolling()",
    subtitle:
      "Conversión ISO8601 en Pandas 3.0, ventanas móviles rolling(), relleno de huecos temporales con date_range/resample y sessionización Gaps & Islands.",
    certTracks: ["problem-solving", "swe"],
    guideMarkdown: `# Módulo 07: Datetime Vectorization, resample() & rolling()

En SQL de ingeniería de datos, construir series de calendario continuas exige CTEs recursivas (\`WITH RECURSIVE\`) y la sessionización (*Gaps & Islands*) exige múltiples subconsultas anidadas con \`LAG()\` + \`SUM() OVER()\`. Pandas resuelve ambos problemas de forma nativa, vectorizada y en una fracción del código mediante \`pd.date_range()\`, \`resample()\`, \`rolling()\` y \`groupby().diff() + cumsum()\`.

---

## 1. Fundamentos Teóricos y Equivalencia Relacional-Vectorizada

### Patrón Gaps & Islands (Sessionización Vectorizada)
Dada una secuencia cronológica de eventos por \`user_id\`:
1. Calculamos el intervalo respecto al evento inmediatamente anterior del mismo usuario: \`gap = df.groupby("user_id")["ts"].diff()\`.
2. Una nueva sesión (isla) inicia **si y solo si** \`gap.isna()\` (primer evento del usuario) **o** \`gap > umbral\` (p. ej. \`pd.Timedelta(minutes=30)\`).
3. Dado que en Python/NumPy \`True == 1\` y \`False == 0\`, aplicar \`.groupby(df["user_id"]).cumsum()\` sobre esa bandera booleana asigna deterministamente el \`session_num\` (1, 2, 3...) en $O(N)$ sin bucles ni estado mutable.

---

## 2. Modelos Mentales Visuales en Diagramas ASCII / Unicode

\`\`\`text
┌─────────────────────────────────────────────────────────────────────────────┐
│  SESSIONIZACIÓN VECTORIZADA (Gaps & Islands con Threshold = 30 min)         │
├─────────────────────────────────────────────────────────────────────────────┤
│  event_ts    diff()       gap > 30m OR NaT?   cumsum() (session_num)        │
│  10:00 AM    NaT          True  (1)           1                             │
│  10:12 AM    12 min       False (0)           1  (misma sesión)             │
│  10:29 AM    17 min       False (0)           1  (misma sesión)             │
│  11:05 AM    36 min  ──►  True  (1)     ──►   2  (¡NUEVA SESIÓN!)           │
│  11:10 AM     5 min       False (0)           2                             │
└─────────────────────────────────────────────────────────────────────────────┘
\`\`\`

---

## 3. Comportamiento Interno en CPython, NumPy y PyArrow

1. **Enteros de 64 bits bajo el Capó:** Todo \`datetime64\` y \`timedelta64\` se almacena como un entero \`int64\` contiguo (segundos, microsegundos o nanosegundos desde Unix Epoch), con \`iNaT\` ($-2^{63}$) como centinela nulo. Por eso \`.diff()\`, \`.rolling()\` y comparaciones con \`pd.Timedelta\` operan como aritmética entera vectorizada pura en C/Cython sin instanciar objetos \`datetime.datetime\` de Python.
2. **Cambios de Resolución en Pandas 3.0:** En Pandas 3.0, \`pd.to_datetime(["2026-01-01"])\` puede producir \`datetime64[s]\` mientras \`pd.to_datetime(["2026-01-01 10:00:00.123"])\` produce \`datetime64[us]\` o \`[ns]\`. Estandariza con \`format="ISO8601"\` para parsear fechas heterogéneas sin excepciones y fuerza \`.astype("datetime64[ns]")\` al cruzar tablas.
3. **\`rolling()\` con \`min_periods=1\` vs \`min_periods=N\`:** Por defecto \`min_periods == window\`, generando \`NaN\` en las primeras $W-1$ filas de cada grupo. Fijar \`min_periods=1\` imita exactamente \`ROWS BETWEEN 2 PRECEDING AND CURRENT ROW\` de SQL. Internamente, \`rolling().mean()\` en Cython usa un acumulador deslizante de suma/conteo en $O(N)$ con corrección de estabilidad numérica.

---

## 4. Patrones de Producción y Modismos Canónicos

\`\`\`python
import pandas as pd

def assign_user_sessions(events: pd.DataFrame, timeout_minutes: int = 30) -> pd.DataFrame:
    cols = ["user_id", "event_id", "session_num"]
    if events.empty:
        return pd.DataFrame(columns=cols)

    df = events.copy()
    df["_ts"] = pd.to_datetime(df["event_ts"], format="ISO8601").astype("datetime64[ns]")
    df = df.sort_values(["user_id", "_ts", "event_id"]).reset_index(drop=True)

    gap = df.groupby("user_id")["_ts"].diff()
    is_new_session = gap.isna() | (gap > pd.Timedelta(minutes=timeout_minutes))
    df["session_num"] = is_new_session.groupby(df["user_id"]).cumsum().astype("int64")
    return df[cols]
\`\`\`

---

## 5. Antipatrones Reales de Producción y Escenarios de Falla

- **Antipatrón 1 — \`groupby().rolling()\` dejando MultiIndex desalineado:** \`df.groupby("sensor")["val"].rolling(3).mean()\` retorna una Serie con MultiIndex \`(sensor, original_idx)\`. Asignarla directo a \`df["roll"]\` falla si el índice original no está alineado. **Fix:** Usar \`.reset_index(level=0, drop=True)\` sobre DataFrame ya ordenado o \`.droplevel(0)\`.
- **Antipatrón 2 — \`resample("1D")\` perdiendo días extremos o fallando en rango vacío:** \`resample("1D")\` rellena huecos internos entre \`min\` y \`max\`, pero sobre un DataFrame vacío falla o no retorna esquema limpio; además, si una ventana requiere calendario global compartido entre sensores, es mejor construir un \`pd.date_range(start, end, freq="D")\` explícito y aplicar \`.reindex(full_idx, fill_value=0.0)\`.
- **Antipatrón 3 — Empates exactos de timestamp sin columna de desempate:** Si dos eventos del mismo usuario tienen el mismo \`event_ts\`, ordenar solo por \`["user_id", "_ts"]\` es no determinista. Agrega siempre \`"event_id"\` al \`sort_values()\`.

---

## 6. Heurísticas Avanzadas para Entrevistas FAANG / HackerRank

1. **Desigualdad Estricta en Sessionización:** Verifica si el corte es \`>\` o \`>=\` (ej. *"more than 30 minutes"* = \`> pd.Timedelta(minutes=30)\`).
2. **Formato de Salida Temporal:** Cuando la salida espera fechas calendario \`"YYYY-MM-DD"\`, normaliza con \`.dt.strftime("%Y-%m-%d")\` al final del pipeline, pero realiza toda la aritmética y ordenamiento sobre objetos \`datetime64\`.
3. **Rolling por Observaciones vs Por Tiempo:** \`rolling(3)\` toma las últimas 3 filas; \`rolling("7D")\` toma una ventana de 7 días calendario (requiere \`DatetimeIndex\` monotónico por grupo).`,
  },
  {
    id: "pandas-nulls-memory-perf",
    slug: "pandas-nulls-memory-perf",
    arena: "pandas",
    order: 8,
    title: "Null Semantics (3VL), Memory Downcasting & Anti-Pattern Audit",
    subtitle:
      "Semántica de pd.NA vs np.nan, combine_first (COALESCE), downcasting de enteros/flotantes/categorías y refactorización de loops O(N^2) a vectorización pura.",
    certTracks: ["python-basic", "swe"],
    guideMarkdown: `# Módulo 08: Null Semantics (3VL), Memory Downcasting & Anti-Pattern Audit

Un script de Pandas que funciona en tu laptop con 10,000 filas puede provocar un **OOM Kill (Out Of Memory)** o superar el SLA de 3 segundos en producción con 10 millones de filas si usa dtypes \`int64\` / \`object\` sobredimensionados o itera fila a fila con \`.iterrows()\`. Este módulo consolida la disciplina de memoria, nulidad 3VL y auditoría de rendimiento de nivel Staff.

---

## 1. Fundamentos Teóricos y Equivalencia Relacional-Vectorizada

### Equivalencia de Nulidad: SQL ➔ Pandas
- **\`COALESCE(a, b, 0)\`:** \`df["a"].combine_first(df["b"]).fillna(0)\`.
- **\`NULLIF(denom, 0)\`:** \`denom.replace(0, np.nan)\` o \`np.where(denom != 0, num / denom, 0.0)\`.
- **Tres Representaciones de Nulo en Pandas:**
  1. \`np.nan\` (IEEE 754 float sentinel): fuerza conversión de \`int64\` a \`float64\` en arrays NumPy clásicos.
  2. \`pd.NA\` (ExtensionArray bitmask): usado en \`Int64\`, \`Float64\`, \`boolean\` anulables; propaga **3VL estricto** (\`pd.NA & False == False\`, \`pd.NA & True == pd.NA\`).
  3. \`pd.NaT\`: marcador \`int64\` mínimo (\`iNaT\`) para fechas y timedeltas.

### Ingeniería de Memoria (Downcasting)
Un DataFrame de 10M filas con \`status_code\` (0..599) en \`int64\` consume **80 MB**, mientras en \`int16\` consume **20 MB** (-75%). Una columna \`event_type\` con 5 valores únicos repetidos 10M veces como \`object\` consume ~600+ MB en punteros Python, pero como \`category\` (códigos \`int8\` + diccionario de 5 strings) consume **~10 MB** (-98%).

---

## 2. Modelos Mentales Visuales en Diagramas ASCII / Unicode

\`\`\`text
┌─────────────────────────────────────────────────────────────────────────────┐
│  IMPACTO EN MEMORIA Y VELOCIDAD: ANTIPATRÓN vs VECTORIZACIÓN + DOWNCASTING  │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│  1. Almacenamiento por Columna (10,000,000 filas):                          │
│     status_code (int64)    [ 8 bytes x 10M ] = 80 MB                        │
│     status_code (int16)    [ 2 bytes x 10M ] = 20 MB  (-75% RAM)            │
│     event_type  (object)   [ ptr + PyStr   ] ~ 640 MB                       │
│     event_type  (category) [ int8 codes    ] ~  10 MB (-98% RAM)            │
│                                                                             │
│  2. Ejecución (1,000,000 filas de cálculo de descuentos):                   │
│     ❌ df.iterrows()       ──► ~45,000 ms (crea 1M Series en heap CPython)  │
│     ❌ df.apply(axis=1)    ──► ~18,000 ms (overhead Python por cada fila)   │
│     ✅ np.select + cumcount──►    ~12 ms (SIMD + Cython hash grouper)       │
└─────────────────────────────────────────────────────────────────────────────┘
\`\`\`

---

## 3. Comportamiento Interno en CPython, NumPy y PyArrow

1. **Por qué \`.iterrows()\` destruye el rendimiento:** En cada iteración, \`.iterrows()\` transpone la fila desde arreglos columnares contiguos hacia un nuevo objeto \`pd.Series\` en el heap de CPython, disparando boxeo de escalares (\`np.int64\`, \`PyFloat\`) y **destruyendo la localidad espacial de caché L1/L2** por completo. Además, si las columnas tienen tipos mixtos, puede hacer *upcasting* silencioso convirtiendo enteros en flotantes y perdiendo precisión en IDs de 64 bits.
2. **Copy-on-Write y Buffers PyArrow (\`dtype_backend="pyarrow"\`):** Con \`pd.ArrowDtype\`, los nulos nunca provocan *upcasting* de \`int64\` a \`float64\`: un bitmap de 1 bit/fila acompaña al buffer contiguo, y \`CoW\` comparte esos buffers inmutables en $O(1)$ al filtrar o proyectar columnas.
3. **Anatomía de \`CategoricalDtype\`:** Internamente almacena \`codes\` (un arreglo NumPy de \`int8\`/\`int16\` donde \`-1\` representa \`NaN\`) y \`categories\` (un único \`Index\` con los valores distintos). Operaciones como \`groupby("event_type")\` y \`==\` operan directamente sobre enteros \`int8\` en lugar de comparar cadenas.
4. **\`pd.to_numeric(..., downcast=...)\`:** Inspecciona el \`min\` y \`max\` del vector en una pasada $O(N)$ y elige el tipo más compacto que no cause *overflow* (\`int8\`, \`int16\`, \`int32\`, o \`float32\`).

---

## 4. Patrones de Producción y Modismos Canónicos

\`\`\`python
import numpy as np
import pandas as pd

def apply_discounts_vectorized(txns: pd.DataFrame) -> pd.DataFrame:
    cols = ["tx_id", "customer_id", "discount_rate", "net_amount"]
    if txns.empty:
        return pd.DataFrame(columns=cols)

    df = txns.copy()
    df["_dt"] = pd.to_datetime(df["tx_date"], format="ISO8601")
    df = df.sort_values(["customer_id", "_dt", "tx_id"]).reset_index(drop=True)

    tier = df["tier"].astype("string").str.strip().str.upper().fillna("")
    base = np.select(
        [tier.eq("GOLD").to_numpy(), tier.eq("SILVER").to_numpy(), tier.eq("BRONZE").to_numpy()],
        [0.15, 0.10, 0.05],
        default=0.0,
    )
    vol_bonus = np.where(df["gross_amount"].fillna(0.0) >= 1000.0, 0.05, 0.0)
    loyalty_bonus = np.where((df.groupby("customer_id").cumcount() + 1) >= 3, 0.05, 0.0)

    df["discount_rate"] = np.minimum(base + vol_bonus + loyalty_bonus, 0.25).round(2)
    df["net_amount"] = (df["gross_amount"] * (1.0 - df["discount_rate"])).round(2)
    return df[cols].sort_values("tx_id").reset_index(drop=True)
\`\`\`

---

## 5. Antipatrones Reales de Producción y Escenarios de Falla

- **Antipatrón 1 — \`astype("category")\` en columnas de alta cardinalidad (\`user_id\`, \`uuid\`):** Si cada valor es casi único, guardar la tabla de categorías más los códigos consume **más memoria** que el arreglo original y ralentiza \`merge()\` al alinear diccionarios distintos. Usa \`category\` solo cuando \`nunique / len(df) < 0.5\` (idealmente \`< 0.05\`).
- **Antipatrón 2 — \`downcast="float"\` a \`float32\` en montos financieros contables:** \`float32\` solo tiene ~7 dígitos de precisión (16,777,216 ya pierde unidades). Úsalo únicamente en telemetría ML/IoT donde la precisión IEEE de 24 bits de mantisa es suficiente; para dinero exacto mantén \`float64\` o enteros en centavos.
- **Antipatrón 3 — Usar \`for i in range(len(df)): df.loc[i, "x"] = ...\`:** No solo es $O(N^2)$ por copias/validaciones internas en \`.loc\`, sino que en plataformas modernas de evaluación (como este sandbox) es rechazado por el analizador AST.

---

## 6. Heurísticas Avanzadas para Entrevistas FAANG / HackerRank

1. **Eliminación de Estado en Loops:** Cualquier bucle con un contador por cliente (\`"a partir de la 3ª compra..."\`) se reemplaza inmediatamente por \`df.sort_values(...).groupby("customer_id").cumcount() + 1\`.
2. **Coalesce Encadenado:** Usa \`a.combine_first(b).combine_first(c).fillna(default)\` en lugar de escribir \`np.where(a.notna(), a, np.where(b.notna(), b, ...))\`.
3. **Checklist Final de Vectorización:** Antes de enviar una solución, revisa que no existan \`.iterrows()\`, \`.itertuples()\`, \`.apply(..., axis=1)\` ni bucles sobre filas; si necesitas iterar, solo se permite iterar sobre la lista fija de **nombres de columnas**.`,
  },
];

const PROBLEMS = [
  // =========================================================================
  // MODULE 1: pandas-sql-mental-map
  // =========================================================================
  {
    id: "pd-map-1",
    arena: "pandas",
    topicId: "pandas-sql-mental-map",
    title: "1. High-Value Active Customers (Projection & Sort)",
    difficulty: "Easy",
    certTracks: ["python-basic", "swe"],
    description: `Translate the following SQL query into 100% vectorized Pandas without any row loops:

\`\`\`sql
SELECT customer_id, name, ltv
FROM customers
WHERE is_active = TRUE AND ltv >= 1000
ORDER BY ltv DESC, customer_id ASC
LIMIT 5;
\`\`\`

**Input \`customers\` columns:** \`customer_id\` (int), \`name\` (str), \`is_active\` (bool/nullable), \`ltv\` (float).  
**Output columns:** \`["customer_id", "name", "ltv"]\`.  
**Edge cases:** \`is_active\` or \`ltv\` may contain nulls (\`None\`/\`NaN\`), fewer than 5 rows may match, or \`customers\` may be empty (return empty DataFrame with exact columns).`,
    functionName: "select_active_customers",
    executionMode: "pandas",
    forbidLoops: true,
    orderMatters: true,
    starterCode: `import pandas as pd
import numpy as np

def select_active_customers(customers: pd.DataFrame) -> pd.DataFrame:
    pass
`,
    referenceSolution: `import pandas as pd
import numpy as np

def select_active_customers(customers: pd.DataFrame) -> pd.DataFrame:
    cols = ["customer_id", "name", "ltv"]
    if customers.empty:
        return pd.DataFrame(columns=cols)
    mask = customers["is_active"].eq(True).fillna(False) & (customers["ltv"].fillna(-1.0) >= 1000.0)
    return (
        customers.loc[mask, cols]
        .sort_values(by=["ltv", "customer_id"], ascending=[False, True])
        .head(5)
        .reset_index(drop=True)
    )
`,
    hints: [
      "What happens if `customers` is empty or contains `pd.NA` in `is_active` under 3-valued logic?",
      "Guard nullable booleans using `.eq(True).fillna(False)` and null `ltv` values before indexing with `.loc`.",
      "Project only `[\"customer_id\", \"name\", \"ltv\"]`, sort by `[\"ltv\", \"customer_id\"]` with `ascending=[False, True]`, apply `.head(5)`, and call `.reset_index(drop=True)`.",
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        input: {
          customers: {
            __type__: "DataFrame",
            columns: ["customer_id", "name", "is_active", "ltv"],
            dtypes: { customer_id: "int64", name: "str", is_active: "boolean", ltv: "float64" },
            rows: [
              [10, "Ana", true, 1500.0],
              [11, "Bob", false, 5000.0],
              [12, "Carlos", true, 1500.0],
              [13, "Diana", true, 999.99],
              [14, "Elena", true, 3200.5],
              [15, "Fran", true, 2100.0],
              [16, "Gabi", true, 1100.0],
              [17, "Hugo", true, 4100.0],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["customer_id", "name", "ltv"],
          rows: [
            [17, "Hugo", 4100.0],
            [14, "Elena", 3200.5],
            [15, "Fran", 2100.0],
            [10, "Ana", 1500.0],
            [12, "Carlos", 1500.0],
          ],
        },
      },
      {
        id: 2,
        input: {
          customers: {
            __type__: "DataFrame",
            columns: ["customer_id", "name", "is_active", "ltv"],
            dtypes: { customer_id: "int64", name: "str", is_active: "boolean", ltv: "float64" },
            rows: [
              [1, "Zoe", true, 1000.0],
              [2, "Mia", null, 8000.0],
              [3, "Leo", true, null],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["customer_id", "name", "ltv"],
          rows: [[1, "Zoe", 1000.0]],
        },
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: {
          customers: {
            __type__: "DataFrame",
            columns: ["customer_id", "name", "is_active", "ltv"],
            dtypes: { customer_id: "int64", name: "str", is_active: "boolean", ltv: "float64" },
            rows: [],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["customer_id", "name", "ltv"],
          rows: [],
        },
      },
      {
        id: 102,
        input: {
          customers: {
            __type__: "DataFrame",
            columns: ["customer_id", "name", "is_active", "ltv"],
            dtypes: { customer_id: "int64", name: "str", is_active: "boolean", ltv: "float64" },
            rows: [
              [1, "A", false, 9000.0],
              [2, "B", null, null],
              [3, "C", true, 500.0],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["customer_id", "name", "ltv"],
          rows: [],
        },
      },
    ],
  },
  {
    id: "pd-map-2",
    arena: "pandas",
    topicId: "pandas-sql-mental-map",
    title: "2. Distinct Tier Deduplication & Normalization",
    difficulty: "Easy",
    certTracks: ["python-basic", "swe"],
    description: `Given an \`events\` DataFrame with columns \`["customer_id", "tier", "event_ts"]\`:
1. Drop rows where \`customer_id\` or \`tier\` is null.
2. Trim leading/trailing whitespace on \`tier\` and convert it to **UPPERCASE**.
3. Drop rows where normalized \`tier\` is empty (\`""\`).
4. Return unique \`["customer_id", "tier"]\` pairs (equivalent to \`SELECT DISTINCT customer_id, UPPER(TRIM(tier))\`), sorted by \`customer_id\` ascending, then \`tier\` ascending.`,
    functionName: "distinct_customer_tiers",
    executionMode: "pandas",
    forbidLoops: true,
    orderMatters: true,
    starterCode: `import pandas as pd
import numpy as np

def distinct_customer_tiers(events: pd.DataFrame) -> pd.DataFrame:
    pass
`,
    referenceSolution: `import pandas as pd
import numpy as np

def distinct_customer_tiers(events: pd.DataFrame) -> pd.DataFrame:
    cols = ["customer_id", "tier"]
    if events.empty:
        return pd.DataFrame(columns=cols)
    df = events.dropna(subset=["customer_id", "tier"]).copy()
    if df.empty:
        return pd.DataFrame(columns=cols)
    df["tier"] = df["tier"].astype("string").str.strip().str.upper()
    df = df.loc[df["tier"] != "", cols]
    return (
        df.drop_duplicates(subset=cols)
        .sort_values(by=cols, ascending=[True, True])
        .reset_index(drop=True)
    )
`,
    hints: [
      "Think about row-level nulls vs whitespace-only strings: why must empty strings after trimming also be dropped?",
      "Drop rows missing `customer_id` or `tier` with `.dropna(subset=[...])`, then normalize text via `.astype(\"string\").str.strip().str.upper()`.",
      "Filter out `tier == \"\"`, deduplicate on `[\"customer_id\", \"tier\"]`, and sort ascending on both columns before `.reset_index(drop=True)`.",
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        input: {
          events: {
            __type__: "DataFrame",
            columns: ["customer_id", "tier", "event_ts"],
            dtypes: { customer_id: "Int64", tier: "str", event_ts: "str" },
            rows: [
              [2, " gold ", "2026-10-01"],
              [1, "Silver", "2026-10-01"],
              [2, "GOLD", "2026-10-02"],
              [1, "bronze", "2026-10-03"],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["customer_id", "tier"],
          rows: [
            [1, "BRONZE"],
            [1, "SILVER"],
            [2, "GOLD"],
          ],
        },
      },
      {
        id: 2,
        input: {
          events: {
            __type__: "DataFrame",
            columns: ["customer_id", "tier", "event_ts"],
            dtypes: { customer_id: "Int64", tier: "str", event_ts: "str" },
            rows: [
              [5, "   ", "2026-10-01"],
              [5, null, "2026-10-02"],
              [null, "GOLD", "2026-10-03"],
              [5, "pro", "2026-10-04"],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["customer_id", "tier"],
          rows: [[5, "PRO"]],
        },
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: {
          events: {
            __type__: "DataFrame",
            columns: ["customer_id", "tier", "event_ts"],
            dtypes: { customer_id: "Int64", tier: "str", event_ts: "str" },
            rows: [],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["customer_id", "tier"],
          rows: [],
        },
      },
      {
        id: 102,
        input: {
          events: {
            __type__: "DataFrame",
            columns: ["customer_id", "tier", "event_ts"],
            dtypes: { customer_id: "Int64", tier: "str", event_ts: "str" },
            rows: [
              [1, null, "2026-10-01"],
              [null, null, "2026-10-02"],
              [2, "", "2026-10-03"],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["customer_id", "tier"],
          rows: [],
        },
      },
    ],
  },
  {
    id: "pd-map-3",
    arena: "pandas",
    topicId: "pandas-sql-mental-map",
    title: "3. Top-K Revenue Products with Tie-Breaking",
    difficulty: "Medium",
    certTracks: ["python-basic", "swe"],
    description: `Given \`sales\` (\`product_id\`, \`category\`, \`units\`, \`unit_price\`) and integer \`k\`:
1. Keep only valid rows where \`units\` and \`unit_price\` are non-null, \`units > 0\`, and \`unit_price >= 0\`.
2. Compute \`revenue = round(units * unit_price, 2)\`.
3. Return \`["product_id", "category", "revenue"]\` sorted by \`revenue\` descending, then \`product_id\` ascending, limited to the top \`k\` rows.
4. If \`k <= 0\` or no valid rows exist, return an empty DataFrame with those exact columns.`,
    functionName: "top_k_products",
    executionMode: "pandas",
    forbidLoops: true,
    orderMatters: true,
    starterCode: `import pandas as pd
import numpy as np

def top_k_products(sales: pd.DataFrame, k: int) -> pd.DataFrame:
    pass
`,
    referenceSolution: `import pandas as pd
import numpy as np

def top_k_products(sales: pd.DataFrame, k: int) -> pd.DataFrame:
    cols = ["product_id", "category", "revenue"]
    if sales.empty or k <= 0:
        return pd.DataFrame(columns=cols)
    valid = (
        sales["units"].notna()
        & sales["unit_price"].notna()
        & (sales["units"] > 0)
        & (sales["unit_price"] >= 0)
    )
    df = sales.loc[valid, ["product_id", "category", "units", "unit_price"]].copy()
    if df.empty:
        return pd.DataFrame(columns=cols)
    df["revenue"] = (df["units"] * df["unit_price"]).round(2)
    return (
        df[cols]
        .sort_values(by=["revenue", "product_id"], ascending=[False, True])
        .head(k)
        .reset_index(drop=True)
    )
`,
    hints: [
      "Check edge boundaries first: what should the function return if `sales.empty` or `k <= 0`?",
      "Build a boolean mask excluding null or non-positive `units` and negative `unit_price` before multiplying.",
      "Round `units * unit_price` to 2 decimals, sort by `[\"revenue\", \"product_id\"]` (`[False, True]`), slice `.head(k)`, and reset the index.",
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        input: {
          sales: {
            __type__: "DataFrame",
            columns: ["product_id", "category", "units", "unit_price"],
            dtypes: { product_id: "int64", category: "str", units: "float64", unit_price: "float64" },
            rows: [
              [103, "Hardware", 10, 50.0],
              [101, "Software", 25, 20.0],
              [102, "Cloud", 5, 120.0],
              [104, "Hardware", -2, 300.0],
            ],
          },
          k: 2,
        },
        expected: {
          __type__: "DataFrame",
          columns: ["product_id", "category", "revenue"],
          rows: [
            [102, "Cloud", 600.0],
            [101, "Software", 500.0],
          ],
        },
      },
      {
        id: 2,
        input: {
          sales: {
            __type__: "DataFrame",
            columns: ["product_id", "category", "units", "unit_price"],
            dtypes: { product_id: "int64", category: "str", units: "float64", unit_price: "float64" },
            rows: [
              [1, "A", null, 10.0],
              [2, "B", 0, 99.0],
              [3, "C", 3, 10.555],
            ],
          },
          k: 5,
        },
        expected: {
          __type__: "DataFrame",
          columns: ["product_id", "category", "revenue"],
          rows: [[3, "C", 31.66]],
        },
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: {
          sales: {
            __type__: "DataFrame",
            columns: ["product_id", "category", "units", "unit_price"],
            dtypes: { product_id: "int64", category: "str", units: "float64", unit_price: "float64" },
            rows: [[1, "A", 5, 10.0]],
          },
          k: 0,
        },
        expected: {
          __type__: "DataFrame",
          columns: ["product_id", "category", "revenue"],
          rows: [],
        },
      },
      {
        id: 102,
        input: {
          sales: {
            __type__: "DataFrame",
            columns: ["product_id", "category", "units", "unit_price"],
            dtypes: { product_id: "int64", category: "str", units: "float64", unit_price: "float64" },
            rows: [],
          },
          k: 3,
        },
        expected: {
          __type__: "DataFrame",
          columns: ["product_id", "category", "revenue"],
          rows: [],
        },
      },
    ],
  },

  // =========================================================================
  // MODULE 2: pandas-vectorized-filtering
  // =========================================================================
  {
    id: "pd-filt-1",
    arena: "pandas",
    topicId: "pandas-vectorized-filtering",
    title: "4. Multi-Predicate Order Triage",
    difficulty: "Easy",
    certTracks: ["python-basic", "swe"],
    description: `Filter \`orders\` (\`order_id\`, \`status\`, \`country\`, \`amount\`) matching ALL of:
- \`status\` is \`"PENDING"\` or \`"PROCESSING"\`
- \`amount\` is inclusively between \`100.0\` and \`5000.0\`
- \`country\` is non-null AND not in \`["TEST", "INTERNAL"]\`

Return \`["order_id", "country", "amount"]\` sorted by \`order_id\` ascending.`,
    functionName: "triage_priority_orders",
    executionMode: "pandas",
    forbidLoops: true,
    orderMatters: true,
    starterCode: `import pandas as pd
import numpy as np

def triage_priority_orders(orders: pd.DataFrame) -> pd.DataFrame:
    pass
`,
    referenceSolution: `import pandas as pd
import numpy as np

def triage_priority_orders(orders: pd.DataFrame) -> pd.DataFrame:
    cols = ["order_id", "country", "amount"]
    if orders.empty:
        return pd.DataFrame(columns=cols)
    mask = (
        orders["status"].isin(["PENDING", "PROCESSING"])
        & orders["amount"].between(100.0, 5000.0, inclusive="both").fillna(False)
        & orders["country"].notna()
        & ~orders["country"].isin(["TEST", "INTERNAL"])
    )
    return orders.loc[mask, cols].sort_values("order_id").reset_index(drop=True)
`,
    hints: [
      "Think about SQL `NOT IN` vs Pandas: what does `~orders[\"country\"].isin([\"TEST\", \"INTERNAL\"])` evaluate to when `country` is `NaN`?",
      "Combine `orders[\"country\"].notna()` explicitly and wrap every predicate in parentheses before joining with `&`.",
      "Use `.between(100.0, 5000.0, inclusive=\"both\").fillna(False)` so nullable floats don't produce `pd.NA` in the `.loc` mask.",
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        input: {
          orders: {
            __type__: "DataFrame",
            columns: ["order_id", "status", "country", "amount"],
            dtypes: { order_id: "int64", status: "str", country: "str", amount: "float64" },
            rows: [
              [105, "PENDING", "US", 250.0],
              [101, "PROCESSING", "SV", 5000.0],
              [102, "PENDING", "TEST", 300.0],
              [103, "SHIPPED", "US", 400.0],
              [104, "PENDING", null, 350.0],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["order_id", "country", "amount"],
          rows: [
            [101, "SV", 5000.0],
            [105, "US", 250.0],
          ],
        },
      },
      {
        id: 2,
        input: {
          orders: {
            __type__: "DataFrame",
            columns: ["order_id", "status", "country", "amount"],
            dtypes: { order_id: "int64", status: "str", country: "str", amount: "float64" },
            rows: [
              [1, "PENDING", "MX", 99.99],
              [2, "PENDING", "MX", 100.0],
              [3, "PROCESSING", "INTERNAL", 500.0],
              [4, "PROCESSING", "CA", 5000.01],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["order_id", "country", "amount"],
          rows: [[2, "MX", 100.0]],
        },
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: {
          orders: {
            __type__: "DataFrame",
            columns: ["order_id", "status", "country", "amount"],
            dtypes: { order_id: "int64", status: "str", country: "str", amount: "float64" },
            rows: [],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["order_id", "country", "amount"],
          rows: [],
        },
      },
      {
        id: 102,
        input: {
          orders: {
            __type__: "DataFrame",
            columns: ["order_id", "status", "country", "amount"],
            dtypes: { order_id: "int64", status: "str", country: "str", amount: "float64" },
            rows: [
              [1, "PENDING", null, null],
              [2, "CANCELLED", "US", 200.0],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["order_id", "country", "amount"],
          rows: [],
        },
      },
    ],
  },
  {
    id: "pd-filt-2",
    arena: "pandas",
    topicId: "pandas-vectorized-filtering",
    title: "5. Tiered Risk Classification (np.select)",
    difficulty: "Medium",
    certTracks: ["python-basic", "swe"],
    description: `Implement a vectorized SQL \`CASE WHEN\` classifier over \`accounts\` (\`account_id\`, \`chargebacks\`, \`is_blocked\`, \`utilization\`, \`balance\`):
1. \`"CRITICAL"\` if \`chargebacks >= 3\` OR \`is_blocked == True\`
2. Else \`"HIGH"\` if \`utilization >= 0.85\` AND \`balance > 1000\`
3. Else \`"MEDIUM"\` if \`utilization >= 0.50\`
4. Else \`"LOW"\`

Nulls in any numeric/boolean column must NOT trigger \`>=\` / \`>\` / \`== True\` conditions. Return \`["account_id", "risk_tier"]\` sorted by \`account_id\` ascending.`,
    functionName: "classify_risk_tiers",
    executionMode: "pandas",
    forbidLoops: true,
    orderMatters: true,
    starterCode: `import pandas as pd
import numpy as np

def classify_risk_tiers(accounts: pd.DataFrame) -> pd.DataFrame:
    pass
`,
    referenceSolution: `import pandas as pd
import numpy as np

def classify_risk_tiers(accounts: pd.DataFrame) -> pd.DataFrame:
    cols = ["account_id", "risk_tier"]
    if accounts.empty:
        return pd.DataFrame(columns=cols)
    cb = accounts["chargebacks"].fillna(0)
    blk = accounts["is_blocked"].eq(True).fillna(False)
    util = accounts["utilization"].fillna(-1.0)
    bal = accounts["balance"].fillna(0.0)

    conditions = [
        (cb >= 3) | blk,
        (util >= 0.85) & (bal > 1000.0),
        (util >= 0.50),
    ]
    choices = ["CRITICAL", "HIGH", "MEDIUM"]
    out = accounts[["account_id"]].copy()
    out["risk_tier"] = np.select(conditions, choices, default="LOW")
    return out.sort_values("account_id").reset_index(drop=True)
`,
    hints: [
      "In a multi-branch `CASE WHEN`, why does the order of conditions matter when an account qualifies for multiple tiers?",
      "Sanitize nulls on each input column first (e.g., `.fillna(0)` / `.eq(True).fillna(False)` / `.fillna(-1.0)`) so `pd.NA` cannot trigger any condition or crash NumPy.",
      "Pass the ordered masks and labels to `np.select(conditions, choices, default=\"LOW\")`, then sort by `account_id` and reset the index.",
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        input: {
          accounts: {
            __type__: "DataFrame",
            columns: ["account_id", "chargebacks", "is_blocked", "utilization", "balance"],
            dtypes: { account_id: "int64", chargebacks: "float64", is_blocked: "boolean", utilization: "float64", balance: "float64" },
            rows: [
              [4, 0, false, 0.9, 1500.0],
              [1, 3, false, 0.2, 100.0],
              [2, 0, true, 0.1, 50.0],
              [3, 0, false, 0.9, 1000.0],
              [5, 0, false, 0.49, 5000.0],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["account_id", "risk_tier"],
          rows: [
            [1, "CRITICAL"],
            [2, "CRITICAL"],
            [3, "MEDIUM"],
            [4, "HIGH"],
            [5, "LOW"],
          ],
        },
      },
      {
        id: 2,
        input: {
          accounts: {
            __type__: "DataFrame",
            columns: ["account_id", "chargebacks", "is_blocked", "utilization", "balance"],
            dtypes: { account_id: "int64", chargebacks: "float64", is_blocked: "boolean", utilization: "float64", balance: "float64" },
            rows: [
              [10, null, null, null, null],
              [11, null, true, 0.99, 9999.0],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["account_id", "risk_tier"],
          rows: [
            [10, "LOW"],
            [11, "CRITICAL"],
          ],
        },
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: {
          accounts: {
            __type__: "DataFrame",
            columns: ["account_id", "chargebacks", "is_blocked", "utilization", "balance"],
            dtypes: { account_id: "int64", chargebacks: "float64", is_blocked: "boolean", utilization: "float64", balance: "float64" },
            rows: [],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["account_id", "risk_tier"],
          rows: [],
        },
      },
      {
        id: 102,
        input: {
          accounts: {
            __type__: "DataFrame",
            columns: ["account_id", "chargebacks", "is_blocked", "utilization", "balance"],
            dtypes: { account_id: "int64", chargebacks: "float64", is_blocked: "boolean", utilization: "float64", balance: "float64" },
            rows: [
              [1, 2, false, 0.50, 0.0],
              [2, 0, false, 0.85, 1000.01],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["account_id", "risk_tier"],
          rows: [
            [1, "MEDIUM"],
            [2, "HIGH"],
          ],
        },
      },
    ],
  },
  {
    id: "pd-filt-3",
    arena: "pandas",
    topicId: "pandas-vectorized-filtering",
    title: "6. Vectorized String & Domain Masking",
    difficulty: "Medium",
    certTracks: ["python-basic", "swe"],
    description: `Given \`users\` (\`user_id\`, \`email\`, \`signup_channel\`):
1. Trim and lowercase \`email\` and \`signup_channel\`.
2. Keep rows where \`email\` is non-null, contains exactly one \`"@"\` with non-empty local and domain parts, \`domain\` is NOT in \`["temp.io", "example.com"]\`, and \`signup_channel\` is in \`["organic", "referral"]\`.
3. Return \`["user_id", "domain"]\` sorted by \`user_id\` ascending.`,
    functionName: "filter_valid_domains",
    executionMode: "pandas",
    forbidLoops: true,
    orderMatters: true,
    starterCode: `import pandas as pd
import numpy as np

def filter_valid_domains(users: pd.DataFrame) -> pd.DataFrame:
    pass
`,
    referenceSolution: `import pandas as pd
import numpy as np

def filter_valid_domains(users: pd.DataFrame) -> pd.DataFrame:
    cols = ["user_id", "domain"]
    if users.empty:
        return pd.DataFrame(columns=cols)
    df = users.copy()
    email = df["email"].astype("string").str.strip().str.lower()
    channel = df["signup_channel"].astype("string").str.strip().str.lower()
    valid_fmt = email.str.match(r"^[^@\\s]+@[^@\\s]+$", na=False)
    domain = email.str.split("@", n=1).str[1]
    mask = (
        valid_fmt
        & ~domain.isin(["temp.io", "example.com"]).fillna(True)
        & channel.isin(["organic", "referral"]).fillna(False)
    )
    out = pd.DataFrame({"user_id": df.loc[mask, "user_id"], "domain": domain.loc[mask]})
    return out.sort_values("user_id").reset_index(drop=True)
`,
    hints: [
      "What edge cases exist in email validation (multiple `@`, leading spaces, missing local or domain part, uppercase channels)?",
      "Normalize both columns vectorized with `.astype(\"string\").str.strip().str.lower()`, then check `^[^@\\s]+@[^@\\s]+$` via `.str.match(..., na=False)`.",
      "Extract the domain with `.str.split(\"@\", n=1).str[1]`, exclude blocked domains (handling `NaN` safely), filter allowed channels, and sort by `user_id`.",
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        input: {
          users: {
            __type__: "DataFrame",
            columns: ["user_id", "email", "signup_channel"],
            dtypes: { user_id: "int64", email: "str", signup_channel: "str" },
            rows: [
              [3, "  Ana@Acme.COM ", "Organic"],
              [1, "bot@temp.io", "organic"],
              [2, "leo@data.dev", "REFERRAL"],
              [4, "bad_email", "organic"],
              [5, "sara@corp.org", "paid"],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["user_id", "domain"],
          rows: [
            [2, "data.dev"],
            [3, "acme.com"],
          ],
        },
      },
      {
        id: 2,
        input: {
          users: {
            __type__: "DataFrame",
            columns: ["user_id", "email", "signup_channel"],
            dtypes: { user_id: "int64", email: "str", signup_channel: "str" },
            rows: [
              [10, "@missinglocal.com", "organic"],
              [11, "a@b@c.com", "referral"],
              [12, "x@Example.COM", "referral"],
              [13, "ok@real.io", "referral"],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["user_id", "domain"],
          rows: [[13, "real.io"]],
        },
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: {
          users: {
            __type__: "DataFrame",
            columns: ["user_id", "email", "signup_channel"],
            dtypes: { user_id: "int64", email: "str", signup_channel: "str" },
            rows: [],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["user_id", "domain"],
          rows: [],
        },
      },
      {
        id: 102,
        input: {
          users: {
            __type__: "DataFrame",
            columns: ["user_id", "email", "signup_channel"],
            dtypes: { user_id: "int64", email: "str", signup_channel: "str" },
            rows: [
              [1, null, "organic"],
              [2, "a@b.com", null],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["user_id", "domain"],
          rows: [],
        },
      },
    ],
  },

  // =========================================================================
  // MODULE 3: pandas-groupby-agg
  // =========================================================================
  {
    id: "pd-grp-1",
    arena: "pandas",
    topicId: "pandas-groupby-agg",
    title: "7. Channel Metrics with Null Preservation (dropna=False)",
    difficulty: "Easy",
    certTracks: ["python-basic", "swe"],
    description: `Compute per-\`channel\` summary metrics from \`orders\` (\`order_id\`, \`channel\`, \`amount\`):
- Preserve null \`channel\` groups (just like SQL \`GROUP BY channel\`, i.e., \`dropna=False\`).
- \`order_count\`: count of non-null \`order_id\` in the group.
- \`total_revenue\`: sum of \`amount\` rounded to 2 decimals (\`0.0\` if all amounts are null).
- \`avg_order_value\`: mean of \`amount\` rounded to 2 decimals (\`0.0\` if all amounts are null).

Return \`["channel", "order_count", "total_revenue", "avg_order_value"]\` sorted by \`channel\` ascending with nulls placed **last** (\`na_position="last"\`).`,
    functionName: "summarize_channel_metrics",
    executionMode: "pandas",
    forbidLoops: true,
    orderMatters: true,
    starterCode: `import pandas as pd
import numpy as np

def summarize_channel_metrics(orders: pd.DataFrame) -> pd.DataFrame:
    pass
`,
    referenceSolution: `import pandas as pd
import numpy as np

def summarize_channel_metrics(orders: pd.DataFrame) -> pd.DataFrame:
    cols = ["channel", "order_count", "total_revenue", "avg_order_value"]
    if orders.empty:
        return pd.DataFrame(columns=cols)
    grouped = orders.groupby("channel", as_index=False, dropna=False).agg(
        order_count=("order_id", "count"),
        total_revenue=("amount", "sum"),
        avg_order_value=("amount", "mean"),
    )
    grouped["total_revenue"] = grouped["total_revenue"].fillna(0.0).round(2)
    grouped["avg_order_value"] = grouped["avg_order_value"].fillna(0.0).round(2)
    return grouped[cols].sort_values("channel", na_position="last").reset_index(drop=True)
`,
    hints: [
      "How does Pandas `groupby()` differ from SQL `GROUP BY` when the grouping key contains `NULL`/`NaN`?",
      "Pass `dropna=False` and `as_index=False` to `.groupby(\"channel\", ...)` with named aggregations (`count`, `sum`, `mean`).",
      "Fill all-null group averages/sums with `.fillna(0.0).round(2)` and sort with `na_position=\"last\"`.",
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        input: {
          orders: {
            __type__: "DataFrame",
            columns: ["order_id", "channel", "amount"],
            dtypes: { order_id: "int64", channel: "str", amount: "float64" },
            rows: [
              [1, "web", 100.0],
              [2, "web", 200.0],
              [3, "app", 50.0],
              [4, null, 75.0],
              [5, "web", null],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["channel", "order_count", "total_revenue", "avg_order_value"],
          rows: [
            ["app", 1, 50.0, 50.0],
            ["web", 3, 300.0, 150.0],
            [null, 1, 75.0, 75.0],
          ],
        },
      },
      {
        id: 2,
        input: {
          orders: {
            __type__: "DataFrame",
            columns: ["order_id", "channel", "amount"],
            dtypes: { order_id: "int64", channel: "str", amount: "float64" },
            rows: [
              [10, "pos", null],
              [11, "pos", null],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["channel", "order_count", "total_revenue", "avg_order_value"],
          rows: [["pos", 2, 0.0, 0.0]],
        },
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: {
          orders: {
            __type__: "DataFrame",
            columns: ["order_id", "channel", "amount"],
            dtypes: { order_id: "int64", channel: "str", amount: "float64" },
            rows: [],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["channel", "order_count", "total_revenue", "avg_order_value"],
          rows: [],
        },
      },
      {
        id: 102,
        input: {
          orders: {
            __type__: "DataFrame",
            columns: ["order_id", "channel", "amount"],
            dtypes: { order_id: "int64", channel: "str", amount: "float64" },
            rows: [
              [1, null, null],
              [2, null, 20.0],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["channel", "order_count", "total_revenue", "avg_order_value"],
          rows: [[null, 2, 20.0, 20.0]],
        },
      },
    ],
  },
  {
    id: "pd-grp-2",
    arena: "pandas",
    topicId: "pandas-groupby-agg",
    title: "8. Conditional Conversion Rates (Vectorized COUNT CASE)",
    difficulty: "Medium",
    certTracks: ["python-basic", "swe"],
    description: `Given an \`events\` log (\`campaign_id\`, \`event_type\`) where \`event_type\` can be \`"impression"\`, \`"click"\`, or \`"purchase"\`:
Compute per \`campaign_id\` (without Python lambdas inside \`.agg()\`):
- \`impressions\`: count of \`"impression"\`
- \`clicks\`: count of \`"click"\`
- \`conversions\`: count of \`"purchase"\`
- \`cvr_pct\`: \`round(100.0 * conversions / clicks, 2)\` (or \`0.0\` when \`clicks == 0\`)

Return \`["campaign_id", "impressions", "clicks", "conversions", "cvr_pct"]\` sorted by \`campaign_id\` ascending.`,
    functionName: "campaign_conversion_rates",
    executionMode: "pandas",
    forbidLoops: true,
    orderMatters: true,
    starterCode: `import pandas as pd
import numpy as np

def campaign_conversion_rates(events: pd.DataFrame) -> pd.DataFrame:
    pass
`,
    referenceSolution: `import pandas as pd
import numpy as np

def campaign_conversion_rates(events: pd.DataFrame) -> pd.DataFrame:
    cols = ["campaign_id", "impressions", "clicks", "conversions", "cvr_pct"]
    if events.empty:
        return pd.DataFrame(columns=cols)
    enriched = events.assign(
        _imp=(events["event_type"] == "impression").astype("int64"),
        _clk=(events["event_type"] == "click").astype("int64"),
        _conv=(events["event_type"] == "purchase").astype("int64"),
    )
    agg = enriched.groupby("campaign_id", as_index=False).agg(
        impressions=("_imp", "sum"),
        clicks=("_clk", "sum"),
        conversions=("_conv", "sum"),
    )
    agg["cvr_pct"] = np.where(
        agg["clicks"] > 0,
        (100.0 * agg["conversions"] / agg["clicks"]).round(2),
        0.0,
    )
    return agg[cols].sort_values("campaign_id").reset_index(drop=True)
`,
    hints: [
      "Why are Python `lambda` functions inside `.agg()` slower and brittle compared to pre-computed indicator columns?",
      "Create binary indicator columns (`0`/`1` integers) with `.assign(...)` before `.groupby(\"campaign_id\", as_index=False)` so Cython sums them directly.",
      "Guard the conversion rate division against `clicks == 0` using `np.where(agg[\"clicks\"] > 0, ..., 0.0)` and round to 2 decimals.",
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        input: {
          events: {
            __type__: "DataFrame",
            columns: ["campaign_id", "event_type"],
            dtypes: { campaign_id: "int64", event_type: "str" },
            rows: [
              [2, "impression"],
              [1, "impression"],
              [1, "click"],
              [1, "click"],
              [1, "click"],
              [1, "purchase"],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["campaign_id", "impressions", "clicks", "conversions", "cvr_pct"],
          rows: [
            [1, 1, 3, 1, 33.33],
            [2, 1, 0, 0, 0.0],
          ],
        },
      },
      {
        id: 2,
        input: {
          events: {
            __type__: "DataFrame",
            columns: ["campaign_id", "event_type"],
            dtypes: { campaign_id: "int64", event_type: "str" },
            rows: [
              [10, "click"],
              [10, "purchase"],
              [10, "other"],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["campaign_id", "impressions", "clicks", "conversions", "cvr_pct"],
          rows: [[10, 0, 1, 1, 100.0]],
        },
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: {
          events: {
            __type__: "DataFrame",
            columns: ["campaign_id", "event_type"],
            dtypes: { campaign_id: "int64", event_type: "str" },
            rows: [],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["campaign_id", "impressions", "clicks", "conversions", "cvr_pct"],
          rows: [],
        },
      },
      {
        id: 102,
        input: {
          events: {
            __type__: "DataFrame",
            columns: ["campaign_id", "event_type"],
            dtypes: { campaign_id: "int64", event_type: "str" },
            rows: [
              [7, "impression"],
              [7, null],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["campaign_id", "impressions", "clicks", "conversions", "cvr_pct"],
          rows: [[7, 1, 0, 0, 0.0]],
        },
      },
    ],
  },
  {
    id: "pd-grp-3",
    arena: "pandas",
    topicId: "pandas-groupby-agg",
    title: "9. Having Filter & Multi-Metric Merchant Funnel",
    difficulty: "Medium",
    certTracks: ["python-basic", "swe"],
    description: `Translate this SQL \`HAVING\` query to vectorized Pandas:

\`\`\`sql
SELECT
    merchant_id,
    COUNT(DISTINCT user_id) AS unique_buyers,
    ROUND(SUM(CASE WHEN status = 'SETTLED' THEN amount ELSE 0 END), 2) AS settled_volume
FROM txns
GROUP BY merchant_id
HAVING COUNT(DISTINCT user_id) >= 2
   AND SUM(CASE WHEN status = 'SETTLED' THEN amount ELSE 0 END) >= 500;
\`\`\`

Return \`["merchant_id", "unique_buyers", "settled_volume"]\` sorted by \`settled_volume\` descending, then \`merchant_id\` ascending.`,
    functionName: "high_value_merchants",
    executionMode: "pandas",
    forbidLoops: true,
    orderMatters: true,
    starterCode: `import pandas as pd
import numpy as np

def high_value_merchants(txns: pd.DataFrame) -> pd.DataFrame:
    pass
`,
    referenceSolution: `import pandas as pd
import numpy as np

def high_value_merchants(txns: pd.DataFrame) -> pd.DataFrame:
    cols = ["merchant_id", "unique_buyers", "settled_volume"]
    if txns.empty:
        return pd.DataFrame(columns=cols)
    enriched = txns.assign(
        _settled_amt=np.where(
            txns["status"] == "SETTLED",
            txns["amount"].fillna(0.0),
            0.0,
        )
    )
    agg = enriched.groupby("merchant_id", as_index=False).agg(
        unique_buyers=("user_id", "nunique"),
        settled_volume=("_settled_amt", "sum"),
    )
    having = (agg["unique_buyers"] >= 2) & (agg["settled_volume"] >= 500.0)
    res = agg.loc[having, cols].copy()
    res["settled_volume"] = res["settled_volume"].round(2)
    return res.sort_values(["settled_volume", "merchant_id"], ascending=[False, True]).reset_index(drop=True)
`,
    hints: [
      "How do you translate `SUM(CASE WHEN status = 'SETTLED' THEN amount ELSE 0 END)` without row loops or per-group lambdas?",
      "Pre-compute a conditional settled amount column via `np.where(...)`, then aggregate `nunique` (which ignores nulls like SQL `COUNT(DISTINCT ...)`) and `sum`.",
      "Apply the `HAVING` predicate mask on the aggregated frame, round `settled_volume`, and sort by `[\"settled_volume\", \"merchant_id\"]` (`[False, True]`).",
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        input: {
          txns: {
            __type__: "DataFrame",
            columns: ["merchant_id", "user_id", "status", "amount"],
            dtypes: { merchant_id: "int64", user_id: "Int64", status: "str", amount: "float64" },
            rows: [
              [1, 10, "SETTLED", 300.0],
              [1, 11, "SETTLED", 250.0],
              [2, 20, "SETTLED", 1000.0],
              [2, 20, "SETTLED", 500.0],
              [3, 30, "SETTLED", 400.0],
              [3, 31, "REFUNDED", 900.0],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["merchant_id", "unique_buyers", "settled_volume"],
          rows: [[1, 2, 550.0]],
        },
      },
      {
        id: 2,
        input: {
          txns: {
            __type__: "DataFrame",
            columns: ["merchant_id", "user_id", "status", "amount"],
            dtypes: { merchant_id: "int64", user_id: "Int64", status: "str", amount: "float64" },
            rows: [
              [5, 1, "SETTLED", 500.0],
              [5, 2, "FAILED", 100.0],
              [4, 1, "SETTLED", 250.0],
              [4, 2, "SETTLED", 250.0],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["merchant_id", "unique_buyers", "settled_volume"],
          rows: [
            [4, 2, 500.0],
            [5, 2, 500.0],
          ],
        },
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: {
          txns: {
            __type__: "DataFrame",
            columns: ["merchant_id", "user_id", "status", "amount"],
            dtypes: { merchant_id: "int64", user_id: "Int64", status: "str", amount: "float64" },
            rows: [],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["merchant_id", "unique_buyers", "settled_volume"],
          rows: [],
        },
      },
      {
        id: 102,
        input: {
          txns: {
            __type__: "DataFrame",
            columns: ["merchant_id", "user_id", "status", "amount"],
            dtypes: { merchant_id: "int64", user_id: "Int64", status: "str", amount: "float64" },
            rows: [
              [9, 1, "SETTLED", 600.0],
              [9, null, "SETTLED", 400.0],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["merchant_id", "unique_buyers", "settled_volume"],
          rows: [],
        },
      },
    ],
  },

  // =========================================================================
  // MODULE 4: pandas-window-transform
  // =========================================================================
  {
    id: "pd-win-1",
    arena: "pandas",
    topicId: "pandas-window-transform",
    title: "10. Department Top Salaries (Dense Rank)",
    difficulty: "Medium",
    certTracks: ["problem-solving", "swe"],
    description: `Given \`employees\` (\`id\`, \`name\`, \`dept\`, \`salary\`), find all employees who earn one of the **top 3 distinct salaries** within their \`dept\` (equivalent to \`DENSE_RANK() OVER (PARTITION BY dept ORDER BY salary DESC) <= 3\`).

Ignore rows where \`salary\` is null. Return \`["dept", "name", "salary"]\` sorted by \`dept\` ascending, \`salary\` descending, and \`name\` ascending.`,
    functionName: "top_salaries_by_dept",
    executionMode: "pandas",
    forbidLoops: true,
    orderMatters: true,
    starterCode: `import pandas as pd
import numpy as np

def top_salaries_by_dept(employees: pd.DataFrame) -> pd.DataFrame:
    pass
`,
    referenceSolution: `import pandas as pd
import numpy as np

def top_salaries_by_dept(employees: pd.DataFrame) -> pd.DataFrame:
    cols = ["dept", "name", "salary"]
    if employees.empty:
        return pd.DataFrame(columns=cols)
    df = employees.dropna(subset=["salary"]).copy()
    if df.empty:
        return pd.DataFrame(columns=cols)
    ranks = df.groupby("dept")["salary"].rank(method="dense", ascending=False)
    res = df.loc[ranks.le(3).fillna(False), cols]
    return res.sort_values(by=["dept", "salary", "name"], ascending=[True, False, True]).reset_index(drop=True)
`,
    hints: [
      "Why must null salaries be dropped before ranking, and which `rank(method=...)` avoids gaps on ties?",
      "Compute per-department ranks with `.groupby(\"dept\")[\"salary\"].rank(method=\"dense\", ascending=False)`.",
      "Filter using `.le(3).fillna(False)` and sort by `[\"dept\", \"salary\", \"name\"]` with `[True, False, True]`.",
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        input: {
          employees: {
            __type__: "DataFrame",
            columns: ["id", "name", "dept", "salary"],
            dtypes: { id: "int64", name: "str", dept: "str", salary: "float64" },
            rows: [
              [1, "Ana", "Eng", 90000.0],
              [2, "Bob", "Eng", 90000.0],
              [3, "Cris", "Eng", 85000.0],
              [4, "Dan", "Eng", 70000.0],
              [5, "Eva", "Eng", 60000.0],
              [6, "Fay", "Sales", 75000.0],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["dept", "name", "salary"],
          rows: [
            ["Eng", "Ana", 90000.0],
            ["Eng", "Bob", 90000.0],
            ["Eng", "Cris", 85000.0],
            ["Eng", "Dan", 70000.0],
            ["Sales", "Fay", 75000.0],
          ],
        },
      },
      {
        id: 2,
        input: {
          employees: {
            __type__: "DataFrame",
            columns: ["id", "name", "dept", "salary"],
            dtypes: { id: "int64", name: "str", dept: "str", salary: "float64" },
            rows: [
              [1, "Zoe", "Ops", 50000.0],
              [2, "Max", "Ops", null],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["dept", "name", "salary"],
          rows: [["Ops", "Zoe", 50000.0]],
        },
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: {
          employees: {
            __type__: "DataFrame",
            columns: ["id", "name", "dept", "salary"],
            dtypes: { id: "int64", name: "str", dept: "str", salary: "float64" },
            rows: [],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["dept", "name", "salary"],
          rows: [],
        },
      },
      {
        id: 102,
        input: {
          employees: {
            __type__: "DataFrame",
            columns: ["id", "name", "dept", "salary"],
            dtypes: { id: "int64", name: "str", dept: "str", salary: "float64" },
            rows: [
              [1, "A", "HR", null],
              [2, "B", "HR", null],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["dept", "name", "salary"],
          rows: [],
        },
      },
    ],
  },
  {
    id: "pd-win-2",
    arena: "pandas",
    topicId: "pandas-window-transform",
    title: "11. Month-over-Month Revenue Delta (Shift & LAG)",
    difficulty: "Medium",
    certTracks: ["problem-solving", "swe"],
    description: `Given \`monthly\` (\`account_id\`, \`month\` in \`"YYYY-MM"\` format, \`revenue\`):
Partition by \`account_id\` ordered by \`month\` ascending, compute:
- \`prev_revenue\`: previous row's \`revenue\` within the same \`account_id\` (\`NaN\`/\`null\` for the first month of each account)
- \`delta\`: \`round(revenue - prev_revenue, 2)\`

Input rows may arrive **out of chronological order**. Return \`["account_id", "month", "revenue", "prev_revenue", "delta"]\` sorted by \`account_id\` ascending, \`month\` ascending.`,
    functionName: "mom_revenue_delta",
    executionMode: "pandas",
    forbidLoops: true,
    orderMatters: true,
    starterCode: `import pandas as pd
import numpy as np

def mom_revenue_delta(monthly: pd.DataFrame) -> pd.DataFrame:
    pass
`,
    referenceSolution: `import pandas as pd
import numpy as np

def mom_revenue_delta(monthly: pd.DataFrame) -> pd.DataFrame:
    cols = ["account_id", "month", "revenue", "prev_revenue", "delta"]
    if monthly.empty:
        return pd.DataFrame(columns=cols)
    df = monthly.sort_values(["account_id", "month"], ascending=[True, True]).reset_index(drop=True)
    df["prev_revenue"] = df.groupby("account_id")["revenue"].shift(1)
    df["delta"] = (df["revenue"] - df["prev_revenue"]).round(2)
    return df[cols]
`,
    hints: [
      "Input rows may arrive out of chronological order—what happens to `.shift(1)` if you forget to sort first?",
      "Sort by `[\"account_id\", \"month\"]` and reset the index before calling `.groupby(\"account_id\")[\"revenue\"].shift(1)`.",
      "Compute `delta = (revenue - prev_revenue).round(2)` so the first month of each account naturally stays null.",
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        input: {
          monthly: {
            __type__: "DataFrame",
            columns: ["account_id", "month", "revenue"],
            dtypes: { account_id: "int64", month: "str", revenue: "float64" },
            rows: [
              [1, "2026-03", 150.0],
              [1, "2026-01", 100.0],
              [1, "2026-02", 120.5],
              [2, "2026-01", 500.0],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["account_id", "month", "revenue", "prev_revenue", "delta"],
          rows: [
            [1, "2026-01", 100.0, null, null],
            [1, "2026-02", 120.5, 100.0, 20.5],
            [1, "2026-03", 150.0, 120.5, 29.5],
            [2, "2026-01", 500.0, null, null],
          ],
        },
      },
      {
        id: 2,
        input: {
          monthly: {
            __type__: "DataFrame",
            columns: ["account_id", "month", "revenue"],
            dtypes: { account_id: "int64", month: "str", revenue: "float64" },
            rows: [
              [10, "2026-05", 200.0],
              [10, "2026-06", 180.0],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["account_id", "month", "revenue", "prev_revenue", "delta"],
          rows: [
            [10, "2026-05", 200.0, null, null],
            [10, "2026-06", 180.0, 200.0, -20.0],
          ],
        },
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: {
          monthly: {
            __type__: "DataFrame",
            columns: ["account_id", "month", "revenue"],
            dtypes: { account_id: "int64", month: "str", revenue: "float64" },
            rows: [],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["account_id", "month", "revenue", "prev_revenue", "delta"],
          rows: [],
        },
      },
      {
        id: 102,
        input: {
          monthly: {
            __type__: "DataFrame",
            columns: ["account_id", "month", "revenue"],
            dtypes: { account_id: "int64", month: "str", revenue: "float64" },
            rows: [
              [3, "2026-02", null],
              [3, "2026-01", 100.0],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["account_id", "month", "revenue", "prev_revenue", "delta"],
          rows: [
            [3, "2026-01", 100.0, null, null],
            [3, "2026-02", null, 100.0, null],
          ],
        },
      },
    ],
  },
  {
    id: "pd-win-3",
    arena: "pandas",
    topicId: "pandas-window-transform",
    title: "12. Running Balance & Partition Share (cumsum + transform)",
    difficulty: "Hard",
    certTracks: ["problem-solving", "swe"],
    description: `Given \`ledger\` (\`account_id\`, \`tx_seq\`, \`amount\`):
Partition by \`account_id\` ordered by \`tx_seq\` ascending, compute:
- \`running_balance\`: cumulative sum of \`amount\` (treating null \`amount\` as \`0.0\`) rounded to 2 decimals.
- \`pct_of_account_total\`: \`round(100.0 * effective_amount / account_total, 2)\`, or \`0.0\` if \`account_total == 0\`.

Return \`["account_id", "tx_seq", "amount", "running_balance", "pct_of_account_total"]\` sorted by \`account_id\` ascending, \`tx_seq\` ascending.`,
    functionName: "account_running_share",
    executionMode: "pandas",
    forbidLoops: true,
    orderMatters: true,
    starterCode: `import pandas as pd
import numpy as np

def account_running_share(ledger: pd.DataFrame) -> pd.DataFrame:
    pass
`,
    referenceSolution: `import pandas as pd
import numpy as np

def account_running_share(ledger: pd.DataFrame) -> pd.DataFrame:
    cols = ["account_id", "tx_seq", "amount", "running_balance", "pct_of_account_total"]
    if ledger.empty:
        return pd.DataFrame(columns=cols)
    df = ledger.sort_values(["account_id", "tx_seq"]).reset_index(drop=True)
    df["_amt"] = df["amount"].fillna(0.0)
    df["running_balance"] = df.groupby("account_id")["_amt"].cumsum().round(2)
    acct_total = df.groupby("account_id")["_amt"].transform("sum")
    df["pct_of_account_total"] = np.where(
        acct_total != 0.0,
        (100.0 * df["_amt"] / acct_total).round(2),
        0.0,
    )
    return df[cols]
`,
    hints: [
      "Null amounts should act as `0.0` in the running balance and share, yet the original `amount` column in the output must preserve nulls.",
      "Sort by `[\"account_id\", \"tx_seq\"]`, compute a temporary filled column, and get the running sum via `.groupby(\"account_id\")[\"_amt\"].cumsum()`.",
      "Broadcast the partition total via `.transform(\"sum\")` and guard division by zero with `np.where(acct_total != 0.0, ..., 0.0)`.",
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        input: {
          ledger: {
            __type__: "DataFrame",
            columns: ["account_id", "tx_seq", "amount"],
            dtypes: { account_id: "int64", tx_seq: "int64", amount: "float64" },
            rows: [
              [1, 2, 75.0],
              [1, 1, 25.0],
              [2, 1, 50.0],
              [2, 2, -50.0],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["account_id", "tx_seq", "amount", "running_balance", "pct_of_account_total"],
          rows: [
            [1, 1, 25.0, 25.0, 25.0],
            [1, 2, 75.0, 100.0, 75.0],
            [2, 1, 50.0, 50.0, 0.0],
            [2, 2, -50.0, 0.0, 0.0],
          ],
        },
      },
      {
        id: 2,
        input: {
          ledger: {
            __type__: "DataFrame",
            columns: ["account_id", "tx_seq", "amount"],
            dtypes: { account_id: "int64", tx_seq: "int64", amount: "float64" },
            rows: [
              [5, 1, 100.0],
              [5, 2, null],
              [5, 3, 200.0],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["account_id", "tx_seq", "amount", "running_balance", "pct_of_account_total"],
          rows: [
            [5, 1, 100.0, 100.0, 33.33],
            [5, 2, null, 100.0, 0.0],
            [5, 3, 200.0, 300.0, 66.67],
          ],
        },
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: {
          ledger: {
            __type__: "DataFrame",
            columns: ["account_id", "tx_seq", "amount"],
            dtypes: { account_id: "int64", tx_seq: "int64", amount: "float64" },
            rows: [],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["account_id", "tx_seq", "amount", "running_balance", "pct_of_account_total"],
          rows: [],
        },
      },
      {
        id: 102,
        input: {
          ledger: {
            __type__: "DataFrame",
            columns: ["account_id", "tx_seq", "amount"],
            dtypes: { account_id: "int64", tx_seq: "int64", amount: "float64" },
            rows: [[9, 1, null]],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["account_id", "tx_seq", "amount", "running_balance", "pct_of_account_total"],
          rows: [[9, 1, null, 0.0, 0.0]],
        },
      },
    ],
  },

  // =========================================================================
  // MODULE 5: pandas-joins-antijoins
  // =========================================================================
  {
    id: "pd-join-1",
    arena: "pandas",
    topicId: "pandas-joins-antijoins",
    title: "13. Orphaned Customers Anti-Join (indicator=True)",
    difficulty: "Easy",
    certTracks: ["swe"],
    description: `Find all \`customers\` (\`customer_id\`, \`name\`) who have **zero** matching rows in \`orders\` (\`order_id\`, \`customer_id\`).

**Trap to avoid:** \`orders\` may contain orphaned rows where \`customer_id\` is null, and \`customers\` may also have null \`customer_id\`. In SQL \`LEFT JOIN ... WHERE o.customer_id IS NULL\`, \`NULL = NULL\` never matches. Ensure null keys in \`orders\` are dropped before merging.

Return \`["customer_id", "name"]\` sorted by \`customer_id\` ascending.`,
    functionName: "find_customers_without_orders",
    executionMode: "pandas",
    forbidLoops: true,
    orderMatters: true,
    starterCode: `import pandas as pd
import numpy as np

def find_customers_without_orders(customers: pd.DataFrame, orders: pd.DataFrame) -> pd.DataFrame:
    pass
`,
    referenceSolution: `import pandas as pd
import numpy as np

def find_customers_without_orders(customers: pd.DataFrame, orders: pd.DataFrame) -> pd.DataFrame:
    cols = ["customer_id", "name"]
    if customers.empty:
        return pd.DataFrame(columns=cols)
    order_keys = orders[["customer_id"]].dropna().drop_duplicates()
    merged = customers[cols].merge(order_keys, on="customer_id", how="left", indicator=True)
    res = merged.loc[merged["_merge"] == "left_only", cols]
    return res.sort_values("customer_id", na_position="last").reset_index(drop=True)
`,
    hints: [
      "Unlike SQL where `NULL = NULL` never joins, `pd.merge()` matches `NaN` with `NaN` by default—why is that dangerous here?",
      "Extract deduplicated, non-null keys from `orders` via `orders[[\"customer_id\"]].dropna().drop_duplicates()` before merging.",
      "Perform a left merge with `indicator=True`, filter `_merge == \"left_only\"`, and sort by `customer_id` (`na_position=\"last\"`).",
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        input: {
          customers: {
            __type__: "DataFrame",
            columns: ["customer_id", "name"],
            dtypes: { customer_id: "Int64", name: "str" },
            rows: [
              [3, "Carlos"],
              [1, "Ana"],
              [2, "Bob"],
              [4, "Diana"],
            ],
          },
          orders: {
            __type__: "DataFrame",
            columns: ["order_id", "customer_id"],
            dtypes: { order_id: "int64", customer_id: "Int64" },
            rows: [
              [101, 2],
              [102, 2],
              [103, 4],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["customer_id", "name"],
          rows: [
            [1, "Ana"],
            [3, "Carlos"],
          ],
        },
      },
      {
        id: 2,
        input: {
          customers: {
            __type__: "DataFrame",
            columns: ["customer_id", "name"],
            dtypes: { customer_id: "Int64", name: "str" },
            rows: [
              [1, "Ana"],
              [null, "Guest"],
            ],
          },
          orders: {
            __type__: "DataFrame",
            columns: ["order_id", "customer_id"],
            dtypes: { order_id: "int64", customer_id: "Int64" },
            rows: [[200, null]],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["customer_id", "name"],
          rows: [
            [1, "Ana"],
            [null, "Guest"],
          ],
        },
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: {
          customers: {
            __type__: "DataFrame",
            columns: ["customer_id", "name"],
            dtypes: { customer_id: "Int64", name: "str" },
            rows: [],
          },
          orders: {
            __type__: "DataFrame",
            columns: ["order_id", "customer_id"],
            dtypes: { order_id: "int64", customer_id: "Int64" },
            rows: [[1, 1]],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["customer_id", "name"],
          rows: [],
        },
      },
      {
        id: 102,
        input: {
          customers: {
            __type__: "DataFrame",
            columns: ["customer_id", "name"],
            dtypes: { customer_id: "Int64", name: "str" },
            rows: [[1, "Ana"]],
          },
          orders: {
            __type__: "DataFrame",
            columns: ["order_id", "customer_id"],
            dtypes: { order_id: "int64", customer_id: "Int64" },
            rows: [],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["customer_id", "name"],
          rows: [[1, "Ana"]],
        },
      },
    ],
  },
  {
    id: "pd-join-2",
    arena: "pandas",
    topicId: "pandas-joins-antijoins",
    title: "14. Fan-Out Safe Revenue & Support Join",
    difficulty: "Medium",
    certTracks: ["swe"],
    description: `A customer can have multiple \`orders\` AND multiple \`tickets\` (two independent \`1:N\` relationships). Joining all three tables directly before aggregating causes a **double fan-out** that multiplies spend and ticket counts.

Pre-aggregate \`orders\` (\`order_id\`, \`customer_id\`, \`amount\`) and \`tickets\` (\`ticket_id\`, \`customer_id\`) separately, then left-join onto \`customers\` (\`customer_id\`, \`name\`) filling missing counts with \`0\` and missing \`total_spent\` with \`0.0\` (rounded to 2 decimals).

Return \`["customer_id", "name", "order_count", "total_spent", "ticket_count"]\` sorted by \`customer_id\` ascending.`,
    functionName: "customer_health_summary",
    executionMode: "pandas",
    forbidLoops: true,
    orderMatters: true,
    starterCode: `import pandas as pd
import numpy as np

def customer_health_summary(customers: pd.DataFrame, orders: pd.DataFrame, tickets: pd.DataFrame) -> pd.DataFrame:
    pass
`,
    referenceSolution: `import pandas as pd
import numpy as np

def customer_health_summary(customers: pd.DataFrame, orders: pd.DataFrame, tickets: pd.DataFrame) -> pd.DataFrame:
    cols = ["customer_id", "name", "order_count", "total_spent", "ticket_count"]
    if customers.empty:
        return pd.DataFrame(columns=cols)
    order_agg = (
        orders.dropna(subset=["customer_id"])
        .groupby("customer_id", as_index=False)
        .agg(order_count=("order_id", "count"), total_spent=("amount", "sum"))
    )
    ticket_agg = (
        tickets.dropna(subset=["customer_id"])
        .groupby("customer_id", as_index=False)
        .agg(ticket_count=("ticket_id", "count"))
    )
    res = (
        customers[["customer_id", "name"]]
        .merge(order_agg, on="customer_id", how="left", validate="one_to_one")
        .merge(ticket_agg, on="customer_id", how="left", validate="one_to_one")
        .fillna({"order_count": 0, "total_spent": 0.0, "ticket_count": 0})
    )
    res["order_count"] = res["order_count"].astype("int64")
    res["ticket_count"] = res["ticket_count"].astype("int64")
    res["total_spent"] = res["total_spent"].round(2)
    return res[cols].sort_values("customer_id").reset_index(drop=True)
`,
    hints: [
      "Why does joining `customers -> orders -> tickets` directly inflate `total_spent` and `ticket_count`?",
      "Aggregate `orders` by `customer_id` and `tickets` by `customer_id` separately (dropping null keys) into `1:1` frames first.",
      "Left-merge both aggregated frames with `validate=\"one_to_one\"`, fill missing counts/amounts with `0`, cast counts to `int64`, and round `total_spent`.",
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        input: {
          customers: {
            __type__: "DataFrame",
            columns: ["customer_id", "name"],
            dtypes: { customer_id: "int64", name: "str" },
            rows: [
              [1, "Ana"],
              [2, "Bob"],
              [3, "Cara"],
            ],
          },
          orders: {
            __type__: "DataFrame",
            columns: ["order_id", "customer_id", "amount"],
            dtypes: { order_id: "int64", customer_id: "int64", amount: "float64" },
            rows: [
              [10, 1, 100.0],
              [11, 1, 50.0],
              [12, 2, 200.0],
            ],
          },
          tickets: {
            __type__: "DataFrame",
            columns: ["ticket_id", "customer_id"],
            dtypes: { ticket_id: "int64", customer_id: "int64" },
            rows: [
              [100, 1],
              [101, 1],
              [102, 1],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["customer_id", "name", "order_count", "total_spent", "ticket_count"],
          rows: [
            [1, "Ana", 2, 150.0, 3],
            [2, "Bob", 1, 200.0, 0],
            [3, "Cara", 0, 0.0, 0],
          ],
        },
      },
      {
        id: 2,
        input: {
          customers: {
            __type__: "DataFrame",
            columns: ["customer_id", "name"],
            dtypes: { customer_id: "int64", name: "str" },
            rows: [[5, "Eli"]],
          },
          orders: {
            __type__: "DataFrame",
            columns: ["order_id", "customer_id", "amount"],
            dtypes: { order_id: "int64", customer_id: "int64", amount: "float64" },
            rows: [],
          },
          tickets: {
            __type__: "DataFrame",
            columns: ["ticket_id", "customer_id"],
            dtypes: { ticket_id: "int64", customer_id: "int64" },
            rows: [[200, 5]],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["customer_id", "name", "order_count", "total_spent", "ticket_count"],
          rows: [[5, "Eli", 0, 0.0, 1]],
        },
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: {
          customers: {
            __type__: "DataFrame",
            columns: ["customer_id", "name"],
            dtypes: { customer_id: "int64", name: "str" },
            rows: [],
          },
          orders: {
            __type__: "DataFrame",
            columns: ["order_id", "customer_id", "amount"],
            dtypes: { order_id: "int64", customer_id: "int64", amount: "float64" },
            rows: [],
          },
          tickets: {
            __type__: "DataFrame",
            columns: ["ticket_id", "customer_id"],
            dtypes: { ticket_id: "int64", customer_id: "int64" },
            rows: [],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["customer_id", "name", "order_count", "total_spent", "ticket_count"],
          rows: [],
        },
      },
      {
        id: 102,
        input: {
          customers: {
            __type__: "DataFrame",
            columns: ["customer_id", "name"],
            dtypes: { customer_id: "int64", name: "str" },
            rows: [[1, "Ana"]],
          },
          orders: {
            __type__: "DataFrame",
            columns: ["order_id", "customer_id", "amount"],
            dtypes: { order_id: "int64", customer_id: "Int64", amount: "float64" },
            rows: [[99, null, 999.0]],
          },
          tickets: {
            __type__: "DataFrame",
            columns: ["ticket_id", "customer_id"],
            dtypes: { ticket_id: "int64", customer_id: "Int64" },
            rows: [[88, null]],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["customer_id", "name", "order_count", "total_spent", "ticket_count"],
          rows: [[1, "Ana", 0, 0.0, 0]],
        },
      },
    ],
  },
  {
    id: "pd-join-3",
    arena: "pandas",
    topicId: "pandas-joins-antijoins",
    title: "15. Point-in-Time FX Rate Lookup (merge_asof)",
    difficulty: "Hard",
    certTracks: ["swe"],
    description: `Given \`trades\` (\`trade_id\`, \`currency\`, \`trade_ts\`, \`amount\`) and \`fx_rates\` (\`currency\`, \`rate_ts\`, \`usd_rate\`):
For each trade, attach the most recent \`usd_rate\` for the **same \`currency\`** where \`rate_ts <= trade_ts\` (\`pd.merge_asof(..., direction="backward")\`), and compute \`usd_amount = round(amount * usd_rate, 2)\` (or \`NaN\`/\`null\` if no prior rate exists).

**Pandas 3.0 note:** Ensure both \`trade_ts\` and \`rate_ts\` are converted to identical \`datetime64[ns]\` resolution and sorted globally ascending before \`merge_asof\`.

Return \`["trade_id", "currency", "usd_amount"]\` sorted by \`trade_id\` ascending.`,
    functionName: "convert_trades_to_usd",
    executionMode: "pandas",
    forbidLoops: true,
    orderMatters: true,
    starterCode: `import pandas as pd
import numpy as np

def convert_trades_to_usd(trades: pd.DataFrame, fx_rates: pd.DataFrame) -> pd.DataFrame:
    pass
`,
    referenceSolution: `import pandas as pd
import numpy as np

def convert_trades_to_usd(trades: pd.DataFrame, fx_rates: pd.DataFrame) -> pd.DataFrame:
    cols = ["trade_id", "currency", "usd_amount"]
    if trades.empty:
        return pd.DataFrame(columns=cols)
    if fx_rates.empty:
        out = trades[["trade_id", "currency"]].copy()
        out["usd_amount"] = np.nan
        return out.sort_values("trade_id").reset_index(drop=True)
    t = trades.copy()
    fx = fx_rates.copy()
    t["trade_ts"] = pd.to_datetime(t["trade_ts"], format="ISO8601").astype("datetime64[ns]")
    fx["rate_ts"] = pd.to_datetime(fx["rate_ts"], format="ISO8601").astype("datetime64[ns]")
    t["currency"] = t["currency"].astype("string")
    fx["currency"] = fx["currency"].astype("string")
    t = t.sort_values("trade_ts").reset_index(drop=True)
    fx = fx.sort_values("rate_ts").reset_index(drop=True)
    merged = pd.merge_asof(
        t,
        fx,
        left_on="trade_ts",
        right_on="rate_ts",
        by="currency",
        direction="backward",
    )
    merged["usd_amount"] = (merged["amount"] * merged["usd_rate"]).round(2)
    return merged[cols].sort_values("trade_id").reset_index(drop=True)
`,
    hints: [
      "Handle empty `trades` or empty `fx_rates` explicitly before calling `pd.merge_asof()`.",
      "Normalize both timestamp columns to identical `datetime64[ns]` dtype (Pandas 3.0 may infer `[s]` vs `[us]`/`[ns]`) and both `currency` columns to `string`.",
      "Sort `trades` globally by `trade_ts` and `fx_rates` globally by `rate_ts` (not by `currency` first!), then call `pd.merge_asof(..., by=\"currency\", direction=\"backward\")`.",
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        input: {
          trades: {
            __type__: "DataFrame",
            columns: ["trade_id", "currency", "trade_ts", "amount"],
            dtypes: { trade_id: "int64", currency: "str", trade_ts: "str", amount: "float64" },
            rows: [
              [2, "EUR", "2026-10-01 11:30:00", 100.0],
              [1, "EUR", "2026-10-01 09:30:00", 100.0],
              [3, "GBP", "2026-10-01 08:00:00", 50.0],
            ],
          },
          fx_rates: {
            __type__: "DataFrame",
            columns: ["currency", "rate_ts", "usd_rate"],
            dtypes: { currency: "str", rate_ts: "str", usd_rate: "float64" },
            rows: [
              ["EUR", "2026-10-01 11:00:00", 1.12],
              ["EUR", "2026-10-01 09:00:00", 1.08],
              ["GBP", "2026-10-01 09:00:00", 1.25],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["trade_id", "currency", "usd_amount"],
          rows: [
            [1, "EUR", 108.0],
            [2, "EUR", 112.0],
            [3, "GBP", null],
          ],
        },
      },
      {
        id: 2,
        input: {
          trades: {
            __type__: "DataFrame",
            columns: ["trade_id", "currency", "trade_ts", "amount"],
            dtypes: { trade_id: "int64", currency: "str", trade_ts: "str", amount: "float64" },
            rows: [[10, "JPY", "2026-10-01 10:00:00", 1000.0]],
          },
          fx_rates: {
            __type__: "DataFrame",
            columns: ["currency", "rate_ts", "usd_rate"],
            dtypes: { currency: "str", rate_ts: "str", usd_rate: "float64" },
            rows: [["JPY", "2026-10-01 10:00:00", 0.0067]],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["trade_id", "currency", "usd_amount"],
          rows: [[10, "JPY", 6.7]],
        },
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: {
          trades: {
            __type__: "DataFrame",
            columns: ["trade_id", "currency", "trade_ts", "amount"],
            dtypes: { trade_id: "int64", currency: "str", trade_ts: "str", amount: "float64" },
            rows: [],
          },
          fx_rates: {
            __type__: "DataFrame",
            columns: ["currency", "rate_ts", "usd_rate"],
            dtypes: { currency: "str", rate_ts: "str", usd_rate: "float64" },
            rows: [["EUR", "2026-10-01 09:00:00", 1.1]],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["trade_id", "currency", "usd_amount"],
          rows: [],
        },
      },
      {
        id: 102,
        input: {
          trades: {
            __type__: "DataFrame",
            columns: ["trade_id", "currency", "trade_ts", "amount"],
            dtypes: { trade_id: "int64", currency: "str", trade_ts: "str", amount: "float64" },
            rows: [[1, "EUR", "2026-10-01 09:00:00", 100.0]],
          },
          fx_rates: {
            __type__: "DataFrame",
            columns: ["currency", "rate_ts", "usd_rate"],
            dtypes: { currency: "str", rate_ts: "str", usd_rate: "float64" },
            rows: [],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["trade_id", "currency", "usd_amount"],
          rows: [[1, "EUR", null]],
        },
      },
    ],
  },

  // =========================================================================
  // MODULE 6: pandas-reshaping-pivots
  // =========================================================================
  {
    id: "pd-reshp-1",
    arena: "pandas",
    topicId: "pandas-reshaping-pivots",
    title: "16. Quarterly Sales Pivot with Fixed Schema",
    difficulty: "Easy",
    certTracks: ["python-basic", "swe"],
    description: `Given \`sales\` (\`region\`, \`quarter\`, \`revenue\`) where \`quarter\` is a subset of \`["Q1", "Q2", "Q3", "Q4"]\`:
Pivot from Long to Wide summing \`revenue\` per \`region\` and \`quarter\`.
- Always output all columns \`["region", "Q1", "Q2", "Q3", "Q4"]\`, even if some quarters are absent in the input.
- Fill missing cells with \`0.0\` and round values to 2 decimals.
- Sort by \`region\` ascending.`,
    functionName: "pivot_quarterly_revenue",
    executionMode: "pandas",
    forbidLoops: true,
    orderMatters: true,
    starterCode: `import pandas as pd
import numpy as np

def pivot_quarterly_revenue(sales: pd.DataFrame) -> pd.DataFrame:
    pass
`,
    referenceSolution: `import pandas as pd
import numpy as np

def pivot_quarterly_revenue(sales: pd.DataFrame) -> pd.DataFrame:
    quarters = ["Q1", "Q2", "Q3", "Q4"]
    cols = ["region", *quarters]
    if sales.empty:
        return pd.DataFrame(columns=cols)
    pivoted = pd.pivot_table(
        sales,
        index="region",
        columns="quarter",
        values="revenue",
        aggfunc="sum",
        fill_value=0.0,
    )
    pivoted = pivoted.reindex(columns=quarters, fill_value=0.0).round(2).reset_index()
    pivoted.columns.name = None
    return pivoted[cols].sort_values("region").reset_index(drop=True)
`,
    hints: [
      "Why can `df.pivot(...)` fail here if two rows share the same `(region, quarter)`, and what happens if `" + '"Q3"' + "` is absent from input?",
      "Use `pd.pivot_table(..., index=\"region\", columns=\"quarter\", values=\"revenue\", aggfunc=\"sum\", fill_value=0.0)`.",
      "Chain `.reindex(columns=[\"Q1\", \"Q2\", \"Q3\", \"Q4\"], fill_value=0.0).round(2).reset_index()`, clear `columns.name = None`, and sort by `region`.",
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        input: {
          sales: {
            __type__: "DataFrame",
            columns: ["region", "quarter", "revenue"],
            dtypes: { region: "str", quarter: "str", revenue: "float64" },
            rows: [
              ["NA", "Q1", 100.0],
              ["NA", "Q1", 50.0],
              ["EMEA", "Q4", 200.0],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["region", "Q1", "Q2", "Q3", "Q4"],
          rows: [
            ["EMEA", 0.0, 0.0, 0.0, 200.0],
            ["NA", 150.0, 0.0, 0.0, 0.0],
          ],
        },
      },
      {
        id: 2,
        input: {
          sales: {
            __type__: "DataFrame",
            columns: ["region", "quarter", "revenue"],
            dtypes: { region: "str", quarter: "str", revenue: "float64" },
            rows: [["LATAM", "Q2", 42.126]],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["region", "Q1", "Q2", "Q3", "Q4"],
          rows: [["LATAM", 0.0, 42.13, 0.0, 0.0]],
        },
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: {
          sales: {
            __type__: "DataFrame",
            columns: ["region", "quarter", "revenue"],
            dtypes: { region: "str", quarter: "str", revenue: "float64" },
            rows: [],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["region", "Q1", "Q2", "Q3", "Q4"],
          rows: [],
        },
      },
      {
        id: 102,
        input: {
          sales: {
            __type__: "DataFrame",
            columns: ["region", "quarter", "revenue"],
            dtypes: { region: "str", quarter: "str", revenue: "float64" },
            rows: [
              ["APAC", "Q1", null],
              ["APAC", "Q3", 10.0],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["region", "Q1", "Q2", "Q3", "Q4"],
          rows: [["APAC", 0.0, 0.0, 10.0, 0.0]],
        },
      },
    ],
  },
  {
    id: "pd-reshp-2",
    arena: "pandas",
    topicId: "pandas-reshaping-pivots",
    title: "17. Unpivot Wide Metrics to Long Schema (melt)",
    difficulty: "Medium",
    certTracks: ["python-basic", "swe"],
    description: `Given a wide DataFrame \`wide_df\` with columns \`["store_id", "Q1", "Q2", "Q3", "Q4"]\`:
Unpivot (\`melt\`) the quarterly columns into a tidy schema \`["store_id", "quarter", "revenue"]\`:
- Drop rows where \`revenue\` is null.
- Round \`revenue\` to 2 decimals.
- Sort by \`store_id\` ascending, then \`quarter\` ascending.`,
    functionName: "unpivot_quarterly_metrics",
    executionMode: "pandas",
    forbidLoops: true,
    orderMatters: true,
    starterCode: `import pandas as pd
import numpy as np

def unpivot_quarterly_metrics(wide_df: pd.DataFrame) -> pd.DataFrame:
    pass
`,
    referenceSolution: `import pandas as pd
import numpy as np

def unpivot_quarterly_metrics(wide_df: pd.DataFrame) -> pd.DataFrame:
    cols = ["store_id", "quarter", "revenue"]
    if wide_df.empty:
        return pd.DataFrame(columns=cols)
    melted = wide_df.melt(
        id_vars=["store_id"],
        value_vars=["Q1", "Q2", "Q3", "Q4"],
        var_name="quarter",
        value_name="revenue",
    )
    melted = melted.dropna(subset=["revenue"]).copy()
    if melted.empty:
        return pd.DataFrame(columns=cols)
    melted["revenue"] = melted["revenue"].round(2)
    return melted[cols].sort_values(["store_id", "quarter"]).reset_index(drop=True)
`,
    hints: [
      "Think about empty inputs and rows where all four quarterly columns are `NaN`.",
      "Unpivot with `wide_df.melt(id_vars=[\"store_id\"], value_vars=[\"Q1\", \"Q2\", \"Q3\", \"Q4\"], var_name=\"quarter\", value_name=\"revenue\")`.",
      "Drop null `revenue` rows via `.dropna(subset=[\"revenue\"])`, round to 2 decimals, and sort by `[\"store_id\", \"quarter\"]`.",
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        input: {
          wide_df: {
            __type__: "DataFrame",
            columns: ["store_id", "Q1", "Q2", "Q3", "Q4"],
            dtypes: { store_id: "int64", Q1: "float64", Q2: "float64", Q3: "float64", Q4: "float64" },
            rows: [
              [2, 10.0, null, 30.0, null],
              [1, null, 50.0, null, 80.0],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["store_id", "quarter", "revenue"],
          rows: [
            [1, "Q2", 50.0],
            [1, "Q4", 80.0],
            [2, "Q1", 10.0],
            [2, "Q3", 30.0],
          ],
        },
      },
      {
        id: 2,
        input: {
          wide_df: {
            __type__: "DataFrame",
            columns: ["store_id", "Q1", "Q2", "Q3", "Q4"],
            dtypes: { store_id: "int64", Q1: "float64", Q2: "float64", Q3: "float64", Q4: "float64" },
            rows: [[5, null, null, null, null]],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["store_id", "quarter", "revenue"],
          rows: [],
        },
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: {
          wide_df: {
            __type__: "DataFrame",
            columns: ["store_id", "Q1", "Q2", "Q3", "Q4"],
            dtypes: { store_id: "int64", Q1: "float64", Q2: "float64", Q3: "float64", Q4: "float64" },
            rows: [],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["store_id", "quarter", "revenue"],
          rows: [],
        },
      },
      {
        id: 102,
        input: {
          wide_df: {
            __type__: "DataFrame",
            columns: ["store_id", "Q1", "Q2", "Q3", "Q4"],
            dtypes: { store_id: "int64", Q1: "float64", Q2: "float64", Q3: "float64", Q4: "float64" },
            rows: [[1, 1.234, 2.346, 3.0, 4.0]],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["store_id", "quarter", "revenue"],
          rows: [
            [1, "Q1", 1.23],
            [1, "Q2", 2.35],
            [1, "Q3", 3.0],
            [1, "Q4", 4.0],
          ],
        },
      },
    ],
  },
  {
    id: "pd-reshp-3",
    arena: "pandas",
    topicId: "pandas-reshaping-pivots",
    title: "18. Tag Explosion & Unique Article Count",
    difficulty: "Medium",
    certTracks: ["python-basic", "swe"],
    description: `Given \`articles\` (\`article_id\`, \`tags\`) where \`tags\` is a comma-separated string (e.g. \`"sql, pandas, sql"\`) or null/empty:
1. Split \`tags\` by \`","\` and normalize to 1NF via \`.explode()\`.
2. Strip whitespace and drop empty or null tags.
3. Count **unique** \`article_id\` per \`tag\`.

Return \`["tag", "article_count"]\` sorted by \`article_count\` descending, then \`tag\` ascending.`,
    functionName: "count_article_tags",
    executionMode: "pandas",
    forbidLoops: true,
    orderMatters: true,
    starterCode: `import pandas as pd
import numpy as np

def count_article_tags(articles: pd.DataFrame) -> pd.DataFrame:
    pass
`,
    referenceSolution: `import pandas as pd
import numpy as np

def count_article_tags(articles: pd.DataFrame) -> pd.DataFrame:
    cols = ["tag", "article_count"]
    if articles.empty:
        return pd.DataFrame(columns=cols)
    df = articles[["article_id", "tags"]].dropna(subset=["tags"]).copy()
    if df.empty:
        return pd.DataFrame(columns=cols)
    df["tag"] = df["tags"].astype("string").str.split(",")
    df = df.explode("tag")
    df["tag"] = df["tag"].astype("string").str.strip()
    df = df.loc[df["tag"].notna() & (df["tag"] != "")]
    if df.empty:
        return pd.DataFrame(columns=cols)
    res = (
        df.groupby("tag", as_index=False)["article_id"]
        .nunique()
        .rename(columns={"article_id": "article_count"})
    )
    return res[cols].sort_values(["article_count", "tag"], ascending=[False, True]).reset_index(drop=True)
`,
    hints: [
      "An article can list the same tag twice (e.g., `\"sql, pandas, sql\"`)—what is the difference between `.value_counts()` and `.nunique()`?",
      "Drop null `tags`, split with `.astype(\"string\").str.split(\",\")`, and normalize to 1NF using `.explode(\"tag\")`.",
      "Strip whitespace, drop empty tags, group by `tag` with `article_id` `.nunique()`, and sort by `[\"article_count\", \"tag\"]` (`[False, True]`).",
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        input: {
          articles: {
            __type__: "DataFrame",
            columns: ["article_id", "tags"],
            dtypes: { article_id: "int64", tags: "str" },
            rows: [
              [1, "sql, pandas, sql"],
              [2, "pandas, etl"],
              [3, "gcp, "],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["tag", "article_count"],
          rows: [
            ["pandas", 2],
            ["etl", 1],
            ["gcp", 1],
            ["sql", 1],
          ],
        },
      },
      {
        id: 2,
        input: {
          articles: {
            __type__: "DataFrame",
            columns: ["article_id", "tags"],
            dtypes: { article_id: "int64", tags: "str" },
            rows: [
              [10, null],
              [11, "  ,  "],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["tag", "article_count"],
          rows: [],
        },
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: {
          articles: {
            __type__: "DataFrame",
            columns: ["article_id", "tags"],
            dtypes: { article_id: "int64", tags: "str" },
            rows: [],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["tag", "article_count"],
          rows: [],
        },
      },
      {
        id: 102,
        input: {
          articles: {
            __type__: "DataFrame",
            columns: ["article_id", "tags"],
            dtypes: { article_id: "int64", tags: "str" },
            rows: [
              [1, "b,a"],
              [2, "a,b"],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["tag", "article_count"],
          rows: [
            ["a", 2],
            ["b", 2],
          ],
        },
      },
    ],
  },

  // =========================================================================
  // MODULE 7: pandas-timeseries-rolling
  // =========================================================================
  {
    id: "pd-ts-1",
    arena: "pandas",
    topicId: "pandas-timeseries-rolling",
    title: "19. 3-Observation Rolling Average per Sensor",
    difficulty: "Medium",
    certTracks: ["problem-solving", "swe"],
    description: `Given \`readings\` (\`sensor_id\`, \`reading_date\` in \`"YYYY-MM-DD"\`, \`value\`):
Sort by \`(sensor_id, reading_date)\` ascending and compute a **3-observation rolling mean** (\`window=3, min_periods=1\`) partitioned by \`sensor_id\`, rounded to 2 decimals.

Return \`["sensor_id", "reading_date", "rolling_avg_3"]\` sorted by \`sensor_id\` ascending, \`reading_date\` ascending.`,
    functionName: "sensor_rolling_avg",
    executionMode: "pandas",
    forbidLoops: true,
    orderMatters: true,
    starterCode: `import pandas as pd
import numpy as np

def sensor_rolling_avg(readings: pd.DataFrame) -> pd.DataFrame:
    pass
`,
    referenceSolution: `import pandas as pd
import numpy as np

def sensor_rolling_avg(readings: pd.DataFrame) -> pd.DataFrame:
    cols = ["sensor_id", "reading_date", "rolling_avg_3"]
    if readings.empty:
        return pd.DataFrame(columns=cols)
    df = readings.copy()
    df["_dt"] = pd.to_datetime(df["reading_date"], format="ISO8601")
    df = df.sort_values(["sensor_id", "_dt"]).reset_index(drop=True)
    rolled = (
        df.groupby("sensor_id")["value"]
        .rolling(window=3, min_periods=1)
        .mean()
        .reset_index(level=0, drop=True)
    )
    df["rolling_avg_3"] = rolled.round(2)
    df["reading_date"] = df["_dt"].dt.strftime("%Y-%m-%d")
    return df[cols]
`,
    hints: [
      "What happens to `.rolling(3)` if input dates for a sensor are unsorted or if `min_periods` defaults to `3`?",
      "Parse dates, sort by `[\"sensor_id\", \"_dt\"]`, and `.reset_index(drop=True)` before calling `.groupby(\"sensor_id\")[\"value\"].rolling(window=3, min_periods=1).mean()`.",
      "Drop the outer group level with `.reset_index(level=0, drop=True)`, round to 2 decimals, and format `reading_date` back to `\"%Y-%m-%d\"`.",
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        input: {
          readings: {
            __type__: "DataFrame",
            columns: ["sensor_id", "reading_date", "value"],
            dtypes: { sensor_id: "str", reading_date: "str", value: "float64" },
            rows: [
              ["S1", "2026-10-03", 30.0],
              ["S1", "2026-10-01", 10.0],
              ["S1", "2026-10-02", 20.0],
              ["S1", "2026-10-04", 40.0],
              ["S2", "2026-10-01", 100.0],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["sensor_id", "reading_date", "rolling_avg_3"],
          rows: [
            ["S1", "2026-10-01", 10.0],
            ["S1", "2026-10-02", 15.0],
            ["S1", "2026-10-03", 20.0],
            ["S1", "2026-10-04", 30.0],
            ["S2", "2026-10-01", 100.0],
          ],
        },
      },
      {
        id: 2,
        input: {
          readings: {
            __type__: "DataFrame",
            columns: ["sensor_id", "reading_date", "value"],
            dtypes: { sensor_id: "str", reading_date: "str", value: "float64" },
            rows: [
              ["A", "2026-10-01", 10.0],
              ["A", "2026-10-02", null],
              ["A", "2026-10-03", 20.0],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["sensor_id", "reading_date", "rolling_avg_3"],
          rows: [
            ["A", "2026-10-01", 10.0],
            ["A", "2026-10-02", 10.0],
            ["A", "2026-10-03", 15.0],
          ],
        },
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: {
          readings: {
            __type__: "DataFrame",
            columns: ["sensor_id", "reading_date", "value"],
            dtypes: { sensor_id: "str", reading_date: "str", value: "float64" },
            rows: [],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["sensor_id", "reading_date", "rolling_avg_3"],
          rows: [],
        },
      },
      {
        id: 102,
        input: {
          readings: {
            __type__: "DataFrame",
            columns: ["sensor_id", "reading_date", "value"],
            dtypes: { sensor_id: "str", reading_date: "str", value: "float64" },
            rows: [["X", "2026-10-01", null]],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["sensor_id", "reading_date", "rolling_avg_3"],
          rows: [["X", "2026-10-01", null]],
        },
      },
    ],
  },
  {
    id: "pd-ts-2",
    arena: "pandas",
    topicId: "pandas-timeseries-rolling",
    title: "20. Calendar Gap-Filling & Daily Resample",
    difficulty: "Medium",
    certTracks: ["problem-solving", "swe"],
    description: `Given \`orders\` (\`order_date\` in \`"YYYY-MM-DD"\`, \`amount\`):
Aggregate total \`daily_revenue\` per day and **fill every missing calendar day** between \`min(order_date)\` and \`max(order_date)\` with \`0.0\`.
- Round \`daily_revenue\` to 2 decimals.
- Return \`["order_date", "daily_revenue"]\` with \`order_date\` formatted as \`"YYYY-MM-DD"\`, sorted ascending.
- If \`orders\` is empty, return an empty DataFrame with those exact columns.`,
    functionName: "daily_revenue_complete",
    executionMode: "pandas",
    forbidLoops: true,
    orderMatters: true,
    starterCode: `import pandas as pd
import numpy as np

def daily_revenue_complete(orders: pd.DataFrame) -> pd.DataFrame:
    pass
`,
    referenceSolution: `import pandas as pd
import numpy as np

def daily_revenue_complete(orders: pd.DataFrame) -> pd.DataFrame:
    cols = ["order_date", "daily_revenue"]
    if orders.empty:
        return pd.DataFrame(columns=cols)
    df = orders.copy()
    df["order_date"] = pd.to_datetime(df["order_date"], format="ISO8601")
    daily = df.groupby("order_date")["amount"].sum()
    full_idx = pd.date_range(daily.index.min(), daily.index.max(), freq="D")
    res = (
        daily.reindex(full_idx, fill_value=0.0)
        .round(2)
        .rename_axis("order_date")
        .reset_index(name="daily_revenue")
    )
    res["order_date"] = res["order_date"].dt.strftime("%Y-%m-%d")
    return res[cols]
`,
    hints: [
      "If `orders` only has transactions on Oct 1 and Oct 3, how do you materialize Oct 2 with `0.0` revenue?",
      "Convert `order_date` to datetime and sum `amount` per day via `.groupby(\"order_date\")[\"amount\"].sum()`.",
      "Build `pd.date_range(daily.index.min(), daily.index.max(), freq=\"D\")`, `.reindex(full_idx, fill_value=0.0).round(2)`, and format dates as `\"%Y-%m-%d\"`.",
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        input: {
          orders: {
            __type__: "DataFrame",
            columns: ["order_date", "amount"],
            dtypes: { order_date: "str", amount: "float64" },
            rows: [
              ["2026-10-03", 40.0],
              ["2026-10-01", 10.0],
              ["2026-10-01", 15.5],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["order_date", "daily_revenue"],
          rows: [
            ["2026-10-01", 25.5],
            ["2026-10-02", 0.0],
            ["2026-10-03", 40.0],
          ],
        },
      },
      {
        id: 2,
        input: {
          orders: {
            __type__: "DataFrame",
            columns: ["order_date", "amount"],
            dtypes: { order_date: "str", amount: "float64" },
            rows: [["2026-10-05", 99.9]],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["order_date", "daily_revenue"],
          rows: [["2026-10-05", 99.9]],
        },
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: {
          orders: {
            __type__: "DataFrame",
            columns: ["order_date", "amount"],
            dtypes: { order_date: "str", amount: "float64" },
            rows: [],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["order_date", "daily_revenue"],
          rows: [],
        },
      },
      {
        id: 102,
        input: {
          orders: {
            __type__: "DataFrame",
            columns: ["order_date", "amount"],
            dtypes: { order_date: "str", amount: "float64" },
            rows: [
              ["2026-10-01", null],
              ["2026-10-03", 12.0],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["order_date", "daily_revenue"],
          rows: [
            ["2026-10-01", 0.0],
            ["2026-10-02", 0.0],
            ["2026-10-03", 12.0],
          ],
        },
      },
    ],
  },
  {
    id: "pd-ts-3",
    arena: "pandas",
    topicId: "pandas-timeseries-rolling",
    title: "21. Vectorized User Sessionization (Gaps & Islands)",
    difficulty: "Hard",
    certTracks: ["problem-solving", "swe"],
    description: `Given clickstream \`events\` (\`user_id\`, \`event_id\`, \`event_ts\` ISO timestamp):
Sort events by \`(user_id, event_ts, event_id)\` ascending. For each \`user_id\`, assign a 1-based \`session_num\` where a **new session** starts on the user's first event OR whenever the gap from the previous event is **strictly greater than 30 minutes** (\`> 30 min\`).

Return \`["user_id", "event_id", "session_num"]\` sorted by \`user_id\`, \`event_ts\`, \`event_id\` ascending.`,
    functionName: "assign_session_ids",
    executionMode: "pandas",
    forbidLoops: true,
    orderMatters: true,
    starterCode: `import pandas as pd
import numpy as np

def assign_session_ids(events: pd.DataFrame) -> pd.DataFrame:
    pass
`,
    referenceSolution: `import pandas as pd
import numpy as np

def assign_session_ids(events: pd.DataFrame) -> pd.DataFrame:
    cols = ["user_id", "event_id", "session_num"]
    if events.empty:
        return pd.DataFrame(columns=cols)
    df = events.copy()
    df["_ts"] = pd.to_datetime(df["event_ts"], format="ISO8601").astype("datetime64[ns]")
    df = df.sort_values(["user_id", "_ts", "event_id"]).reset_index(drop=True)
    gap = df.groupby("user_id")["_ts"].diff()
    new_sess = gap.isna() | (gap > pd.Timedelta(minutes=30))
    df["session_num"] = new_sess.groupby(df["user_id"]).cumsum().astype("int64")
    return df[cols]
`,
    hints: [
      "Notice tie-breaking: if two events for the same user share the exact same `event_ts`, why must `event_id` be in the sort key?",
      "Parse `event_ts`, sort by `[\"user_id\", \"_ts\", \"event_id\"]`, and compute per-user inter-event gaps with `.groupby(\"user_id\")[\"_ts\"].diff()`.",
      "Flag new sessions where `gap.isna() | (gap > pd.Timedelta(minutes=30))`, then take `.groupby(df[\"user_id\"]).cumsum().astype(\"int64\")`.",
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        input: {
          events: {
            __type__: "DataFrame",
            columns: ["user_id", "event_id", "event_ts"],
            dtypes: { user_id: "int64", event_id: "int64", event_ts: "str" },
            rows: [
              [1, 102, "2026-10-01 10:30:00"],
              [1, 101, "2026-10-01 10:00:00"],
              [1, 103, "2026-10-01 11:00:01"],
              [2, 201, "2026-10-01 09:00:00"],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["user_id", "event_id", "session_num"],
          rows: [
            [1, 101, 1],
            [1, 102, 1],
            [1, 103, 2],
            [2, 201, 1],
          ],
        },
      },
      {
        id: 2,
        input: {
          events: {
            __type__: "DataFrame",
            columns: ["user_id", "event_id", "event_ts"],
            dtypes: { user_id: "int64", event_id: "int64", event_ts: "str" },
            rows: [
              [5, 2, "2026-10-01 08:00:00"],
              [5, 1, "2026-10-01 08:00:00"],
              [5, 3, "2026-10-01 09:00:00"],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["user_id", "event_id", "session_num"],
          rows: [
            [5, 1, 1],
            [5, 2, 1],
            [5, 3, 2],
          ],
        },
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: {
          events: {
            __type__: "DataFrame",
            columns: ["user_id", "event_id", "event_ts"],
            dtypes: { user_id: "int64", event_id: "int64", event_ts: "str" },
            rows: [],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["user_id", "event_id", "session_num"],
          rows: [],
        },
      },
      {
        id: 102,
        input: {
          events: {
            __type__: "DataFrame",
            columns: ["user_id", "event_id", "event_ts"],
            dtypes: { user_id: "int64", event_id: "int64", event_ts: "str" },
            rows: [
              [7, 1, "2026-10-01 12:00:00"],
              [7, 2, "2026-10-01 12:31:00"],
              [7, 3, "2026-10-01 13:02:00"],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["user_id", "event_id", "session_num"],
          rows: [
            [7, 1, 1],
            [7, 2, 2],
            [7, 3, 3],
          ],
        },
      },
    ],
  },

  // =========================================================================
  // MODULE 8: pandas-nulls-memory-perf
  // =========================================================================
  {
    id: "pd-perf-1",
    arena: "pandas",
    topicId: "pandas-nulls-memory-perf",
    title: "22. Vectorized Coalesce & Safe ROAS Ratio",
    difficulty: "Easy",
    certTracks: ["python-basic", "swe"],
    description: `Translate this SQL \`COALESCE\` + \`NULLIF\` expression into vectorized Pandas on \`campaigns\` (\`campaign_id\`, \`override_spend\`, \`base_spend\`, \`revenue\`):
- \`effective_spend = ROUND(COALESCE(override_spend, base_spend, 0.0), 2)\`
- \`roas = ROUND(COALESCE(COALESCE(revenue, 0.0) / NULLIF(effective_spend, 0.0), 0.0), 2)\`

Return \`["campaign_id", "effective_spend", "roas"]\` sorted by \`campaign_id\` ascending.`,
    functionName: "compute_unit_economics",
    executionMode: "pandas",
    forbidLoops: true,
    orderMatters: true,
    starterCode: `import pandas as pd
import numpy as np

def compute_unit_economics(campaigns: pd.DataFrame) -> pd.DataFrame:
    pass
`,
    referenceSolution: `import pandas as pd
import numpy as np

def compute_unit_economics(campaigns: pd.DataFrame) -> pd.DataFrame:
    cols = ["campaign_id", "effective_spend", "roas"]
    if campaigns.empty:
        return pd.DataFrame(columns=cols)
    df = campaigns.copy()
    eff = df["override_spend"].combine_first(df["base_spend"]).fillna(0.0).round(2)
    rev = df["revenue"].fillna(0.0)
    roas = np.where(eff > 0.0, (rev / eff).round(2), 0.0)
    df["effective_spend"] = eff
    df["roas"] = roas
    return df[cols].sort_values("campaign_id").reset_index(drop=True)
`,
    hints: [
      "How do you express `COALESCE(override_spend, base_spend, 0.0)` across columns without `apply(axis=1)`?",
      "Chain `df[\"override_spend\"].combine_first(df[\"base_spend\"]).fillna(0.0).round(2)` to compute `effective_spend`.",
      "Guard against `effective_spend == 0` (SQL `NULLIF(..., 0)`) using `np.where(eff > 0.0, (rev / eff).round(2), 0.0)`.",
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        input: {
          campaigns: {
            __type__: "DataFrame",
            columns: ["campaign_id", "override_spend", "base_spend", "revenue"],
            dtypes: { campaign_id: "int64", override_spend: "float64", base_spend: "float64", revenue: "float64" },
            rows: [
              [3, null, null, 100.0],
              [1, 50.0, 100.0, 200.0],
              [2, null, 80.0, 200.0],
              [4, 0.0, 100.0, 50.0],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["campaign_id", "effective_spend", "roas"],
          rows: [
            [1, 50.0, 4.0],
            [2, 80.0, 2.5],
            [3, 0.0, 0.0],
            [4, 0.0, 0.0],
          ],
        },
      },
      {
        id: 2,
        input: {
          campaigns: {
            __type__: "DataFrame",
            columns: ["campaign_id", "override_spend", "base_spend", "revenue"],
            dtypes: { campaign_id: "int64", override_spend: "float64", base_spend: "float64", revenue: "float64" },
            rows: [[10, null, 30.0, null]],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["campaign_id", "effective_spend", "roas"],
          rows: [[10, 30.0, 0.0]],
        },
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: {
          campaigns: {
            __type__: "DataFrame",
            columns: ["campaign_id", "override_spend", "base_spend", "revenue"],
            dtypes: { campaign_id: "int64", override_spend: "float64", base_spend: "float64", revenue: "float64" },
            rows: [],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["campaign_id", "effective_spend", "roas"],
          rows: [],
        },
      },
      {
        id: 102,
        input: {
          campaigns: {
            __type__: "DataFrame",
            columns: ["campaign_id", "override_spend", "base_spend", "revenue"],
            dtypes: { campaign_id: "int64", override_spend: "float64", base_spend: "float64", revenue: "float64" },
            rows: [[1, null, 0.0, null]],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["campaign_id", "effective_spend", "roas"],
          rows: [[1, 0.0, 0.0]],
        },
      },
    ],
  },
  {
    id: "pd-perf-2",
    arena: "pandas",
    topicId: "pandas-nulls-memory-perf",
    title: "23. Memory-Safe Category & Numeric Downcasting",
    difficulty: "Medium",
    certTracks: ["python-basic", "swe"],
    description: `Given \`df\` (\`event_id\`, \`event_type\`, \`status_code\`, \`amount\`):
Downcast columns cleanly without losing values or crashing on empty DataFrames:
- \`event_id\`: \`pd.to_numeric(..., downcast="integer")\`
- \`event_type\`: convert to \`"category"\`
- \`status_code\`: \`pd.to_numeric(..., downcast="integer")\`
- \`amount\`: \`pd.to_numeric(..., downcast="float")\`

Return \`["event_id", "event_type", "status_code", "amount"]\` sorted by \`event_id\` ascending.`,
    functionName: "compact_event_frame",
    executionMode: "pandas",
    forbidLoops: true,
    orderMatters: true,
    starterCode: `import pandas as pd
import numpy as np

def compact_event_frame(df: pd.DataFrame) -> pd.DataFrame:
    pass
`,
    referenceSolution: `import pandas as pd
import numpy as np

def compact_event_frame(df: pd.DataFrame) -> pd.DataFrame:
    cols = ["event_id", "event_type", "status_code", "amount"]
    out = df[cols].copy()
    out["event_id"] = pd.to_numeric(out["event_id"], downcast="integer")
    out["event_type"] = out["event_type"].astype("category")
    out["status_code"] = pd.to_numeric(out["status_code"], downcast="integer")
    out["amount"] = pd.to_numeric(out["amount"], downcast="float")
    return out.sort_values("event_id").reset_index(drop=True)
`,
    hints: [
      "What happens if you call `downcast=\"integer\"` on an empty column or a column containing nulls?",
      "Copy only the target columns `[\"event_id\", \"event_type\", \"status_code\", \"amount\"]` first so CoW isolation holds cleanly.",
      "Apply `pd.to_numeric(..., downcast=\"integer\")` / `downcast=\"float\"` and `.astype(\"category\")`, then sort by `event_id` and reset index.",
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        input: {
          df: {
            __type__: "DataFrame",
            columns: ["event_id", "event_type", "status_code", "amount"],
            dtypes: { event_id: "int64", event_type: "str", status_code: "int64", amount: "float64" },
            rows: [
              [2, "purchase", 200, 12.5],
              [1, "click", 200, 0.0],
              [3, "click", 404, 25.25],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["event_id", "event_type", "status_code", "amount"],
          rows: [
            [1, "click", 200, 0.0],
            [2, "purchase", 200, 12.5],
            [3, "click", 404, 25.25],
          ],
        },
      },
      {
        id: 2,
        input: {
          df: {
            __type__: "DataFrame",
            columns: ["event_id", "event_type", "status_code", "amount"],
            dtypes: { event_id: "int64", event_type: "str", status_code: "int64", amount: "float64" },
            rows: [
              [10, null, 500, null],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["event_id", "event_type", "status_code", "amount"],
          rows: [
            [10, null, 500, null],
          ],
        },
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: {
          df: {
            __type__: "DataFrame",
            columns: ["event_id", "event_type", "status_code", "amount"],
            dtypes: { event_id: "int64", event_type: "str", status_code: "int64", amount: "float64" },
            rows: [],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["event_id", "event_type", "status_code", "amount"],
          rows: [],
        },
      },
      {
        id: 102,
        input: {
          df: {
            __type__: "DataFrame",
            columns: ["event_id", "event_type", "status_code", "amount"],
            dtypes: { event_id: "int64", event_type: "str", status_code: "int64", amount: "float64" },
            rows: [
              [5, "view", 204, 100.0],
              [4, "view", 200, 50.5],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["event_id", "event_type", "status_code", "amount"],
          rows: [
            [4, "view", 200, 50.5],
            [5, "view", 204, 100.0],
          ],
        },
      },
    ],
  },
  {
    id: "pd-perf-3",
    arena: "pandas",
    topicId: "pandas-nulls-memory-perf",
    title: "24. Zero-Loop Stateful Discount Waterfall Refactor",
    difficulty: "Hard",
    certTracks: ["python-basic", "swe"],
    description: `A legacy production script used \`.iterrows()\` with a per-customer counter to compute tiered discounts and timed out on large batches. Rewrite it **100% vectorized** on \`txns\` (\`tx_id\`, \`customer_id\`, \`tx_date\`, \`gross_amount\`, \`tier\`):
1. Order chronologically per customer by \`(customer_id, tx_date, tx_id)\`.
2. **Base rate** from trimmed uppercase \`tier\`: \`"GOLD"\` -> \`0.15\`, \`"SILVER"\` -> \`0.10\`, \`"BRONZE"\` -> \`0.05\`, else \`0.0\`.
3. **Volume bonus**: \`+0.05\` if \`gross_amount >= 1000.0\`.
4. **Loyalty bonus**: \`+0.05\` if this is the customer's **3rd or later** transaction (\`1-based sequence >= 3\`).
5. Cap \`discount_rate\` at \`0.25\`, rounded to 2 decimals.
6. \`net_amount = round(gross_amount * (1.0 - discount_rate), 2)\`.

Return \`["tx_id", "customer_id", "discount_rate", "net_amount"]\` sorted by \`tx_id\` ascending.`,
    functionName: "apply_vectorized_discounts",
    executionMode: "pandas",
    forbidLoops: true,
    orderMatters: true,
    starterCode: `import pandas as pd
import numpy as np

def apply_vectorized_discounts(txns: pd.DataFrame) -> pd.DataFrame:
    pass
`,
    referenceSolution: `import pandas as pd
import numpy as np

def apply_vectorized_discounts(txns: pd.DataFrame) -> pd.DataFrame:
    cols = ["tx_id", "customer_id", "discount_rate", "net_amount"]
    if txns.empty:
        return pd.DataFrame(columns=cols)
    df = txns.copy()
    df["_dt"] = pd.to_datetime(df["tx_date"], format="ISO8601")
    df = df.sort_values(["customer_id", "_dt", "tx_id"]).reset_index(drop=True)

    tier_clean = df["tier"].astype("string").str.strip().str.upper().fillna("")
    base = np.select(
        [tier_clean.eq("GOLD").to_numpy(), tier_clean.eq("SILVER").to_numpy(), tier_clean.eq("BRONZE").to_numpy()],
        [0.15, 0.10, 0.05],
        default=0.0,
    )
    vol_bonus = np.where(df["gross_amount"].fillna(0.0) >= 1000.0, 0.05, 0.0)
    tx_seq = df.groupby("customer_id").cumcount() + 1
    loyalty_bonus = np.where(tx_seq >= 3, 0.05, 0.0)

    df["discount_rate"] = np.minimum(base + vol_bonus + loyalty_bonus, 0.25).round(2)
    df["net_amount"] = (df["gross_amount"] * (1.0 - df["discount_rate"])).round(2)
    return df[cols].sort_values("tx_id").reset_index(drop=True)
`,
    hints: [
      "How can you compute a per-customer chronological transaction counter (`1, 2, 3, ...`) without `.iterrows()` or Python state?",
      "Sort by `[\"customer_id\", \"_dt\", \"tx_id\"]` and replace the loop counter with `(df.groupby(\"customer_id\").cumcount() + 1) >= 3`.",
      "Combine `np.select` (for normalized `tier` rates), `np.where` (for volume & loyalty bonuses), `np.minimum(..., 0.25)`, and sort output by `tx_id`.",
    ],
    timeLimitMs: 3000,
    memoryLimitMb: 256,
    visibleTestCases: [
      {
        id: 1,
        input: {
          txns: {
            __type__: "DataFrame",
            columns: ["tx_id", "customer_id", "tx_date", "gross_amount", "tier"],
            dtypes: { tx_id: "int64", customer_id: "int64", tx_date: "str", gross_amount: "float64", tier: "str" },
            rows: [
              [3, 1, "2026-10-03", 1200.0, "GOLD"],
              [1, 1, "2026-10-01", 200.0, "gold"],
              [2, 1, "2026-10-02", 1000.0, "SILVER"],
              [4, 2, "2026-10-01", 500.0, null],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["tx_id", "customer_id", "discount_rate", "net_amount"],
          rows: [
            [1, 1, 0.15, 170.0],
            [2, 1, 0.15, 850.0],
            [3, 1, 0.25, 900.0],
            [4, 2, 0.0, 500.0],
          ],
        },
      },
      {
        id: 2,
        input: {
          txns: {
            __type__: "DataFrame",
            columns: ["tx_id", "customer_id", "tx_date", "gross_amount", "tier"],
            dtypes: { tx_id: "int64", customer_id: "int64", tx_date: "str", gross_amount: "float64", tier: "str" },
            rows: [
              [10, 9, "2026-10-01", 100.0, "BRONZE"],
              [11, 9, "2026-10-01", 100.0, "BRONZE"],
              [12, 9, "2026-10-01", 100.0, "BRONZE"],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["tx_id", "customer_id", "discount_rate", "net_amount"],
          rows: [
            [10, 9, 0.05, 95.0],
            [11, 9, 0.05, 95.0],
            [12, 9, 0.10, 90.0],
          ],
        },
      },
    ],
    hiddenTestCases: [
      {
        id: 101,
        input: {
          txns: {
            __type__: "DataFrame",
            columns: ["tx_id", "customer_id", "tx_date", "gross_amount", "tier"],
            dtypes: { tx_id: "int64", customer_id: "int64", tx_date: "str", gross_amount: "float64", tier: "str" },
            rows: [],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["tx_id", "customer_id", "discount_rate", "net_amount"],
          rows: [],
        },
      },
      {
        id: 102,
        input: {
          txns: {
            __type__: "DataFrame",
            columns: ["tx_id", "customer_id", "tx_date", "gross_amount", "tier"],
            dtypes: { tx_id: "int64", customer_id: "int64", tx_date: "str", gross_amount: "float64", tier: "str" },
            rows: [
              [1, 5, "2026-10-01", 1000.0, "GOLD"],
              [2, 5, "2026-10-02", 1000.0, "GOLD"],
              [3, 5, "2026-10-03", 1000.0, "GOLD"],
            ],
          },
        },
        expected: {
          __type__: "DataFrame",
          columns: ["tx_id", "customer_id", "discount_rate", "net_amount"],
          rows: [
            [1, 5, 0.20, 800.0],
            [2, 5, 0.20, 800.0],
            [3, 5, 0.25, 750.0],
          ],
        },
      },
    ],
  },
];

function validateBuild() {
  if (TOPICS.length !== 8) {
    throw new Error(`Expected 8 topics, got ${TOPICS.length}`);
  }
  if (PROBLEMS.length !== 24) {
    throw new Error(`Expected 24 problems, got ${PROBLEMS.length}`);
  }
  const orders = TOPICS.map((t) => t.order);
  for (let i = 0; i < orders.length; i++) {
    if (orders[i] !== i + 1) {
      throw new Error(`Topic ${TOPICS[i].id} expected order ${i + 1}, got ${orders[i]}`);
    }
  }
  const joinsOrder = TOPICS.find((t) => t.id === "pandas-joins-antijoins")?.order;
  const winOrder = TOPICS.find((t) => t.id === "pandas-window-transform")?.order;
  if (joinsOrder !== 4 || winOrder !== 5) {
    throw new Error(`Expected joins=4 and window=5, got joins=${joinsOrder}, window=${winOrder}`);
  }
  const topicIds = new Set(TOPICS.map((t) => t.id));
  for (const t of TOPICS) {
    if (t.guideMarkdown.length < 2000) {
      throw new Error(`Topic ${t.id} guideMarkdown too short: ${t.guideMarkdown.length}`);
    }
    let lastIdx = -1;
    for (const h of REQUIRED_HEADINGS) {
      const idx = t.guideMarkdown.indexOf(h);
      if (idx === -1) throw new Error(`Topic ${t.id} missing heading: ${h}`);
      if (idx <= lastIdx) throw new Error(`Topic ${t.id} heading out of order: ${h}`);
      lastIdx = idx;
    }
    if (!/[┌│─┼└]/.test(t.guideMarkdown) && !/```(text|ascii)/.test(t.guideMarkdown)) {
      throw new Error(`Topic ${t.id} missing ASCII/Unicode diagram`);
    }
    if (!/```python/.test(t.guideMarkdown)) {
      throw new Error(`Topic ${t.id} missing python code block`);
    }
  }
  for (const p of PROBLEMS) {
    if (!topicIds.has(p.topicId)) {
      throw new Error(`Problem ${p.id} references unknown topicId: ${p.topicId}`);
    }
    if (!Array.isArray(p.hints) || p.hints.length < 3) {
      throw new Error(`Problem ${p.id} needs >=3 progressive Socratic hints`);
    }
    if (p.visibleTestCases.length < 2 || p.hiddenTestCases.length < 2) {
      throw new Error(`Problem ${p.id} needs >=2 visible and >=2 hidden test cases`);
    }
  }
}

validateBuild();

const outDir = __dirname;
fs.writeFileSync(path.join(outDir, "pandas_topics.json"), JSON.stringify(TOPICS, null, 2) + "\n", "utf8");
fs.writeFileSync(path.join(outDir, "pandas_problems.json"), JSON.stringify(PROBLEMS, null, 2) + "\n", "utf8");

console.log(`Generated ${TOPICS.length} topics and ${PROBLEMS.length} problems in ${outDir}`);
for (const t of TOPICS) {
  console.log(`  [TOPIC] ${t.order}. ${t.id} (${t.guideMarkdown.length} chars)`);
}
