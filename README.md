# 🪚 Super-Marcenaria (S-Marc) — Plataforma Full-Stack (`v2.1.0`)

Plataforma web full-stack (API RESTful em Python/FastAPI + Interface Interativa) desenvolvida para conectar clientes finais a marcenarias locais sob o modelo de produção **Just-in-Time (JIT)**, com **precificação paramétrica tridimensional**, **reconstrução visual 3D**, checkout multi-marcenaria e clube de assinaturas recorrentes (**Clube S-Marc**).

---

## 🚀 Principais Funcionalidades (`v2.1.0`)

* **Arquitetura Multi-Tenant (Hub Regional):** Suporte a múltiplas marcenarias parceiras na mesma base de dados, com isolamento completo de catálogo, gestão de oficina e fila de produção por marceneiro.
* **Catálogo Paramétrico 3D & Cotas Técnicas:** Cadastro e edição de móveis com dimensões de referência baseadas nas fotografias reais (`altura_padrao_cm`, `largura_padrao_cm`, `profundidade_padrao_cm`), limites mínimos/máximos nos 3 eixos, predefinições proporcionais (**Compacto**, **Padrão** e **Amplo**) com trava de proporção ergonômica e cotas técnicas internas (editáveis ou estruturalmente fixas).
* **Motor de Precificação Dinâmica Híbrido:** Cálculo automático no servidor suportando **Modo Linear** (`taxa_por_cm` opcional com piso de 70% do preço base) ou **Modo Volumétrico Proporcional** ($A \times L \times P$), somado a adicionais de acabamento.
* **Galeria Multi-Ângulo & Visualização 3D Interativa:** Upload de 1 a 10 fotos por produto, carrossel interativo no catálogo e no carrinho, e reconstrução tridimensional (`.glb`) com remoção de fundo e cache em disco.
* **Autenticação, Perfis & Clube S-Marc:** Cadastro e login com hash de senha (`bcrypt`) e tokens JWT (`HS256`) diferenciando perfis (`CLIENTE` e `MARCENEIRO`), sistema de curtidas únicas por usuário e assinatura mensal do Clube com **10% de desconto automático**.
* **Carrinho Multi-Marcenaria, Inspeção & Webhooks (JIT):** Divisão automática de sub-pedidos por fabricante, cálculo de frete regional por cidade, visualizador detalhado de cada item configurado no carrinho e confirmação de pagamento via Webhook que libera o pedido para a fila de fabricação.

---

## 🛠️ Stack Tecnológica

* **Back-End:** Python 3.12, FastAPI, Uvicorn, Pydantic v2
* **ORM & Banco de Dados:** SQLAlchemy 2.0 + PostgreSQL 19 (`psycopg`)
* **Processamento 3D & Imagem:** Trimesh, Pillow (PIL), NumPy, `<model-viewer>`
* **Segurança & Autenticação:** JWT (`python-jose`) + `passlib[bcrypt]`
* **Front-End:** HTML5, Tailwind CSS, JavaScript (ES6+), Plus Jakarta Sans

---

## 📂 Arquitetura do Projeto

```text
super-marcenaria-api/
├── app/
│   ├── routers/          # Rotas modulares (catálogo/3D, usuários, pedidos/carrinho, webhooks)
│   ├── services/         # Regras de negócio (motor de precificação paramétrica 3D e cotas)
│   ├── auth.py           # Autenticação JWT e controle de acesso por perfil (RBAC)
│   ├── database.py       # Conexão SQLAlchemy e injeção de sessão (yield db)
│   ├── main.py           # Inicialização da API, CORS, arquivos estáticos e roteadores
│   ├── models.py         # Modelos relacionais PostgreSQL (10 tabelas + ENUMs)
│   └── schemas.py        # Contratos de entrada e saída (Pydantic v2)
├── frontend/
│   ├── index.html        # Interface web responsiva (Catálogo, Carrinho, Painel Marceneiro, 3D)
│   └── app.js            # Lógica reativa, calculadora paramétrica, galeria e integração API
├── docs/                 # Documentação de requisitos, regras de negócio e modelagem UML
├── sql/
│   └── init.sql          # Script DDL do banco PostgreSQL
├── static/
│   └── uploads/produtos/ # Armazenamento de fotos e modelos 3D (.glb) em cache
├── .env.example          # Modelo de variáveis de ambiente
├── requirements.txt      # Dependências congeladas do projeto
└── README.md             # Documentação oficial