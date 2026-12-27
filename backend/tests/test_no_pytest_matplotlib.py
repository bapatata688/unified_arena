"""Native Python assert suite verifying ZERO pytest and surgical matplotlib allowlist across unified-arena."""

import ast
import json
import os
import re

TESTS_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(TESTS_DIR, "..", ".."))

FORBIDDEN_PYTEST = "py" + "test"
FORBIDDEN_MATPLOTLIB = "mat" + "plotlib"
FORBIDDEN_PY = (FORBIDDEN_PYTEST, FORBIDDEN_MATPLOTLIB)

# Surgical allowlist: matplotlib is ONLY permitted in the dedicated progress visualization module
# and its native Python verification suite (never in user sandboxes, curriculum, harness, or notebooks).
MATPLOTLIB_ALLOWED_PY_FILES = {
    "backend/analytics/charts.py",
    "backend/tests/test_progress_charts.py",
}
MATPLOTLIB_ALLOWED_BUILD_FILES = {
    "backend/requirements.txt",
    "Dockerfile",
}

FORBIDDEN_PYTEST_IMPORT_RE = re.compile(
    r"^\s*(?:import|from)\s+" + FORBIDDEN_PYTEST + r"(?:\b|\.)",
    re.MULTILINE,
)
FORBIDDEN_ALL_IMPORT_RE = re.compile(
    r"^\s*(?:import|from)\s+(" + "|".join(FORBIDDEN_PY) + r")(?:\b|\.)",
    re.MULTILINE,
)
FORBIDDEN_PYTEST_CLI_RE = re.compile(
    r"\b" + FORBIDDEN_PYTEST + r"\b",
    re.IGNORECASE,
)
FORBIDDEN_ALL_CLI_RE = re.compile(
    r"\b(?:" + "|".join(FORBIDDEN_PY) + r")\b",
    re.IGNORECASE,
)
EXCLUDED_DIRS = {"node_modules", "dist", ".git", "__pycache__", ".ipynb_checkpoints", "logs"}


def _iter_repo_files():
    for root, dirs, files in os.walk(REPO_ROOT):
        dirs[:] = [d for d in dirs if d not in EXCLUDED_DIRS]
        for fname in files:
            yield os.path.join(root, fname)


def _check_python_source(source: str, label: str, violations: list[str], allow_matplotlib: bool = False):
    import_re = FORBIDDEN_PYTEST_IMPORT_RE if allow_matplotlib else FORBIDDEN_ALL_IMPORT_RE
    forbidden_pkgs = (FORBIDDEN_PYTEST,) if allow_matplotlib else FORBIDDEN_PY

    if import_re.search(source):
        violations.append(f"{label}: regex matched forbidden import")
        return

    try:
        tree = ast.parse(source, filename=label)
    except SyntaxError as exc:
        violations.append(f"{label}: SyntaxError during AST scan: {exc}")
        return

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                root_pkg = alias.name.split(".")[0]
                if root_pkg in forbidden_pkgs:
                    violations.append(f"{label}:{node.lineno}: forbidden import '{alias.name}'")
        elif isinstance(node, ast.ImportFrom):
            if node.module:
                root_pkg = node.module.split(".")[0]
                if root_pkg in forbidden_pkgs:
                    violations.append(f"{label}:{node.lineno}: forbidden from-import '{node.module}'")
        elif isinstance(node, ast.Call):
            if isinstance(node.func, ast.Name) and node.func.id == "__import__":
                if node.args and isinstance(node.args[0], ast.Constant) and isinstance(node.args[0].value, str):
                    root_pkg = node.args[0].value.split(".")[0]
                    if root_pkg in forbidden_pkgs:
                        violations.append(f"{label}:{node.lineno}: forbidden __import__('{node.args[0].value}')")


def test_zero_pytest_and_matplotlib():
    violations: list[str] = []
    scanned_py = 0
    scanned_pkg = 0
    scanned_harness = 0
    scanned_ipynb = 0
    scanned_build = 0

    for full_path in _iter_repo_files():
        rel_path = os.path.relpath(full_path, REPO_ROOT).replace("\\", "/")
        _, ext = os.path.splitext(full_path)

        if ext == ".py":
            scanned_py += 1
            with open(full_path, "r", encoding="utf-8") as fh:
                src = fh.read()
            allow_mpl = rel_path in MATPLOTLIB_ALLOWED_PY_FILES
            _check_python_source(src, rel_path, violations, allow_matplotlib=allow_mpl)

        elif rel_path in MATPLOTLIB_ALLOWED_BUILD_FILES:
            scanned_build += 1
            with open(full_path, "r", encoding="utf-8") as fh:
                content = fh.read()
            if FORBIDDEN_PYTEST_CLI_RE.search(content):
                violations.append(f"{rel_path}: forbidden reference to {FORBIDDEN_PYTEST}")

        elif os.path.basename(full_path) == "package.json":
            scanned_pkg += 1
            with open(full_path, "r", encoding="utf-8") as fh:
                pkg = json.load(fh)
            for section in ("dependencies", "devDependencies", "optionalDependencies", "peerDependencies"):
                deps = pkg.get(section) or {}
                for dep_name in deps:
                    if any(f in dep_name.lower() for f in FORBIDDEN_PY):
                        violations.append(f"{rel_path}: forbidden dependency '{dep_name}' in {section}")
            for script_name, script_cmd in (pkg.get("scripts") or {}).items():
                if isinstance(script_cmd, str) and FORBIDDEN_ALL_CLI_RE.search(script_cmd):
                    violations.append(f"{rel_path}: forbidden reference in script '{script_name}': {script_cmd}")

        elif rel_path.startswith("harness/"):
            scanned_harness += 1
            if ext in (".js", ".mjs", ".cjs", ".ps1", ".sh", ".json"):
                with open(full_path, "r", encoding="utf-8") as fh:
                    content = fh.read()
                if FORBIDDEN_ALL_CLI_RE.search(content):
                    violations.append(f"{rel_path}: forbidden reference in harness file")

        elif ext == ".ipynb":
            scanned_ipynb += 1
            with open(full_path, "r", encoding="utf-8") as fh:
                nb = json.load(fh)
            for idx, cell in enumerate(nb.get("cells", [])):
                if cell.get("cell_type") == "code":
                    src = "".join(cell.get("source", []))
                    _check_python_source(src, f"{rel_path}#cell[{idx}]", violations, allow_matplotlib=False)

    assert scanned_py >= 4, f"Expected at least 4 Python files scanned, got {scanned_py}"
    assert scanned_pkg >= 1, f"Expected at least 1 package.json scanned, got {scanned_pkg}"
    assert not violations, "Forbidden pytest/matplotlib usage detected:\n  - " + "\n  - ".join(violations)

    print(
        f"[PASS] Zero pytest & surgical matplotlib allowlist verified "
        f"(py={scanned_py}, build={scanned_build}, package.json={scanned_pkg}, harness={scanned_harness}, ipynb={scanned_ipynb})"
    )


if __name__ == "__main__":
    test_zero_pytest_and_matplotlib()
    print("ALL ZERO-PYTEST / SURGICAL-MATPLOTLIB POLICY CHECKS PASSED!")
