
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
Copy `.env.example` to `.env.local` and configure your keys:
```env
NEXT_PUBLIC_SUPABASE_URL=your_supabase_url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
NEXT_PUBLIC_GOOGLE_CLIENT_ID=your_google_client_id
```

### Backend (`backend/.env`)
Copy `.env.example` to `.env` and configure your keys:
```env
PORT=5000
GROQ_API_KEY=your_groq_api_key
CALENDLY_API_TOKEN=your_calendly_token
GOOGLE_CLIENT_ID=your_google_client_id
GOOGLE_CLIENT_SECRET=your_google_client_secret
SUPABASE_URL=your_supabase_url
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
```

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

