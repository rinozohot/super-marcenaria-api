import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from app.routers import produtos, pedidos, webhooks, usuarios

app = FastAPI(
    title="Super-Marcenaria (S-Marc) API",
    description="Plataforma de catálogo paramétrico, Clube S-Marc e produção Just-in-Time para marcenarias.",
    version="2.0.0"
)

os.makedirs("static/uploads/produtos", exist_ok=True)
app.mount("/static", StaticFiles(directory="static"), name="static")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(usuarios.router)
app.include_router(produtos.router)
app.include_router(pedidos.router)
app.include_router(webhooks.router)

@app.get("/")
def health_check():
    return {"projeto": "Super-Marcenaria (S-Marc)", "versao": "2.0.0", "status": "operacional", "documentacao": "/docs"}