#!/usr/bin/env python3
"""Python AST analyzer for Visual Task Factory.
Inspects .py files in a cloned repository and extracts modules, classes,
functions, docstrings, imports, and test definitions without executing repo code.
"""

import ast
import json
import os
import sys
from pathlib import Path

IGNORE_DIRS = {
    ".git",
    "node_modules",
    "__pycache__",
    ".venv",
    "venv",
    "dist",
    "build",
    ".tox",
    ".mypy_cache",
    ".pytest_cache",
}


def analyze_python_repo(repo_path: str) -> dict:
    root = Path(repo_path).resolve()
    modules = []
    total_functions = 0
    total_classes = 0
    test_files = []

    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in IGNORE_DIRS]
        for fname in sorted(filenames):
            if not fname.endswith(".py"):
                continue
            fpath = Path(dirpath) / fname
            rel_path = str(fpath.relative_to(root)).replace("\\", "/")
            is_test = (
                fname.startswith("test_")
                or fname.endswith("_test.py")
                or "/tests/" in f"/{rel_path}"
                or rel_path.startswith("tests/")
            )
            if is_test:
                test_files.append(rel_path)
            try:
                source = fpath.read_text(encoding="utf-8", errors="replace")
                tree = ast.parse(source, filename=rel_path)
            except SyntaxError:
                continue

            classes = []
            functions = []
            imports = []

            for node in tree.body:
                if isinstance(node, ast.ClassDef):
                    methods = [
                        n.name
                        for n in node.body
                        if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))
                    ]
                    classes.append(
                        {
                            "name": node.name,
                            "line": node.lineno,
                            "methods": methods[:20],
                            "doc": (ast.get_docstring(node) or "")[:180],
                        }
                    )
                    total_classes += 1
                elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                    args = [a.arg for a in node.args.args]
                    functions.append(
                        {
                            "name": node.name,
                            "line": node.lineno,
                            "args": args[:10],
                            "doc": (ast.get_docstring(node) or "")[:180],
                        }
                    )
                    total_functions += 1
                elif isinstance(node, ast.Import):
                    for alias in node.names:
                        imports.append(alias.name)
                elif isinstance(node, ast.ImportFrom) and node.module:
                    imports.append(node.module)

            modules.append(
                {
                    "path": rel_path,
                    "is_test": is_test,
                    "line_count": len(source.splitlines()),
                    "classes": classes[:25],
                    "functions": functions[:40],
                    "imports": sorted(set(imports))[:25],
                }
            )

    return {
        "python_files": len(modules),
        "total_classes": total_classes,
        "total_functions": total_functions,
        "test_files": test_files[:100],
        "modules": modules[:120],
    }


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(json.dumps({"error": "Missing repository path"}))
        sys.exit(1)
    result = analyze_python_repo(sys.argv[1])
    print(json.dumps(result))
