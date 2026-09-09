# AI Automation Agency

A fully automated AI-powered lead generation and outreach platform that enables users to authenticate with Google, automatically discover business leads, generate personalized emails using AI, send bulk outreach campaigns, manage follow-ups, and schedule meetings—all from a centralized dashboard.

## Overview
This platform acts as an autonomous sales agency. It integrates web scraping, artificial intelligence, email sending, and calendar scheduling into a single automated pipeline.

## Technology Stack
- **Frontend**: Next.js (App Router), React, TypeScript, Tailwind CSS, Shadcn UI, Zustand, React Query
- **Backend**: Node.js, Express, TypeScript
- **Database**: Supabase
- **Authentication**: Google OAuth
- **AI Engine**: Groq API
- **Automation Engine**: Local n8n
- **Scraping**: Playwright
- **Realtime Updates**: Socket.IO
- **External Integrations**: Gmail API, Google Sheets API, Calendly API

## Project Structure
- `/frontend`: Next.js web application
- `/backend`: Node.js Express server handling core logic and scraping
- `/n8n`: Local n8n workflows and configurations
- `/supabase`: Database schemas, edge functions, and local configurations
- `/prompts`: AI system prompts and templates

## Features
- Google OAuth Integration & Account Connections
- Automated Google Search & Website Scraping
- Lead Data Extraction & Google Sheets Synchronization
- AI Website Analysis & Personalized Email Generation
- Bulk Outreach Campaigns
- AI Conversational Reply Management
- Automated Meeting Scheduling (Calendly)
- Real-Time Monitoring Dashboard

## Setup
Please refer to [INSTALLATION.md](./INSTALLATION.md) for detailed setup and run instructions.

## Production Testing & QA Checklist
For the complete test suite, edge case validation matrix, and pre-flight production checklist, see [TEST_CASES_AND_EDGE_CASES.md](./TEST_CASES_AND_EDGE_CASES.md).

