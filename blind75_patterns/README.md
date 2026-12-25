# 🧠 BLIND 75 MASTERCLASS: LOS 12 PATRONES ALGORÍTMICOS EN PYTHON
### De Cero a Nivel Profesional para Entrevistas Internacionales (USD) & Data Engineering
**Autor:** Diego Escobar | **Ecosistema:** Python 3.11+ / CPython Memory Model  
**Entorno de Ejecución:** Jupyter Notebook en local ([`http://localhost:8888/tree`](http://localhost:8888/tree))

---

## 📌 MATRIZ MAESTRA DE PATRONES, COMPLEJIDADES & APLICACIÓN EN DATOS

| # | Patrón Algorítmico | Cuaderno Jupyter | Casos Canónicos Blind 75 | Aplicación Práctica en Data Engineering |
| :-: | :--- | :--- | :--- | :--- |
| **01** | **Arrays & Hashing** | [`01_arrays_and_hashing.ipynb`](file:///c:/Users/Usuario/Projects/coe/study/python/dsa/blind75_patterns/01_arrays_and_hashing.ipynb) | Two Sum, Contains Duplicate, Group Anagrams, Top K Frequent | Deduplicación de streams de logs en memoria en $O(N)$ y conteo Top-K con Bucket Sort sin ordenar. |
| **02** | **Two Pointers** | [`02_two_pointers.ipynb`](file:///c:/Users/Usuario/Projects/coe/study/python/dsa/blind75_patterns/02_two_pointers.ipynb) | Valid Palindrome, Two Sum II, 3Sum, Container With Most Water | Compactación in-place de buffers de streaming (eliminación de registros tombstone en memoria $O(1)$). |
| **03** | **Sliding Window** | [`03_sliding_window.ipynb`](file:///c:/Users/Usuario/Projects/coe/study/python/dsa/blind75_patterns/03_sliding_window.ipynb) | Longest Substring Without Repeating, Min Window Substring | Agregaciones rodantes (*Rolling Moving Average*) en tiempo real sin recalcular la ventana ($O(1)$ por tick). |
| **04** | **Stack & Monotonic Stack** | [`04_stack_and_monotonic.ipynb`](file:///c:/Users/Usuario/Projects/coe/study/python/dsa/blind75_patterns/04_stack_and_monotonic.ipynb) | Valid Parentheses, Daily Temperatures, Largest Rectangle in Histogram | Validador sintáctico de bloques SQL/JSON anidados y detección de picos de latencia en telemetría en $O(N)$. |
| **05** | **Binary Search** | [`05_binary_search.ipynb`](file:///c:/Users/Usuario/Projects/coe/study/python/dsa/blind75_patterns/05_binary_search.ipynb) | Search in Rotated Sorted Array, Time-Based Key-Value Store | Bisección de índices de metadatos en Parquet para pruning de particiones sin escanear disco en $O(\log N)$. |
| **06** | **Linked Lists** | [`06_linked_lists.ipynb`](file:///c:/Users/Usuario/Projects/coe/study/python/dsa/blind75_patterns/06_linked_lists.ipynb) | Reverse Linked List, Merge Two Sorted Lists, Cycle Detection | Implementación de LRU Cache en $O(1)$ (Doubly Linked List + HashMap) para resultados de BigQuery. |
| **07** | **Trees & BST** | [`07_trees_and_bst.ipynb`](file:///c:/Users/Usuario/Projects/coe/study/python/dsa/blind75_patterns/07_trees_and_bst.ipynb) | Validate BST, Level Order Traversal (BFS), Max Depth (DFS) | Recorrido y optimización de árboles de planes lógicos/físicos de ejecución SQL (Catalyst / Dremel). |
| **08** | **Tries (Prefix Trees)** | [`08_tries_prefix_trees.ipynb`](file:///c:/Users/Usuario/Projects/coe/study/python/dsa/blind75_patterns/08_tries_prefix_trees.ipynb) | Implement Trie, Word Search II | Enrutador ultra-rápido de prefijos en buckets de Cloud Storage (`gs://bucket/prefix/...`) en $O(L)$ tiempo. |
| **09** | **Heaps / Priority Queue** | [`09_heaps_priority_queues.ipynb`](file:///c:/Users/Usuario/Projects/coe/study/python/dsa/blind75_patterns/09_heaps_priority_queues.ipynb) | Find Median from Data Stream, Merge K Sorted Lists | External Sort / Merge K Sorted Streams (el algoritmo detrás de LSM Trees en Bigtable y Spark Sort-Merge Joins). |
| **10** | **Graphs & Topological Sort** | [`10_graphs_and_topological_sort.ipynb`](file:///c:/Users/Usuario/Projects/coe/study/python/dsa/blind75_patterns/10_graphs_and_topological_sort.ipynb) | Course Schedule, Number of Islands, Clone Graph | Motor de resolución y validación de DAGs con detección de ciclos en pipelines de Dataform y Apache Airflow. |
| **11** | **Intervals & Events** | [`11_intervals_and_events.ipynb`](file:///c:/Users/Usuario/Projects/coe/study/python/dsa/blind75_patterns/11_intervals_and_events.ipynb) | Merge Intervals, Non-overlapping Intervals, Meeting Rooms | Fusión y compactación de rangos de vigencia en dimensiones SCD Tipo 2 y detección de contención de slots. |
| **12** | **Dynamic Programming** | [`12_dynamic_programming.ipynb`](file:///c:/Users/Usuario/Projects/coe/study/python/dsa/blind75_patterns/12_dynamic_programming.ipynb) | Coin Change, Climbing Stairs, Longest Increasing Subsequence | Empaquetado óptimo de archivos raw en bloques de almacenamiento de 128 MB (0/1 Knapsack problem). |

---

## 🎯 CÓMO ESTUDIAR ESTOS CUADERNOS EN TU RUTINA DIARIA

1. **Apertura en el Navegador:**
   - Asegúrate de tener el servidor de Jupyter activo (corriendo en segundo plano en `http://localhost:8888/tree`).
   - Navega a `study/python/dsa/blind75_patterns/` y abre el cuaderno correspondiente al día de estudio.
2. **Estructura Estándar de Cada Cuaderno:**
   - **Sección 1:** Anatomía interna de memoria en CPython (punteros de 8 bytes, tablas de hash abiertas, buffers contiguos).
   - **Sección 2:** Plantilla mental canónica para entrevistas en vivo (explicación en inglés técnico C1 de la invariante).
   - **Sección 3:** Ejercicio canónico de LeetCode resuelto con tipado estático `typing`.
   - **Sección 4:** Caso de uso real en arquitectura de Data Engineering (ingesta, streaming, DAGs, columnar storage).
   - **Sección 5:** Batería de pruebas con `assert` nativos ejecutables directamente en la celda de Jupyter.
3. **Regla Pedagógica de Oro:**
   - No memorices código línea por línea.
   - Memoriza el **Invariante Matemático** y la **Estructura de Datos Óptima** que reduce la complejidad temporal de $O(N^2)$ a $O(N)$ o $O(N \log K)$.
