from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.routers import produtos, pedidos, webhooks, usuarios

app = FastAPI(
    title="Super-Marcenaria (S-Marc) API",
    description="Plataforma de catálogo paramétrico, Clube S-Marc e produção Just-in-Time para marcenarias.",
    version="1.0.0"
)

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
    return {"projeto": "Super-Marcenaria (S-Marc)", "status": "operacional", "documentacao": "/docs"}