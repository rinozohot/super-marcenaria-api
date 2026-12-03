import os
from uuid import UUID
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Usuario, PerfilUsuario

SECRET_KEY = os.getenv("SECRET_KEY", "chave_padrao_dev")
ALGORITHM = "HS256"

# Permite usar o botão "Authorize" do Swagger e o header Authorization: Bearer <token>
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/usuarios/login-form")

def get_usuario_atual(token: str = Depends(oauth2_scheme), db: Session = Depends(get_db)) -> Usuario:
    credenciais_invalidas = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Token inválido ou expirado. Faça login novamente.",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        usuario_id_str: str = payload.get("sub")
        if not usuario_id_str:
            raise credenciais_invalidas
        usuario_id = UUID(usuario_id_str)
    except (JWTError, ValueError):
        raise credenciais_invalidas

    usuario = db.query(Usuario).filter(Usuario.id == usuario_id).first()
    if not usuario:
        raise credenciais_invalidas
    return usuario

def exigir_marceneiro(usuario_atual: Usuario = Depends(get_usuario_atual)) -> Usuario:
    if usuario_atual.perfil != PerfilUsuario.MARCENEIRO:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Acesso negado: apenas usuários com perfil MARCENEIRO podem executar esta ação."
        )
    if not usuario_atual.marcenaria_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Seu usuário marceneiro ainda não está vinculado a nenhuma marcenaria."
        )
    return usuario_atual