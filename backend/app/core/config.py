"""Core configuration for the Visual Task Factory FastAPI backend."""

import os
from pathlib import Path
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    app_name: str = "Visual Task Factory"
    gemini_api_key: str = os.getenv("GEMINI_API_KEY", "")
    github_token: str = os.getenv("GITHUB_TOKEN", "")
    artifacts_dir: Path = Path(os.getenv("ARTIFACTS_DIR", "./artifacts")).resolve()
    database_path: Path = Path(
        os.getenv("DATABASE_PATH", "./artifacts/visual_task_factory.db")
    ).resolve()
    harbor_bin: str = os.getenv("HARBOR_BIN", "harbor")

    @property
    def repositories_dir(self) -> Path:
        return self.artifacts_dir / "repositories"

    @property
    def generated_tasks_dir(self) -> Path:
        return self.artifacts_dir / "generated_tasks"

    @property
    def harbor_packages_dir(self) -> Path:
        return self.artifacts_dir / "harbor_packages"

    @property
    def validation_logs_dir(self) -> Path:
        return self.artifacts_dir / "validation_logs"


settings = Settings()
for folder in (
    settings.artifacts_dir,
    settings.repositories_dir,
    settings.generated_tasks_dir,
    settings.harbor_packages_dir,
    settings.validation_logs_dir,
):
    folder.mkdir(parents=True, exist_ok=True)
