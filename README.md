<div align="center">

<h1 align="center">
  <img src="assets/danasea-logo.png" alt="DANASEA logo" width="64" align="middle"/>&nbsp; DANASEA
</h1>

**Marine Tourism and Coastal Experience Management Platform**

*Da Nang, Vietnam*

[![CI](https://github.com/capkimkhanh2k5/PBL6_HTTT/actions/workflows/ci.yml/badge.svg)](https://github.com/capkimkhanh2k5/PBL6_HTTT/actions/workflows/ci.yml)
[![CD](https://github.com/capkimkhanh2k5/DANASEA/actions/workflows/cd.yml/badge.svg)](https://github.com/capkimkhanh2k5/DANASEA/actions/workflows/cd.yml)

DANASEA connects travelers with local operators for coastal and marine experiences. Customers can discover activities, reserve time slots, pay online, and check in with signed QR tickets. Operators manage listings, equipment, schedules, and settlements.

[Capstone Project Report](Report.pdf)

</div>

## Overview

- **Experience catalog and booking** — Live availability, capacity-aware reservations, and multi-vendor checkout.
- **Payments and check-in** — Configurable payment integrations, including VNPay and PayPal, with idempotent transaction handling and HMAC-SHA256-signed QR tickets.
- **Weather contingency** — Open-Meteo marine forecasts inform slot safety assessments and weather-related cancellation and refund workflows.
- **Vendor operations** — Listing approval, schedule and equipment management, commission accounting, payouts, and dispute handling.
- **AI assistance** — A customer concierge and role-specific copilots support discovery, itinerary planning, operational guidance, and business analysis.

## System Architecture

DANASEA is a modular monolith organized around ports and adapters. The Spring Boot backend owns the business rules for booking, payments, weather safety, and settlements. PostgreSQL stores transactional data and the AI knowledge index. Redis and RabbitMQ support coordination and asynchronous processing.

```mermaid
flowchart LR
    Web["React web application"] --> Edge["Nginx"]
    Mobile["Flutter customer and vendor apps"] --> Edge
    Edge --> API["Spring Boot API and domain modules"]
    API --> DB["PostgreSQL 17<br/>Transactions and knowledge index"]
    API --> Redis["Redis<br/>Caching and coordination"]
    API --> MQ["RabbitMQ<br/>Asynchronous processing"]
    API --> Providers["Payment, weather, and storage providers"]
    API --> AI["AI orchestration"]
    AI --> DB
    AI --> Proxy["CLIProxyAPI<br/>Conversational models"]
    AI --> Quyet["Quyet Small<br/>Decision worker"]
```

## Technology Stack

| Layer | Technologies |
| --- | --- |
| Backend | Java 21, Spring Boot 4.2, Spring Security 7, Spring Data JPA, Hibernate, Flyway |
| Web | React 19, TypeScript 6, Vite 8, Tailwind CSS 4 |
| Mobile | Flutter and Dart, with separate customer and vendor applications |
| Data and messaging | PostgreSQL 17, Redis 7.4, RabbitMQ 3.13 locally and 4.3 in production Compose |
| Infrastructure | Docker Compose, Nginx, Tailscale Funnel, GitHub Actions, GitHub Container Registry |
| Testing | JUnit, Mockito, Testcontainers, Node.js test runner, Flutter Test |

## AI Features and Capabilities

DANASEA combines a conversational LLM accessed through CLIProxyAPI with a local FastAPI/PyTorch decision worker running `chinhnc/Quyet-1.0-Small`. The LLM interprets Vietnamese and English requests and calls backend tools. The decision worker handles structured tasks such as intent classification, relevance scoring, review analysis, moderation, and risk assessment. Backend services validate availability, pricing, safety, and permissions before returning structured results.

### Customer AI Concierge

- **Discovery and recommendations** — Finds currently bookable activities using date, group size, location, and budget constraints. New customers receive one optional travel-interest step after email verification or account creation through Google. They can skip it and continue with standard recommendations. Confirmed themes, such as nature, relaxation, and adventure, can boost matching experiences across several catalog categories on the Explore page and in concierge recommendations.
- **Compare and plan** — Compares travel options using current group prices and builds itineraries with slot availability, travel times, and marine weather checks. Saved plans can receive replanning proposals when conditions change.
- **Book and get support** — Presents booking confirmation cards backed by live price and availability checks. The concierge also explains policies, summarizes verified reviews, and helps customers check orders and prepare for upcoming activities.

### Vendor Growth and Operations Copilot

- Summarizes vendor-scoped sales, booking, listing, and payout metrics.
- Helps vendors interpret customer reviews, draft replies, and improve listing content.
- Reviews upcoming capacity using occupancy and weather data and surfaces operational constraints for the vendor to assess.

### Admin BI, Risk, and Dispute Copilot

- Answers questions about platform KPIs, vendor revenue, refunds, commissions, and cancellation patterns.
- Summarizes vendor health and dispute evidence for operator review.
- Combines backend rules and model signals to flag cases that require human review.

### Retrieval-Augmented Generation (RAG)

The customer concierge and vendor and admin copilots retrieve approved Vietnamese and English policies and operating procedures through the `search_knowledge` tool. The backend synchronizes the versioned Markdown corpus into PostgreSQL document and section tables. Retrieval uses PostgreSQL full-text search with bilingual normalization and locale fallback.

The retrieval layer checks the caller’s role and permissions, document audience, approval and indexing status, effective dates, and revocation status before returning ranked excerpts. Answers can cite the source document and section. Live facts such as prices, available slots, payments, and order status come from the corresponding backend tools.

The corpus is maintained in [DataRAG/knowledge](DataRAG/knowledge) and packaged with the [backend resources](backend/src/main/resources/rag). The [RAG evaluation report](docs/reports/rag_evaluation/README.md) documents the retrieval, grounding, access-control, and latency tests.

## Getting Started

Docker and Docker Compose are required for the containerized stack. For native development, use Java 21 for the backend, Node.js 22 for the web client, and a compatible Flutter SDK for the mobile apps.

```bash
git clone https://github.com/capkimkhanh2k5/PBL6_HTTT.git
cd PBL6_HTTT
cp .env.example .env
```

Set the database credentials and application secrets in `.env`. Configure SMTP for email verification and supply credentials for the external integrations you plan to use. For weather workflows, set `OPEN_METEO_BASE_URL=https://api.open-meteo.com` and `OPEN_METEO_MARINE_BASE_URL=https://marine-api.open-meteo.com`.

```bash
docker compose up -d --build
```

| Service | Default local address |
| --- | --- |
| Web application | [http://localhost:3000](http://localhost:3000) |
| Backend API | `http://localhost:8080/api` |
| RabbitMQ management | [http://localhost:15672](http://localhost:15672) |

To run the optional AI services, configure CLIProxyAPI access and the Quyet model directory before enabling the Compose `ai` profile. See the [CLIProxyAPI setup](cli-proxy/README.md), [Quyet model notes](ai-decision/docs/quyet-small.md), and [customer mobile setup](mobile/README.md).

## Demo Data

The manual **Demo Data** GitHub Actions workflow can inspect, replace, and restore application demo data after a verified backup. The [operator runbook](docs/Data/demo-data-workflow.md) covers server bootstrap, credentials, and recovery.

## Authors

DANASEA was developed for **PBL6, Capstone Project in Information Technology**, in the Department of Information Technology at Da Nang University of Science and Technology (DUT).

| Member | Responsibilities |
| --- | --- |
| **Cap Kim Khanh** | Lead development, backend, AI integration, infrastructure, and DevOps |
| **Dinh Minh Tue** | Full-stack support and data engineering |
| **Nguyen Cong Nhat** | Web frontend development |
| **Nguyen Thi Anh Thu** | Mobile application development |

## License

This project is licensed under the [MIT License](LICENSE.txt).
