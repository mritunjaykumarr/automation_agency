
# Installation Guide

Follow these steps to set up the AI Automation Agency project locally.

## Prerequisites
- Node.js (v18+)
- Docker & Docker Compose
- Groq API Key
- Supabase Project
- Google Cloud Console Project (with Gmail and Sheets APIs enabled)
- Calendly Developer Account

## 1. Clone & Setup Project
Clone the repository and install dependencies for all services.

### Frontend
```bash
cd frontend
npm install
```

### Backend
```bash
cd backend
npm install
```

## 2. Environment Variables

### Frontend (`frontend/.env.local`)
Copy `frontend/.env.example` to `.env.local` and configure these browser-safe values:
```env
NEXT_PUBLIC_SUPABASE_URL=your_supabase_url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
NEXT_PUBLIC_GOOGLE_CLIENT_ID=your_google_client_id
NEXT_PUBLIC_BACKEND_URL=http://localhost:5000
NEXT_PUBLIC_API_URL=http://localhost:5000
```

`NEXT_PUBLIC_SUPABASE_ANON_KEY` is intended for browser use; the Supabase project must enforce Row Level Security.

### Backend (`backend/.env`)
Copy `backend/.env.example` to `.env` and configure your server-only secrets:
```env
PORT=5000
GROQ_API_KEY=your_groq_api_key
CALENDLY_API_TOKEN=your_calendly_token
GOOGLE_CLIENT_ID=your_google_client_id
GOOGLE_CLIENT_SECRET=your_google_client_secret
SUPABASE_URL=your_supabase_url
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
SERPER_API_KEY=your_serper_api_key
GOOGLE_CSE_ID=your_google_custom_search_engine_id
N8N_WEBHOOK_URL=http://localhost:5678/webhook/your-webhook-id
DAILY_EMAIL_LIMIT=5
EMAIL_SEND_DELAY_SECONDS=30
BACKEND_URL=http://localhost:5000
```

Never commit `backend/.env`, `frontend/.env.local`, OAuth refresh tokens, service-role keys, or provider API keys. The values previously present in this workspace were removed and must be regenerated from the providers; they cannot be safely restored.

## 3. Running Services

### Start Frontend (Development)
```bash
cd frontend
npm run dev
```
Runs on `http://localhost:3000`

### Start Backend (Development)
```bash
cd backend
npm run dev
```
Runs on `http://localhost:5000`

### Start n8n Automation Engine
Using Docker Compose at the root of the project:
```bash
docker-compose up -d
```
n8n runs on `http://localhost:5678`

## 4. Supabase Setup
- Initialize your local Supabase database or connect to your cloud project.
- Apply the migrations from `/supabase/migrations`, including
  `20260821_add_lead_contact_phone.sql`, before starting the backend.

