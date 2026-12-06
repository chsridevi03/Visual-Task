"""Pydantic validation schemas for Visual Task Factory FastAPI endpoints."""

from typing import Literal, Optional
from pydantic import BaseModel, Field, HttpUrl


class ConnectRepoRequest(BaseModel):
    url: HttpUrl


class CheckoutRefRequest(BaseModel):
    branch: str = Field(min_length=1, max_length=200)
    commit_sha: Optional[str] = Field(default=None, pattern=r"^[a-fA-F0-9]{7,40}$")


class GenerateTasksRequest(BaseModel):
    repository_id: str = Field(min_length=1)
    count: int = Field(default=2, ge=1, le=6)
    difficulty: Literal["easy", "medium", "hard"] = "medium"
    area: str = Field(default="all", min_length=1)


class UpdateTaskRequest(BaseModel):
    title: Optional[str] = Field(default=None, min_length=3, max_length=240)
    problem_statement: Optional[str] = Field(default=None, min_length=10)
    expected_behavior: Optional[str] = None
    difficulty: Optional[Literal["easy", "medium", "hard"]] = None
    requirements: Optional[list[str]] = None
    acceptance_criteria: Optional[list[str]] = None
