# Visual Task Factory

Real-time AI-powered engineering task factory for generating reproducible software engineering benchmarks from public GitHub repositories and packaging them in the **Harbor v0.25.x** format.

## Features

- **Real GitHub Repository Integration**: Validates GitHub URLs, clones actual repositories via `git`, indexes branches and commit history, checks out exact commit SHAs, and preserves repository provenance on every artifact.
- **Repository Analyzer**: Walks cloned source trees, detects languages and dependencies, extracts Python AST classes/functions (`worker/analyze_ast.py`) and JS/TS/C++ symbols, identifies test suites, and maps repository areas.
- **AI Task Generator**: Uses Google Gemini (`@google/genai`, `gemini-4-hydrogen`) grounded in actual repository source and test files, verifies that cited files exist on disk before persisting, and supports regenerating, editing, approving, and rejecting tasks.
- **Reference Solution Generator**: Creates isolated `git worktree` branches at the pinned commit SHA, generates reference patches, saves `.patch` artifacts, runs local test runners when available, and captures real exit codes and output.
- **Harbor v0.25.x Package Builder**: Detects installed Harbor CLI (`harbor --version`), generates verified Harbor task packages (`task.toml`, `instruction.md`, `environment/Dockerfile`, `tests/test.sh`, `solution/solve.sh`), validates TOML & structure, and runs `harbor tasks check` when Harbor CLI is installed.
- **Docker Engine Validator**: Builds isolated container images and runs verification suites with `--network=none`, `--cap-drop=ALL`, `--security-opt=no-new-privileges`, memory/CPU/PID limits, real log capture, and automatic cleanup (reporting clear diagnostics when Docker is unavailable in sandboxed hosts).
- **Real-Time SSE Updates & SQLite Persistence**: Streams live progress across cloning, analysis, generation, packaging, and validation while persisting all 8 tables in SQLite.
- **Downloadable Packages**: Export individual Harbor task packages or approved task collections as `.zip` archives.

## Project Structure

```text
├── server.ts                  # Express + Vite runtime server (port 3000)
├── server/                    # TypeScript backend services (SQLite, Git, AI, Harbor, Docker, SSE)
├── src/                       # React + TypeScript + Tailwind CSS dashboard
│   ├── components/            # Sidebar, TopBar, Toast, StatusBadges, Charts
│   ├── pages/                 # All 10 dashboard & pipeline views
│   ├── services/              # Typed REST & SSE client
│   ├── hooks/                 # Live SSE & state hooks
│   └── types/                 # Shared TypeScript interfaces
├── backend/                   # Python FastAPI REST API implementation
│   └── app/
│       ├── main.py
│       ├── api/
│       ├── core/
│       ├── database/
│       └── schemas/
├── worker/                    # Python AST & GitPython/Harbor/Docker workers
├── artifacts/                 # Cloned repos, task specs, Harbor packages, validation logs, SQLite DB
├── requirements.txt
├── package.json
├── Dockerfile
├── docker-compose.yml
└── .env.example
```

## Installation Instructions

1. **Prerequisites**:
   - Node.js `>= 22.0`
   - Python `>= 3.11`
   - `git` CLI
   - Docker Engine (required for isolated container validation)
   - Harbor CLI `0.25.x` (`pip install harbor==0.25.*`, optional for local CLI checks)

2. **Configure Environment Variables**:
   Copy `.env.example` to `.env` and set your Gemini API key:
   ```bash
   cp .env.example .env
   ```
   Set `GEMINI_API_KEY` (and optionally `GITHUB_TOKEN` for higher GitHub API limits).

3. **Install Dependencies**:
   ```bash
   npm install
   pip install -r requirements.txt
   ```

4. **Run the Full-Stack Application**:
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000`.

5. **Run with Docker Compose (with Docker Socket Validation)**:
   ```bash
   docker compose up --build
   ```

## VS Code Run Instructions

1. Open the project folder in **Visual Studio Code**.
2. Open the integrated terminal (`Ctrl+\`` / `Cmd+\``) and ensure `.env` contains `GEMINI_API_KEY`.
3. Install Node dependencies (`npm install`) and Python dependencies (`python -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt`).
4. Start the full-stack Vite + Express server on port `3000`:
   ```bash
   npm run dev
   ```
5. *(Optional)* To run the Python FastAPI backend separately on port `8000`:
   ```bash
   uvicorn backend.app.main:app --reload --port 8000
   ```
6. Open `http://localhost:3000` in your browser.

## Sample End-to-End Workflow (`pallets/click`)

1. Navigate to **Connect Repository** and click **pallets/click** (`https://github.com/pallets/click`).
2. Wait for real `git clone` progress to reach `100%`, then select a branch (e.g., `main`) and commit SHA.
3. Open **Repository Analyzer** and click **Analyze Repository** to inspect Python AST modules, `src/click` source files, `tests/` coverage, and `pytest` commands.
4. Go to **AI Task Generator**, choose area `src`, difficulty `medium`, count `2`, and click **Generate Tasks**.
5. Review and edit the generated task in **Task Preview**, verify its cited source files (`src/click/...`), and click **Approve Task**.
6. Open **Solution Generator** and click **Generate Reference Solution** to create an isolated git worktree, synthesize a code patch, save `solution.patch`, and run tests.
7. Open **Harbor Package Builder** and click **Build Harbor Package** to generate `task.toml`, `instruction.md`, `environment/Dockerfile`, `tests/test.sh`, and `solution/solve.sh`.
8. Open **Docker Validator** to build the task container image and run verification tests, then download the final `.zip` package from **Generated Tasks**.
