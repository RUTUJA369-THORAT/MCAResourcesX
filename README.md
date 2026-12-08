# MCAResourcesX

Simple full-stack setup with a static HTML/CSS/JS frontend, Node.js + Express backend, and MySQL database.

## Project Structure

```text
MCAResourcesX/
  frontend/        # Static HTML, CSS, JS + env config build script
  backend/         # Node.js + Express API + MySQL connection
  .gitignore
  README.md
```

## Local Setup

### 1. Backend

```bash
cd backend
npm install
```

Copy `backend/.env.example` to `backend/.env` and fill in your MySQL credentials:

```env
PORT=5000
CORS_ORIGIN=*
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=your_password
DB_NAME=mcaresourcesx
DB_SSL=false
```

Start the backend:

```bash
npm start
```

Health check endpoint: `GET http://localhost:5000/api/health`

### 2. Frontend

Copy `frontend/.env.example` to `frontend/.env` and set `API_BASE_URL` if needed:

```env
API_BASE_URL=http://localhost:5000
```

Generate `frontend/assets/config.js`:

```bash
cd frontend
npm run build
```

Serve `frontend/` with any static file server (for example `npx serve .` inside `frontend/`).

## Vercel Deployment

Deploy **backend** and **frontend** as two separate Vercel projects from the same repository:

1. **Backend Project**
   - Root Directory: `backend`
   - Environment Variables: `CORS_ORIGIN`, `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_SSL`
   - Uses `backend/vercel.json` to route requests to `server.js`.

2. **Frontend Project**
   - Root Directory: `frontend`
   - Environment Variable: `API_BASE_URL` (your deployed backend URL, e.g. `https://your-backend.vercel.app`)
   - Uses `frontend/vercel.json` (`node build.js` outputs `assets/config.js` into `.`).
