"""FastAPI application entry point for Visual Task Factory."""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from backend.app.api.routes import router
from backend.app.database.db import init_db

init_db()

app = FastAPI(
    title="Visual Task Factory API",
    version="1.0.0",
    description="Real-time engineering task generator and Harbor v0.25.x packager.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router, prefix="/api")
